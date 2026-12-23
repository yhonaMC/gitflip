import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import {
  appliesTo,
  clean,
  configSource,
  credentialChain,
  parseConfig,
  parseIdent,
  parseRemote,
  pushRemote,
  readCredentials,
  safeUsername,
  type ConfigEntry,
  type Ident,
  type Status,
} from '../core/identity.js'
import { ACCOUNT_KEYS, trustedHelper, type AccountScope } from '../core/auth.js'
import { KEYS, type Change, type Scope } from '../core/plan.js'
import type { Env, Result, Run } from './process.js'

export type GitError = 'NOT_A_REPOSITORY' | 'GIT_MISSING' | 'GIT_UNTRUSTED' | 'GIT_FAILED'

type Git = (...args: string[]) => Promise<Result>

// Only the keys we interpret. Remote URLs are read through `git remote get-url`.
const STATUS_KEYS =
  '^((user|author|committer)\\.(name|email)|remote\\.pushdefault|branch\\..*\\.(remote|pushremote)|credential\\.(.*\\.)?helper)$'

const line = (result: Result): string | null =>
  result.ok ? result.stdout.replace(/\r?\n$/, '') : null
const lines = (result: Result) =>
  result.ok ? result.stdout.split(/\r?\n/).filter((l) => l !== '') : []
const basename = (path: string) => path.split(/[\\/]/).findLast((part) => part !== '') ?? ''

function classify(result: Extract<Result, { ok: false }>): GitError {
  if (result.reason === 'missing') return 'GIT_MISSING'
  if (/dubious ownership/.test(result.stderr)) return 'GIT_UNTRUSTED'
  if (/not a git repository/i.test(result.stderr)) return 'NOT_A_REPOSITORY'
  return 'GIT_FAILED'
}

function readPerson(
  role: 'author' | 'committer',
  ident: Result,
  entries: ConfigEntry[],
  direct: ConfigEntry[],
  env: Env,
) {
  const configured = (field: 'name' | 'email') => {
    const find = (key: string) => entries.findLast((e) => e.key === key)?.value
    const value = find(`${role}.${field}`) ?? find(`user.${field}`)
    return value ? clean(value) : null
  }
  const person: Ident = (ident.ok && parseIdent(ident.stdout)) || {
    name: configured('name'),
    email: configured('email'),
  }
  const origin = (field: 'name' | 'email') => {
    const variable = `GIT_${role}_${field}`.toUpperCase()
    const found = configSource(role, field, entries, direct, env[variable] !== undefined)
    return field === 'email' && found.source === 'automatic' && env['EMAIL']
      ? { ...found, source: 'environment' as const }
      : found
  }
  return { person, email: origin('email'), name: origin('name') }
}

async function readPush(
  git: Git,
  entries: ConfigEntry[],
  branch: string | null,
  remotes: Result,
): Promise<Status['push']> {
  const empty: Status['push'] = {
    status: 'unavailable',
    remote: null,
    host: null,
    path: null,
    transport: null,
    preferredUser: null,
    account: null,
    credentialHelper: null,
    helperUser: null,
    helperSource: null,
    helperPerUrl: false,
    fetchDiffers: false,
    embeddedCredentials: false,
    verification: 'unknown',
  }
  if (!remotes.ok) return empty
  const chosen = pushRemote(entries, branch, lines(remotes))
  if (chosen.name === null) return { ...empty, status: chosen.status }

  const named = { ...empty, remote: clean(chosen.name) }
  const [pushResult, fetchResult] = await Promise.all([
    git('remote', 'get-url', '--push', '--all', '--', chosen.name),
    git('remote', 'get-url', '--', chosen.name),
  ])
  const urls = lines(pushResult)
  const [url] = urls
  if (url === undefined) return named
  if (urls.length > 1)
    return {
      ...named,
      status: 'multiple',
      embeddedCredentials: urls.some((u) => parseRemote(u).hasCredentials),
    }

  const remote = parseRemote(url)
  const fetchUrl = line(fetchResult)
  const fetch = fetchUrl === null ? null : parseRemote(fetchUrl)
  const web = remote.transport === 'https' || remote.transport === 'http'
  let preferredUser = remote.user
  if (web && !preferredUser) {
    // Built from parsed parts, so credentials in the original URL are not passed on.
    const target = `${remote.transport}://${remote.host}/${remote.path}`
    const match = line(await git('config', '--get-urlmatch', 'credential.username', target))
    preferredUser = match ? safeUsername(match) : null
  }
  const credentials = web ? readCredentials(entries, remote) : null
  return {
    ...named,
    status: 'ok',
    host: remote.host,
    path: remote.path,
    transport: remote.transport,
    preferredUser,
    credentialHelper: credentials?.helper ?? null,
    helperUser: credentials?.user ?? null,
    helperSource: credentials?.source ?? null,
    helperPerUrl: credentials?.perUrl ?? false,
    fetchDiffers:
      fetch !== null &&
      (fetch.host !== remote.host ||
        fetch.path !== remote.path ||
        fetch.transport !== remote.transport ||
        (remote.transport === 'local' && fetchUrl !== url)),
    embeddedCredentials: remote.hasCredentials,
  }
}

