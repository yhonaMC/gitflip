import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import type { Result, Run } from '../../src/adapters/process.js'
import { inspect } from '../../src/app/inspect.js'
import type { Status } from '../../src/core/identity.js'
import { fail, missing, ok, runner, sandbox, type Sandbox } from './sandbox.js'

const ghWork = () => ok('alex-work\n')

async function read(
  box: Sandbox,
  cwd: string,
  extraEnv: Record<string, string> = {},
  gh?: (args: string[]) => Result,
): Promise<Status> {
  const env = { ...box.env, ...extraEnv }
  const result = await inspect(runner({ ...box, env }, cwd, gh), env)
  if (!result.ok) throw new Error(result.error)
  return result.status
}

test('case 1: outside Git it explains and does not initialise anything', async () => {
  const box = sandbox()
  expect(await inspect(runner(box, box.home), box.env)).toEqual({
    ok: false,
    error: 'NOT_A_REPOSITORY',
  })
})

test('case 2: Git missing', async () => {
  const run: Run = () => Promise.resolve(missing)
  expect(await inspect(run, {})).toEqual({ ok: false, error: 'GIT_MISSING' })
})

test('Git refusing an untrusted folder is reported, not worked around', async () => {
  const run: Run = () =>
    Promise.resolve(fail(128, "fatal: detected dubious ownership in repository at '/x'"))
  expect(await inspect(run, {})).toEqual({ ok: false, error: 'GIT_UNTRUSTED' })
})

test('main story: the three identities are independent', async () => {
  const box = sandbox()
  const dir = box.repo()
  box.git(dir, 'remote', 'add', 'origin', 'https://github.com/demo/demo-shop.git')
  box.git(dir, 'config', 'credential.https://github.com.username', 'alex-home')
  box.git(dir, 'config', 'credential.helper', 'manager')
  const status = await read(box, dir, {}, ghWork)
  expect(status).toMatchObject({
    version: 1,
    repository: 'demo-shop',
    branch: 'main',
    author: { status: 'ok', email: 'alex@work.example', source: 'local' },
    push: {
      status: 'ok',
      host: 'github.com',
      path: 'demo/demo-shop',
      transport: 'https',
      preferredUser: 'alex-home',
      credentialHelper: 'gcm',
      verification: 'unknown',
    },
    gh: { status: 'configured', user: 'alex-work', source: 'config', verification: 'unknown' },
    findings: ['PREFERENCES_DIFFER'],
  })
  expect(JSON.stringify(status)).not.toContain(box.root.replaceAll('\\', '\\\\'))
})

test('a local helper that fixes the account is recognised without running it', async () => {
  const box = sandbox()
  const dir = box.repo()
  const trace = join(box.root, 'executed')
  box.git(dir, 'remote', 'add', 'origin', 'https://github.com/demo/demo-shop.git')
  box.git(dir, 'config', 'credential.helper', 'manager')
  box.git(dir, 'config', '--add', 'credential.https://github.com.helper', '')
  box.git(
    dir,
    'config',
    '--add',
    'credential.https://github.com.helper',
    `!f() { touch "${trace}"; echo username=alex-home; echo "password=$(gh auth token --user alex-home)"; }; f`,
  )
  const { push, findings } = await read(box, dir, {}, ghWork)
  expect(push).toMatchObject({
    account: { login: 'alex-home', basis: 'helper' },
    credentialHelper: 'gh_account',
    helperSource: 'local',
    helperPerUrl: true,
  })
  expect(findings).toContain('PREFERENCES_DIFFER')
  expect(existsSync(trace)).toBe(false)
  expect(JSON.stringify(push)).not.toContain('password')
})

test('a username rule for another host is not used', async () => {
  const box = sandbox()
  const dir = box.repo()
  box.git(dir, 'remote', 'add', 'origin', 'https://github.com/demo/demo-shop.git')
  box.git(dir, 'config', 'credential.https://gitlab.com.username', 'someone')
  expect((await read(box, dir)).push.preferredUser).toBeNull()
})

test('a token stored as username is not shown', async () => {
  const box = sandbox()
  const dir = box.repo()
  box.git(dir, 'remote', 'add', 'origin', 'https://github.com/demo/demo-shop.git')
  box.git(dir, 'config', 'credential.username', 'ghp_SECRETSECRETSECRET')
  expect(JSON.stringify(await read(box, dir))).not.toContain('SECRET')
})

