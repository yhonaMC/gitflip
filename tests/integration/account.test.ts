import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { askCredential, gcmHas } from '../../src/adapters/git.js'
import { createRunner, type Result, type Run } from '../../src/adapters/process.js'
import { createStore } from '../../src/adapters/store.js'
import { createChanges, type Changes } from '../../src/app/change.js'
import type { Parts } from '../../src/core/plan.js'
import { sampleProfile } from '../fixtures.js'
import { fail, ok, runner, sandbox, type Sandbox } from './sandbox.js'

const home = sampleProfile()
const work = sampleProfile({
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Work',
  authorName: 'Alex Work',
  email: 'alex@work.example',
  github: { username: 'alex-work', host: 'github.com' },
})
const GH_HELPER = '!gh auth git-credential'
const REPORTED =
  '!f() { test "$1" = get && echo username=alex-work && echo "password=$(gh auth token --user alex-work)"; }; f'
const HELPER = 'credential.https://github.com.helper'
const USERNAME = 'credential.https://github.com.username'

/** Double of gh: two signed-in accounts, alex-work active. */
const gh = (args: string[]) => {
  if (args[0] === 'config') return ok('alex-work\n')
  if (args[1] === 'token') {
    const user = args[args.indexOf('--user') + 1]
    return user === 'alex-work' || user === 'alex-home'
      ? ok(`secret-${user}\n`)
      : fail(1, 'no token')
  }
  return fail(1)
}
/** The same for the helper, which Git starts by itself through a shell. */
function ghOnPath(box: Sandbox) {
  const bin = join(box.root, 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(
    join(bin, 'gh'),
    '#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = --user ] && u=$2; shift; done\ncase "$u" in alex-home|alex-work) echo "secret-$u";; *) exit 1;; esac\n',
  )
  chmodSync(join(bin, 'gh'), 0o755)
  const key = Object.keys(box.env).find((k) => /^path$/i.test(k)) ?? 'PATH'
  box.env[key] = bin + delimiter + (box.env[key] ?? '')
}

function setup(globalConfig = `[credential "https://github.com"]\n\thelper = ${GH_HELPER}\n`) {
  const box = sandbox()
  ghOnPath(box)
  writeFileSync(
    box.globalConfig,
    `[user]\n\tname = Global\n\temail = global@work.example\n${globalConfig}`,
  )
  const state = join(box.root, 'state')
  const clone = (name: string, url: string | null = `https://github.com/demo/${name}.git`) => {
    const dir = box.repo(name, { identity: false })
    if (url) box.git(dir, 'remote', 'add', 'origin', url)
    return dir
  }
  const at = (dir: string, wrap: (run: Run) => Run = (r) => r, env = box.env) =>
    createChanges(
      wrap(runner({ ...box, env }, dir, gh)),
      env,
      createStore({ config: join(box.root, 'config'), state }),
    )
  return { box, clone, at, state }
}
const config = (dir: string) => readFile(join(dir, '.git', 'config'), 'utf8')
async function use(changes: Changes, profile = home, parts: Parts = 'both') {
  const prepared = await changes.prepare(profile, parts)
  if (prepared.status !== 'ready') throw new Error(JSON.stringify(prepared))
  return changes.commit(prepared.plan)
}
async function undo(changes: Changes) {
  const prepared = await changes.prepareUndo()
  if (prepared.status !== 'ready') throw new Error(JSON.stringify(prepared))
  return changes.commit(prepared.plan)
}
/** Which account real Git would authenticate with. Nothing is sent anywhere. */
async function gitAnswers(box: Sandbox, dir: string) {
  const run = createRunner({ cwd: dir, env: box.env })
  const input = 'protocol=https\nhost=github.com\npath=demo/x.git\n\n'
  const result = await run('git', ['credential', 'fill'], { input, env: { GIT_ASKPASS: '' } })
  return /^password=(.*)$/m.exec(result.stdout)?.[1] ?? null
}

test('two clones use two accounts at once; global settings and gh stay the same', async () => {
  const { box, clone, at } = setup()
  const [a, b, c] = [clone('a'), clone('b'), clone('c')]
  const before = [await readFile(box.globalConfig, 'utf8'), await config(c)]
  expect(await use(at(a), home)).toEqual({ status: 'done' })
  expect(await use(at(b), work)).toEqual({ status: 'done' })
  expect(await gitAnswers(box, a)).toBe('secret-alex-home')
  expect(await gitAnswers(box, b)).toBe('secret-alex-work')
  expect(box.git(a, 'config', 'user.email').trim()).toBe(home.email)
  expect(box.git(b, 'config', 'user.email').trim()).toBe(work.email)
  expect([await readFile(box.globalConfig, 'utf8'), await config(c)]).toEqual(before)
})

test('a joint change is undone as one, byte by byte', async () => {
  const { clone, at } = setup()
  const dir = clone('a')
  const before = await config(dir)
  await use(at(dir))
  expect(await undo(at(dir))).toEqual({ status: 'done' })
  expect(await config(dir)).toBe(before)
})

test('only the author, or only the account', async () => {
  const { box, clone, at } = setup()
  const [a, b] = [clone('a'), clone('b')]
  await use(at(a), home, 'author')
  expect(await config(a)).not.toContain('credential')
  await use(at(b), home, 'account')
  expect(await config(b)).not.toContain('[user]')
  expect(await gitAnswers(box, b)).toBe('secret-alex-home')
})

test('the custom helper reported by a user migrates and comes back exactly', async () => {
  const { box, clone, at } = setup()
  const dir = clone('a')
  box.git(dir, 'config', HELPER, '')
  box.git(dir, 'config', '--add', HELPER, REPORTED)
  const before = await config(dir)
  expect(await gitAnswers(box, dir)).toBe('secret-alex-work')
  const prepared = await at(dir).prepare(home, 'account')
  expect(prepared).toMatchObject({
    plan: { account: { from: 'alex-work', to: 'alex-home', method: 'gh_account' } },
  })
  await use(at(dir), home, 'account')
  expect(await gitAnswers(box, dir)).toBe('secret-alex-home')
  await undo(at(dir))
  expect(await config(dir)).toBe(before)
})

test('GCM: a local preference, chosen only when GCM has the account', async () => {
  const { box, clone, at } = setup('[credential]\n\thelper = manager\n')
  const dir = clone('a')
  const gcm =
    (list: string) =>
    (run: Run): Run =>
    (tool, args, options) =>
      args.includes('credential-manager') ? Promise.resolve(ok(list)) : run(tool, args, options)
  expect(await use(at(dir, gcm('alex-home\r\n')), home, 'account')).toEqual({ status: 'done' })
  expect(box.git(dir, 'config', '--local', '--get', USERNAME).trim()).toBe('alex-home')
  expect(await config(dir)).not.toContain('helper')
  const other = clone('b')
  await use(at(other, gcm('')), home, 'account')
  expect(await gitAnswers(box, other)).toBe('secret-alex-home')
})

// GCM 3 writes the list to stderr and leaves stdout empty (seen in Git for Windows 2.56).
test.each<[string, Result, string]>([
  ['the list', { ok: true, stdout: '', stderr: 'other\r\nAlex-Home\r\n' }, 'gcm'],
  [
    'a message that names it',
    { ok: true, stdout: '', stderr: 'no alex-home here\n' },
    'gh_account',
  ],
  ['a failure', fail(1, 'alex-home\n'), 'gh_account'],
])('GCM 3 answers in stderr: %s', async (_, answer, method) => {
  const { clone, at } = setup('[credential]\n\thelper = manager\n')
  const wrap =
    (run: Run): Run =>
    (tool, args, options) =>
      args.includes('credential-manager') ? Promise.resolve(answer) : run(tool, args, options)
  expect(await at(clone('a'), wrap).prepare(home, 'account')).toMatchObject({
    plan: { account: { method } },
  })
})

describe('what cannot change keeps working for the rest', () => {
  test.each([
    ['NO_REMOTE', null],
    ['SSH', 'git@github.com:demo/a.git'],
    ['HOST', 'https://gitlab.com/demo/a.git'],
    ['EMBEDDED', 'https://alex-home:pw@github.com/demo/a.git'],
  ])('%s: only the author', async (block, url) => {
    const { clone, at } = setup()
    const changes = at(clone('a', url))
    expect(await changes.options(home)).toMatchObject({
      author: { status: 'ready' },
      account: { status: 'blocked', block },
      both: { status: 'blocked', block },
    })
    expect(await use(changes, home, 'author')).toEqual({ status: 'done' })
  })
  test('an author fixed by the terminal does not stop the account', async () => {
    const { box, clone, at } = setup()
    const env = { ...box.env, GIT_AUTHOR_EMAIL: 'env@work.example' }
    expect(await at(clone('a'), undefined, env).options(home)).toMatchObject({
      author: { status: 'blocked', block: 'ENVIRONMENT' },
      account: { status: 'ready' },
    })
  })
  test('an account that is not signed in', async () => {
    const { clone, at } = setup()
    const lost = sampleProfile({ github: { username: 'alex-lost', host: 'github.com' } })
    expect(await at(clone('a')).prepare(lost, 'account')).toEqual({
      status: 'blocked',
      block: 'NOT_SIGNED_IN',
    })
  })
  test('unknown helpers are neither run nor changed', async () => {
    const { box, clone, at } = setup()
    const dir = clone('a')
    const mark = join(box.root, 'ran').replaceAll('\\', '/')
    box.git(dir, 'config', HELPER, `!echo x > "${mark}"; echo username=alex-home`)
    const before = await config(dir)
    expect(await at(dir).prepare(home, 'account')).toMatchObject({ block: 'CUSTOM_HELPER' })
    expect(await at(dir).accountScope()).toMatchObject({ trusted: false })
    expect(await config(dir)).toBe(before)
    expect(await readdir(box.root)).not.toContain('ran')
  })
  test('credentials set by the terminal or by a header', async () => {
    const { box, clone, at } = setup()
    const dir = clone('a')
    const env = {
      ...box.env,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'credential.helper',
      GIT_CONFIG_VALUE_0: 'store',
    }
    expect(await at(dir, undefined, env).prepare(home, 'account')).toMatchObject({
      block: 'ENVIRONMENT',
    })
    box.git(dir, 'config', 'http.https://github.com/.extraheader', 'AUTHORIZATION: basic c2VjcmV0')
    const blocked = await at(dir).prepare(home, 'account')
    expect(blocked).toMatchObject({ block: 'EXTRA_HEADER' })
    expect(JSON.stringify(blocked)).not.toContain('c2VjcmV0')
  })
  test('other remotes on github.com are announced, since the change reaches them', async () => {
    const { box, clone, at } = setup()
    const dir = clone('a')
    box.git(dir, 'remote', 'add', 'upstream', 'https://github.com/other/a.git')
    box.git(dir, 'remote', 'add', 'mirror', 'https://gitlab.com/other/a.git')
    expect(await at(dir).prepare(home, 'account')).toMatchObject({
      plan: { account: { otherRemotes: ['upstream'] } },
    })
  })
})

describe('failures', () => {
  const failing =
    (nth: number) =>
    (run: Run): Run => {
      let count = 0
      return (tool, args, options) =>
        args[1] === '--local' && args.includes('--') && ++count === nth
          ? Promise.resolve(fail(1))
          : run(tool, args, options)
    }
  test.each([1, 2, 3, 4])('write %i of 4 fails: everything goes back', async (nth) => {
    const { clone, at } = setup()
    const dir = clone('a')
    const before = await config(dir)
    expect(await use(at(dir, failing(nth)))).toEqual({ status: 'reverted' })
    expect(await config(dir)).toBe(before)
    expect(await at(dir).read()).toEqual({ ok: true, last: null, pending: null })
  })
  test('interrupted inside the helper list: recovery completes it', async () => {
    const { box, clone, at, state } = setup()
    const dir = clone('a')
    const before = await config(dir)
    let count = 0
    const dead = at(
      dir,
      (run) => (tool, args, options) =>
        args[1] === '--local' && args.includes('--') && ++count === 4
          ? new Promise(() => undefined)
          : run(tool, args, options),
    )
    const prepared = await dead.prepare(home, 'both')
    if (prepared.status !== 'ready') throw new Error('not ready')
    void dead.commit(prepared.plan)
    await expect.poll(() => count, { timeout: 5000 }).toBe(4)
    // With the list half written Git has no helper at all: it never uses another account.
    expect(await gitAnswers(box, dir)).toBeNull()
    const locks = join(state, 'clones')
    const lock = (await readdir(locks)).find((f) => f.endsWith('.lock')) ?? ''
    await writeFile(join(locks, lock), JSON.stringify({ pid: 2 ** 30, token: 'x' }))
    expect(await at(dir).recover()).toEqual({ status: 'done' })
    expect(await config(dir)).toBe(before)
  })
  test('an external change to the account stops undo', async () => {
    const { box, clone, at } = setup()
    const dir = clone('a')
    await use(at(dir))
    box.git(dir, 'config', '--replace-all', HELPER, 'store')
    expect(await at(dir).prepareUndo()).toEqual({ status: 'conflict' })
    expect(box.git(dir, 'config', '--local', '--get', HELPER).trim()).toBe('store')
  })
})

test('the history has no secrets', async () => {
  const { clone, at, state } = setup()
  await use(at(clone('a')))
  const [file = ''] = await readdir(join(state, 'clones'))
  const text = await readFile(join(state, 'clones', file), 'utf8')
  expect(text).toContain('alex-home')
  expect(text).not.toContain('secret-')
})

test('a history written by phase 2 can still be undone', async () => {
  const { box, clone, at, state } = setup()
  const dir = clone('a')
  await use(at(dir), home, 'author')
  const folder = join(state, 'clones')
  const [file = ''] = await readdir(folder)
  const old = {
    kind: 'apply',
    profileId: home.id,
    date: '2026-12-21T00:00:00.000Z',
    changes: [
      { key: 'user.name', before: null, after: home.authorName },
      { key: 'user.email', before: null, after: home.email },
    ],
  }
  await writeFile(join(folder, file), JSON.stringify({ version: 1, last: old, pending: null }))
  expect(await undo(at(dir))).toEqual({ status: 'done' })
  expect(box.git(dir, 'config', 'user.email').trim()).toBe('global@work.example')
})

test('an alias of the project never replaces a missing manager', async () => {
  const { box, clone, at } = setup('[credential]\n\thelper = manager\n')
  const dir = clone('a')
  const mark = join(box.root, 'ran').replaceAll('\\', '/')
  box.git(dir, 'config', 'alias.credential-manager', `!echo x > "${mark}"`)
  // Where GCM is installed Git never looks at the alias; elsewhere this is what stops it.
  const run = createRunner({ cwd: dir, env: box.env })
  await gcmHas(run, 'alex-home')
  await askCredential(run, await at(dir).accountScope())
  expect(await readdir(box.root)).not.toContain('ran')
})

describe('settings per worktree', () => {
  const enabled = () => {
    const made = setup()
    const dir = made.clone('a')
    made.box.git(dir, 'config', 'extensions.worktreeConfig', 'true')
    return { ...made, dir }
  }
  test('do not matter when they say nothing about the identity', async () => {
    const { box, dir, at } = enabled()
    box.git(dir, 'config', '--worktree', 'core.longpaths', 'true')
    const before = await config(dir)
    expect(await use(at(dir))).toEqual({ status: 'done' })
    expect(await gitAnswers(box, dir)).toBe('secret-alex-home')
    await undo(at(dir))
    expect(await config(dir)).toBe(before)
  })
  test.each([
    ['user.email', 'WORKTREE_CONFIG'],
    [HELPER, 'WORKTREE_CONFIG'],
    ['credential.helper', 'LOCAL_HELPER'],
  ])('stop the change when they set %s', async (key, block) => {
    const { box, dir, at } = enabled()
    box.git(dir, 'config', '--worktree', key, 'store')
    expect(await at(dir).prepare(home, 'both')).toEqual({ status: 'blocked', block })
  })
})