export async function readGit(
  run: Run,
  env: Env,
  signal?: AbortSignal,
): Promise<{ ok: false; error: GitError } | { ok: true; value: Omit<Status, 'gh' | 'findings'> }> {
  const git: Git = (...args) => run('git', args, { signal })

  const probe = await git(
    'rev-parse',
    '--is-inside-work-tree',
    '--is-bare-repository',
    '--absolute-git-dir',
  )
  if (!probe.ok) return { ok: false, error: classify(probe) }
  const [inside, bareFlag, gitDir = ''] = lines(probe)
  const bare = bareFlag === 'true'

  const [top, symbolic, commit, config, directConfig, authorIdent, committerIdent, remotes] =
    await Promise.all([
      inside === 'true' ? git('rev-parse', '--show-toplevel') : null,
      git('symbolic-ref', '--quiet', '--short', 'HEAD'),
      git('rev-parse', '--verify', '--quiet', 'HEAD'),
      git('config', '-z', '--show-scope', '--get-regexp', STATUS_KEYS),
      git('config', '--no-includes', '-z', '--show-scope', '--get-regexp', STATUS_KEYS),
      git('var', 'GIT_AUTHOR_IDENT'),
      git('var', 'GIT_COMMITTER_IDENT'),
      git('remote'),
    ])

  const root = (top && line(top)) ?? (bare ? gitDir : gitDir.replace(/[\\/]\.git$/, ''))
  const branch = line(symbolic)
  const entries = config.ok ? parseConfig(config.stdout) : []
  const direct = directConfig.ok ? parseConfig(directConfig.stdout) : []
  const author = readPerson('author', authorIdent, entries, direct, env)
  const committer = readPerson('committer', committerIdent, entries, direct, env).person
  const differs =
    authorIdent.ok &&
    committerIdent.ok &&
    (committer.email !== author.person.email || committer.name !== author.person.name)

  return {
    ok: true,
    value: {
      version: 1,
      repository: clean(bare ? basename(root).replace(/\.git$/, '') : basename(root)),
      branch: branch === null ? null : clean(branch),
      head: branch === null ? 'detached' : commit.ok ? 'branch' : 'unborn',
      bare,
      author: {
        status: authorIdent.ok && author.person.name && author.person.email ? 'ok' : 'incomplete',
        ...author.person,
        source: author.email.source,
        nameSource: author.name.source,
        included: author.email.included,
      },
      committer: differs ? committer : null,
      push: await readPush(git, entries, branch, remotes),
    },
  }
}

const SCOPE_KEYS =
  '^((user|author)\\.(name|email)|credential\\.https://github\\.com\\.(helper|username))$'