test('case 3: without gh the author is still available', async () => {
  const box = sandbox()
  const status = await read(box, box.repo())
  expect(status.author.email).toBe('alex@work.example')
  expect(status.gh).toMatchObject({ status: 'missing', user: null })
})

test.each([
  ['no saved account', fail(1, 'could not find key "user"'), 'no_session'],
  ['crash', fail(2, 'boom'), 'unavailable'],
  ['timeout', { ...missing, reason: 'timeout' } as Result, 'unavailable'],
  ['unexpected text', ok('two words\n'), 'unavailable'],
])('gh %s degrades without failing', async (_, result, expected) => {
  const box = sandbox()
  const status = await read(box, box.repo(), {}, () => result)
  expect(status.gh).toMatchObject({ status: expected, user: null })
  expect(status.author.status).toBe('ok')
})

test('case 5: a token in the environment is announced without its value', async () => {
  const box = sandbox()
  const status = await read(box, box.repo(), { GH_TOKEN: 'ghp_SECRET' }, ghWork)
  expect(status.gh).toMatchObject({ status: 'env_token', user: null, savedUser: 'alex-work' })
  expect(status.findings).toContain('GH_ENV_TOKEN')
  expect(JSON.stringify(status)).not.toContain('SECRET')
})

test('case 6: GIT_AUTHOR_EMAIL shows the effective author', async () => {
  const box = sandbox()
  const status = await read(box, box.repo(), { GIT_AUTHOR_EMAIL: 'env@example.com' })
  expect(status.author).toMatchObject({
    email: 'env@example.com',
    source: 'environment',
    nameSource: 'local',
  })
  expect(status.committer).toMatchObject({ email: 'alex@work.example' })
  expect(status.findings).toEqual(expect.arrayContaining(['AUTHOR_FROM_ENV', 'COMMITTER_DIFFERS']))
})

test('incomplete author keeps the part that is known', async () => {
  const box = sandbox()
  const dir = box.repo('demo', { identity: false })
  box.git(dir, 'config', 'user.useConfigOnly', 'true')
  box.git(dir, 'config', 'user.name', 'Alex Rivera')
  const status = await read(box, dir)
  expect(status.author).toMatchObject({ status: 'incomplete', name: 'Alex Rivera', email: null })
  expect(status.findings[0]).toBe('AUTHOR_INCOMPLETE')
})

test('inherited and included values are told apart', async () => {
  const box = sandbox()
  const dir = box.repo('demo', { identity: false })
  writeFileSync(join(box.home, 'work.inc'), '[user]\n\temail = inc@example.com\n')
  writeFileSync(
    box.globalConfig,
    '[user]\n\tname = Alex\n\temail = base@example.com\n[include]\n\tpath = work.inc\n',
  )
  expect((await read(box, dir)).author).toMatchObject({
    email: 'inc@example.com',
    source: 'global',
    included: true,
  })
})

describe('case 7: HEAD states', () => {
  test('branch without commits', async () => {
    const box = sandbox()
    expect(await read(box, box.repo())).toMatchObject({ branch: 'main', head: 'unborn' })
  })
  test('with commits, then detached', async () => {
    const box = sandbox()
    const dir = box.repo()
    box.git(dir, 'commit', '-q', '--allow-empty', '-m', 'one')
    expect(await read(box, dir)).toMatchObject({ branch: 'main', head: 'branch' })
    box.git(dir, 'checkout', '-q', '--detach')
    expect(await read(box, dir)).toMatchObject({ branch: null, head: 'detached' })
  })
})

test('case 8: the push destination is used when fetch differs', async () => {
  const box = sandbox()
  const dir = box.repo()
  box.git(dir, 'remote', 'add', 'origin', 'https://github.com/upstream/shop.git')
  box.git(dir, 'config', 'remote.origin.pushurl', 'git@github.com:alex-home/shop.git')
  const status = await read(box, dir)
  expect(status.push).toMatchObject({
    path: 'alex-home/shop',
    transport: 'ssh',
    fetchDiffers: true,
  })
  expect(status.findings).toContain('FETCH_PUSH_DIFFER')
})

