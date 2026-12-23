import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import {
  appliesTo,
  clean,
  parseRemote,
  pushAccount,
  type ConfigEntry,
  type Ident,
  type Status,
} from '../core/identity.js'
import { readGh } from './gh-user.js'
import { classify, readPush, type Git, type GitError } from './git.js'
import { cloneIdOf } from './paths.js'
import { directGit, type Env, type Result, type Run } from './process.js'

/**
 * The same identity as `readGit`, with two Git processes instead of a dozen, plus the files it
 * depends on. When the settings use something only Git should interpret, Git is asked.
 */

const PROMPT_KEYS =
  '^((user|author)\\.(name|email)|remote\\.(pushdefault|.*\\.(url|pushurl))|branch\\..*\\.(remote|pushremote)|credential\\.(.*\\.)?(helper|username)|url\\..*\\.(insteadof|pushinsteadof)|include\\.path|includeif\\..*\\.path)$'

type Placed = ConfigEntry & { origin: string }

/** Parses `git config -z --show-scope --show-origin`: scope NUL origin NUL key LF value NUL. */
export function parsePlaced(raw: string): Placed[] {
  const parts = raw.split('\0')
  const entries: Placed[] = []
  for (let i = 0; i + 2 < parts.length; i += 3) {
    const [scope = '', origin = '', pair = ''] = parts.slice(i, i + 3)
    const lf = pair.indexOf('\n')
    const [key, value] = lf < 0 ? [pair, 'true'] : [pair.slice(0, lf), pair.slice(lf + 1)]
    entries.push({ scope, origin, key, value })
  }
  return entries
}

const answer = (lines: string[]): Result =>
  lines.length
    ? { ok: true, stdout: lines.join('\n') + '\n' }
    : { ok: false, reason: 'failed', code: 1, stdout: '', stderr: '' }

/** Answers from the settings already read. Anything that is not evident goes to Git. */
function answering(entries: Placed[], git: Git): Git {
  const rewritten = entries.some((e) => e.key.startsWith('url.'))
  const urls = (name: string, kind: 'url' | 'pushurl') =>
    entries.filter((e) => e.key === `remote.${name}.${kind}`).map((e) => e.value)
  return (...args) => {
    const last = args.at(-1) ?? ''
    if (args[0] === 'remote' && !rewritten) {
      const all = urls(last, 'url')
      const push = urls(last, 'pushurl')
      const chosen = args.includes('--push') ? (push.length ? push : all) : all.slice(0, 1)
      // An empty value clears the list in recent versions of Git only.
      if (!chosen.includes('')) return Promise.resolve(answer(chosen))
    }
    if (args[1] === '--get-urlmatch') {
      const target = parseRemote(last)
      const rules = entries.flatMap((e) => {
        const rule = /^credential\.(?:(.+)\.)?username$/s.exec(e.key)
        const applies = rule && appliesTo(rule[1], target)
        return rule && applies !== false ? [{ value: e.value, sure: applies === true }] : []
      })
      if (rules.every((r) => r.sure) && new Set(rules.map((r) => r.value)).size < 2)
        return Promise.resolve(answer(rules.slice(0, 1).map((r) => r.value)))
    }
    return git(...args)
  }
}

export interface PromptFacts {
  cloneId: string
  author: Ident
  push: Status['push']
}
export interface PromptReading {
  result: { ok: true; value: PromptFacts } | { ok: false; error: GitError }
  /** Files whose change may change the answer. Some may not exist yet. */
  watch: string[]
}

const NO_GH: Status['gh'] = {
  status: 'unavailable',
  user: null,
  savedUser: null,
  source: null,
  verification: 'unknown',
}

const read = (file: string) => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