/** Reads what decides whether the settings of this clone can be changed safely. */
export async function readScope(
  run: Run,
  env: Env,
): Promise<{ ok: false; error: GitError } | { ok: true; value: Scope }> {
  const git: Git = (...args) => run('git', args)
  const failed = (error: GitError) => ({ ok: false, error }) as const

  const probe = await git(
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir',
    '--is-bare-repository',
  )
  if (!probe.ok) return failed(classify(probe))
  const [commonDir = '', bare] = lines(probe)
  const list = ['-z', '--show-scope', '--get-regexp', SCOPE_KEYS]
  const [worktrees, ident, ...configs] = await Promise.all([
    git('worktree', 'list', '--porcelain'),
    git('var', 'GIT_AUTHOR_IDENT'),
    git('config', ...list),
    git('config', '--local', '--no-includes', ...list),
    git('config', '--local', '--includes', ...list),
  ])
  // Exit code 1 means that no key matched.
  if (!worktrees.ok || configs.some((c) => !c.ok && c.code !== 1)) return failed('GIT_FAILED')
  const [all = [], own = [], included = []] = configs.map((c) => parseConfig(c.stdout))

  const values = (entries: ConfigEntry[]) =>
    Object.fromEntries(
      KEYS.map((key) => [key, entries.filter((e) => e.key === key).map((e) => e.value)]),
    ) as Scope['own']
  const effective = (entries: ConfigEntry[]): Ident => {
    const { 'user.name': names, 'user.email': emails } = values(entries)
    return { name: names.at(-1) ?? null, email: emails.at(-1) ?? null }
  }
  let folder: string
  try {
    folder = realpathSync.native(commonDir)
  } catch {
    return failed('GIT_FAILED')
  }
  return {
    ok: true,
    value: {
      cloneId: createHash('sha256')
        .update(process.platform === 'win32' ? folder.toLowerCase() : folder)
        .digest('hex')
        .slice(0, 32),
      bare: bare === 'true',
      worktrees: lines(worktrees).filter((l) => l.startsWith('worktree ')).length,
      worktreeConfig:
        // The extension alone is harmless: sparse checkout, for example, turns it on.
        all.some((e) => e.scope === 'worktree'),
      fromEnvironment:
        env['GIT_AUTHOR_NAME'] !== undefined ||
        env['GIT_AUTHOR_EMAIL'] !== undefined ||
        all.some((e) => e.scope === 'command' && !e.key.startsWith('credential.')),
      authorKeys: all.some((e) => e.key.startsWith('author.')),
      own: values(own),
      included: values(included),
      inherited: effective(all.filter((e) => e.scope !== 'local')),
      author: (ident.ok && parseIdent(ident.stdout)) || effective(all),
    },
  }
}

/** The only write GitFlip makes: one of `KEYS`, in this clone. A list goes value by value. */
export async function writeSetting(run: Run, { key, before, after }: Change): Promise<boolean> {
  const write = async (...args: string[]) =>
    (await run('git', ['config', '--local', ...args], { timeoutMs: 10_000 })).ok
  const [only = ''] = before
  if (!after.length)
    // Removes the key only while it still holds the value that was read.
    return before.length > 1
      ? write('--unset-all', '--', key)
      : write('--unset', '--fixed-value', '--', key, only)
  for (const [i, value] of after.entries()) {
    const mode = i ? ['--add'] : before.length > 1 ? ['--replace-all'] : []
    if (!(await write(...mode, '--', key, value))) return false
  }
  return true
}

const CREDENTIAL_KEYS = '^credential\\.(.*\\.)?(helper|username|usehttppath)$'