test('branch pushRemote selects the remote', async () => {
  const box = sandbox()
  const dir = box.repo()
  box.git(dir, 'remote', 'add', 'origin', 'https://github.com/upstream/shop.git')
  box.git(dir, 'remote', 'add', 'fork', 'https://github.com/alex-home/shop.git')
  box.git(dir, 'config', 'branch.main.pushRemote', 'fork')
  expect((await read(box, dir)).push).toMatchObject({ remote: 'fork', path: 'alex-home/shop' })
})

test('case 9: several push URLs are not summarised as one account', async () => {
  const box = sandbox()
  const dir = box.repo()
  box.git(dir, 'remote', 'add', 'origin', 'https://github.com/a/a.git')
  box.git(dir, 'remote', 'set-url', '--add', '--push', 'origin', 'https://github.com/a/a.git')
  box.git(dir, 'remote', 'set-url', '--add', '--push', 'origin', 'https://gitlab.com/b/b.git')
  expect((await read(box, dir)).push).toMatchObject({ status: 'multiple', host: null })
})

test('case 10: SSH is explained and has no HTTPS preference', async () => {
  const box = sandbox()
  const dir = box.repo()
  box.git(dir, 'remote', 'add', 'origin', 'git@github.com:demo/shop.git')
  box.git(dir, 'config', 'credential.https://github.com.username', 'alex-home')
  const status = await read(box, dir)
  expect(status.push).toMatchObject({ transport: 'ssh', preferredUser: null })
  expect(status.findings).toContain('PUSH_SSH')
})

test('case 16 (read part): linked worktrees can be inspected', async () => {
  const box = sandbox()
  const dir = box.repo()
  box.git(dir, 'commit', '-q', '--allow-empty', '-m', 'one')
  box.git(dir, 'worktree', 'add', '-q', '-b', 'feature', join(box.root, 'linked'))
  expect(await read(box, join(box.root, 'linked'))).toMatchObject({
    repository: 'linked',
    branch: 'feature',
  })
})

test('case 19: spaces and Unicode in the path, from a subfolder', async () => {
  const box = sandbox()
  const dir = box.repo('mi tienda ñ 山')
  const sub = join(dir, 'src folder')
  mkdirSync(sub)
  expect((await read(box, sub)).repository).toBe('mi tienda ñ 山')
})

test('case 20: ANSI and credentials never come out', async () => {
  const box = sandbox()
  const dir = box.repo()
  box.git(dir, 'config', 'user.name', 'Alex \x1b[31mred')
  box.git(dir, 'remote', 'add', 'origin', 'https://alex:SECRET@github.com/demo/shop.git?t=SECRET')
  const status = await read(box, dir)
  // eslint-disable-next-line no-control-regex
  expect(JSON.stringify(status)).not.toMatch(/SECRET|\\u001b|\x1b/)
  expect(status.findings).toContain('EMBEDDED_CREDENTIALS')
})

test('case 28: a bare repository is explained', async () => {
  const box = sandbox()
  const dir = box.repo()
  box.git(box.root, 'clone', '-q', '--bare', dir, 'shop.git')
  const status = await read(box, join(box.root, 'shop.git'))
  expect(status).toMatchObject({ repository: 'shop', bare: true })
  expect(status.findings).toContain('BARE_REPOSITORY')
})

test('inside .git the project name is still the folder', async () => {
  const box = sandbox()
  expect(await read(box, join(box.repo(), '.git'))).toMatchObject({
    repository: 'demo-shop',
    bare: false,
  })
})

test('inspecting writes nothing to Git configuration', async () => {
  const box = sandbox()
  const dir = box.repo()
  box.git(dir, 'remote', 'add', 'origin', 'https://github.com/demo/shop.git')
  const hash = () =>
    [box.globalConfig, join(dir, '.git', 'config'), join(dir, '.git', 'HEAD')].map((f) =>
      createHash('sha256').update(readFileSync(f)).digest('hex'),
    )
  const before = hash()
  await read(box, dir, {}, ghWork)
  expect(hash()).toEqual(before)
})

test('cancelling rejects instead of returning partial data', async () => {
  const box = sandbox()
  const signal = AbortSignal.abort()
  await expect(inspect(runner(box, box.repo()), box.env, signal)).rejects.toThrow()
})