export async function readPrompt(run: Run, env: Env, cwd: string): Promise<PromptReading> {
  const program = directGit(env)
  const git: Git = (...args) => run(program, args)
  const home = env['HOME'] || (process.platform === 'win32' && env['USERPROFILE']) || homedir()
  const xdg = env['XDG_CONFIG_HOME'] || join(home, '.config')
  const watch = env['GIT_CONFIG_GLOBAL']
    ? [resolve(cwd, env['GIT_CONFIG_GLOBAL'])]
    : [join(home, '.gitconfig'), join(xdg, 'git', 'config')]

  const folder =
    env['GH_CONFIG_DIR'] ||
    (process.platform === 'win32' && !env['XDG_CONFIG_HOME'] && env['APPDATA']
      ? join(env['APPDATA'], 'GitHub CLI')
      : join(xdg, 'gh'))
  // Its date only: this file may hold tokens and is never opened here.
  const hosts = join(folder, 'hosts.yml')
  // Asked at the same time as Git, because waiting for one and then the other is noticeable.
  const early = new AbortController()
  const active = existsSync(hosts) ? readGh(run, env, early.signal) : null

  const [probe, config] = await Promise.all([
    git('rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-cdup'),
    git('config', '-z', '--show-scope', '--show-origin', '--get-regexp', PROMPT_KEYS),
  ])
  if (!probe.ok) {
    early.abort()
    return { result: { ok: false, error: classify(probe) }, watch }
  }
  const [gitDir = '', commonDir = '', up = ''] = probe.stdout.split(/\r?\n/)
  const headFile = join(gitDir, 'HEAD')
  watch.push(
    join(commonDir, 'config'),
    join(gitDir, 'config.worktree'),
    // Rewritten when the branch changes, not with each commit.
    headFile,
    join(gitDir, 'reftable', 'tables.list'),
  )
  if (!config.ok && config.code !== 1) return { result: { ok: false, error: 'GIT_FAILED' }, watch }

  const entries = parsePlaced(config.stdout)
  const top = resolve(cwd, up)
  for (const { origin, key, value } of entries) {
    if (!origin.startsWith('file:')) continue
    const file = resolve(top, origin.slice(5))
    watch.push(file)
    if (/^include(if\..*)?\.path$/s.test(key))
      watch.push(
        /^~[\\/]/.test(value)
          ? join(home, value.slice(2))
          : isAbsolute(value)
            ? value
            : resolve(dirname(file), value),
      )
  }

  const head = /^ref: refs\/heads\/(.+?)\r?\n?$/s.exec(read(headFile) ?? '')?.[1] ?? null
  // With reftable, HEAD holds a filler and only Git knows the branch.
  const branch =
    head === '.invalid'
      ? await git('symbolic-ref', '--quiet', '--short', 'HEAD').then((r) =>
          r.ok ? r.stdout.trim() : null,
        )
      : head
  const names = entries.flatMap((e) => /^remote\.(.+)\.(?:push)?url$/s.exec(e.key)?.[1] ?? [])
  const push = await readPush(answering(entries, git), entries, branch, {
    ok: true,
    stdout: [...new Set(names)].join('\n'),
  })

  // gh as manager answers for its active account, so that one has to be known.
  const usesGh = push.credentialHelper === 'gh' && push.host === 'github.com' && !push.preferredUser
  if (usesGh) watch.push(hosts)
  else early.abort()
  const gh = usesGh ? ((await active) ?? (await readGh(run, env))) : NO_GH

  const setting = (field: 'name' | 'email') => {
    const find = (key: string) => entries.findLast((e) => e.key === key)?.value
    const value =
      env[`GIT_AUTHOR_${field.toUpperCase()}`] ||
      find(`author.${field}`) ||
      find(`user.${field}`) ||
      (field === 'email' && env['EMAIL'])
    return value ? clean(value.trim()) || null : null
  }
  let cloneId: string
  try {
    cloneId = cloneIdOf(commonDir)
  } catch {
    return { result: { ok: false, error: 'GIT_FAILED' }, watch }
  }
  const facts = {
    version: 1,
    repository: '',
    branch,
    head: 'branch',
    bare: false,
    author: {
      status: 'ok',
      name: setting('name'),
      email: setting('email'),
      source: 'unknown',
      nameSource: 'unknown',
      included: false,
    },
    committer: null,
    push,
    gh,
  } as const
  return {
    result: {
      ok: true,
      value: {
        cloneId,
        author: { name: facts.author.name, email: facts.author.email },
        push: { ...push, account: pushAccount(facts) },
      },
    },
    watch: [...new Set(watch)],
  }
}