/** Reads what decides whether the push account can change. No manager is run. */
export async function readAccountScope(
  run: Run,
  push: Status['push'],
): Promise<AccountScope | null> {
  const git: Git = (...args) => run('git', args)
  const list = ['-z', '--show-scope', '--get-regexp', CREDENTIAL_KEYS]
  const [remotes, headers, ...configs] = await Promise.all([
    git('remote'),
    // Names only: a header may contain a credential.
    git('config', '--name-only', '--get-regexp', '^http\\.(.*\\.)?extraheader$'),
    git('config', ...list),
    git('config', '--local', '--no-includes', ...list),
    git('config', '--local', '--includes', ...list),
  ])
  if ([headers, ...configs].some((c) => !c.ok && c.code !== 1)) return null
  const [all = [], own = [], included = []] = configs.map((c) => parseConfig(c.stdout))

  const address = {
    transport: push.transport ?? 'other',
    host: push.host,
    path: push.path,
    user: null,
    hasCredentials: false,
  }
  const rule = ({ key }: Pick<ConfigEntry, 'key'>) => /^\w+\.(?:(.+)\.)?\w+$/s.exec(key)?.[1]
  // What is not interpreted counts as applying.
  const applies = (entry: Pick<ConfigEntry, 'key'>) => appliesTo(rule(entry), address) !== false
  const values = (key: string) => own.filter((e) => e.key === key).map((e) => e.value)
  const mine = Object.values(ACCOUNT_KEYS) as string[]
  const chain = credentialChain(all, address)
  const paths = all.findLast((e) => e.key.endsWith('.usehttppath') && applies(e))?.value

  const users = await Promise.all(
    lines(remotes).map(async (name) => ({
      name,
      urls: lines(await git('remote', 'get-url', '--push', '--all', '--', name)).map(parseRemote),
    })),
  )
  return {
    push,
    chain: chain ? chain.map((c) => c.helper) : ['unknown'],
    trusted: !!chain?.length && chain.every((c) => trustedHelper(c.value, c.scope)),
    own: {
      [ACCOUNT_KEYS.helper]: values(ACCOUNT_KEYS.helper),
      [ACCOUNT_KEYS.username]: values(ACCOUNT_KEYS.username),
    },
    included: included.filter(applies).length !== own.filter(applies).length,
    otherLocal:
      own.some((e) => !mine.includes(e.key) && applies(e)) ||
      all.some((e) => e.scope === 'worktree' && applies(e)),
    fromEnvironment: all.some((e) => e.scope === 'command' && applies(e)),
    extraHeader: lines(headers).some((key) => applies({ key })),
    useHttpPath: paths !== undefined && !/^(false|no|off|0|)$/i.test(paths),
    urlUser: users.find((r) => r.name === push.remote)?.urls[0]?.user ?? null,
    otherRemotes: users
      .filter(
        ({ name, urls }) =>
          name !== push.remote &&
          urls.some((u) => u.transport === 'https' && u.host === 'github.com'),
      )
      .map(({ name }) => clean(name)),
  }
}

/** Stops an alias of the project from taking the place of GCM when it is not installed. */
const NO_ALIAS = ['-c', 'alias.credential-manager=!exit 9']

/** Whether Git Credential Manager has this account. It lists names only, without a network. */
export async function gcmHas(run: Run, login: string): Promise<boolean> {
  const args = [...NO_ALIAS, 'credential-manager', 'github', 'list']
  const result = await run('git', args, { timeoutMs: 10_000 })
  // Version 3 writes the list to stderr. Only a whole line equal to the account counts.
  const names = result.ok ? `${result.stdout}\n${result.stderr ?? ''}`.split('\n') : []
  return names.some((name) => name.trim().toLowerCase() === login.toLowerCase())
}

/**
 * The credential Git would send to github.com. Only for chains of known managers, and only when
 * the person asks for a check: the answer is a secret, kept in memory by the caller.
 */
export async function askCredential(
  run: Run,
  { push, urlUser }: AccountScope,
  signal?: AbortSignal,
): Promise<string | null> {
  const input = ['protocol=https', 'host=github.com', `path=${push.path ?? ''}.git`]
  if (urlUser) input.push(`username=${urlUser}`)
  const result = await run('git', [...NO_ALIAS, 'credential', 'fill'], {
    signal,
    timeoutMs: 15_000,
    input: input.join('\n') + '\n\n',
    // Without these an editor could open a window to ask for a password.
    env: { GIT_ASKPASS: '', SSH_ASKPASS: '' },
  })
  return result.ok ? (/^password=(\S+)$/m.exec(result.stdout)?.[1] ?? null) : null
}

/** Name and email Git would use outside any project. */
export async function readIdentity(run: Run, signal?: AbortSignal): Promise<Ident> {
  const get = async (key: string) => {
    const value = line(await run('git', ['config', '--get', key], { signal }))
    return value ? clean(value) : null
  }
  const [name, email] = await Promise.all([get('user.name'), get('user.email')])
  return { name, email }
}
