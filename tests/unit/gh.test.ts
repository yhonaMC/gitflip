import { describe, expect, test } from 'vitest'
import { checkAccess, ghHas, listAccounts, readEmails } from '../../src/adapters/gh.js'
import type { Env, Result, Run } from '../../src/adapters/process.js'

const ok = (stdout: string): Result => ({ ok: true, stdout })
const fail = (code: number, stdout = '', stderr = ''): Result => ({
  ok: false,
  reason: 'failed',
  code,
  stdout,
  stderr,
})
const timeout: Result = { ok: false, reason: 'timeout', code: null, stdout: '', stderr: '' }
const missing: Result = { ok: false, reason: 'missing', code: null, stdout: '', stderr: '' }

/** What `gh api --include` prints. */
const http = (code: number, body: unknown = {}, headers: string[] = []): Result => {
  const text = [`HTTP/2.0 ${code} X`, ...headers, '', JSON.stringify(body)].join('\r\n')
  return code < 400 ? ok(text) : fail(1, text, `gh: message (HTTP ${code})`)
}
const repo = (push: boolean, extra = {}) => http(200, { permissions: { push }, ...extra })
const offline = fail(1, '', 'error connecting to api.github.com')

interface Account {
  login: string
  state?: string
  error?: string
  active?: boolean
  tokenSource?: string
}
const hosts = (...accounts: Account[]) =>
  ok(
    JSON.stringify({
      hosts: { 'github.com': accounts.map((a) => ({ state: 'success', active: false, ...a })) },
    }),
  )

interface World {
  accounts?: Result
  /** Repository answer by account; `ambient` is a call without a chosen token. */
  repo?: Record<string, Result>
  branch?: Result
  rules?: Result
  user?: Result
  statusHelp?: string
  tokenHelp?: string
}
const calls: { args: string[]; env: Env }[] = []

/** Tokens are `fake-token-<login>`, so a leak or a mix-up between accounts is visible. */
function gh(world: World): Run {
  calls.length = 0
  return (_tool, args, options = {}) => {
    const env = options.env ?? {}
    calls.push({ args, env })
    const line = args.join(' ')
    const reply = (): Result => {
      if (line === 'auth status --help') return ok(world.statusHelp ?? '--json fields')
      if (line === 'auth token --help') return ok(world.tokenHelp ?? '--user string')
      if (line.startsWith('auth status')) return world.accounts ?? hosts()
      if (line.startsWith('auth token'))
        return ok(`fake-token-${args[args.indexOf('--user') + 1]}\n`)
      if (line.includes('/rules/branches/')) return world.rules ?? http(200, [])
      if (line.includes('/branches/')) return world.branch ?? http(200, { protected: false })
      if (line.includes(' repos/')) {
        const who = env['GH_TOKEN']?.replace('fake-token-', '') ?? 'ambient'
        return world.repo?.[who] ?? http(404)
      }
      return world.user ?? http(401)
    }
    return Promise.resolve(reply())
  }
}

const target = { path: 'demo/shop', branch: 'main' }
const three = hosts({ login: 'work', active: true }, { login: 'home' }, { login: 'side' })
const states = async (world: World): Promise<Record<string, string>> => {
  const { accounts } = await checkAccess(gh(world), target)
  return Object.fromEntries(accounts.map((a) => [a.login ?? 'none', a.reason ?? a.state]))
}
const one = async (answer: Result) => {
  const world = { accounts: hosts({ login: 'work', active: true }), repo: { work: answer } }
  return (await checkAccess(gh(world), target)).accounts[0]
}

describe('several accounts', () => {
  test('each one is asked with its own token and gets its own answer', async () => {
    const world = {
      accounts: three,
      repo: { work: http(404), home: repo(true), side: repo(false) },
    }
    expect((await checkAccess(gh(world), target)).accounts).toEqual([
      { login: 'work', active: true, state: 'unconfirmed', reason: 'not_found' },
      { login: 'home', active: false, state: 'write', reason: null },
      { login: 'side', active: false, state: 'read', reason: null },
    ])
  })
  test('several can write', async () => {
    expect(
      await states({ accounts: three, repo: { work: repo(true), home: repo(true) } }),
    ).toMatchObject({ work: 'write', home: 'write' })
  })
  test('one failing account does not hide the others', async () => {
    expect(
      await states({ accounts: three, repo: { work: timeout, home: http(500), side: repo(true) } }),
    ).toEqual({ work: 'connection', home: 'unverified', side: 'write' })
  })
})

describe('answers for one account', () => {
  test.each([
    ['401', http(401), 'expired', null],
    ['403', http(403), 'unconfirmed', 'forbidden'],
    ['403 SSO', http(403, {}, ['X-GitHub-SSO: required; url=https://x']), 'unconfirmed', 'sso'],
    ['403 primary limit', http(403, {}, ['X-Ratelimit-Remaining: 0']), 'unverified', 'rate_limit'],
    ['403 secondary limit', http(403, {}, ['Retry-After: 60']), 'unverified', 'rate_limit'],
    ['404 private or missing', http(404), 'unconfirmed', 'not_found'],
    ['429', http(429), 'unverified', 'rate_limit'],
    ['timeout', timeout, 'connection', null],
    ['no connection', offline, 'connection', null],
    ['no permissions in body', http(200, {}), 'unverified', null],
    ['not JSON', ok('HTTP/2.0 200 OK\r\n\r\n<html>'), 'unverified', null],
    ['archived', repo(true, { archived: true }), 'read', 'archived'],
  ])('%s', async (_, answer, state, reason) => {
    expect(await one(answer)).toEqual({ login: 'work', active: true, state, reason })
  })
})

describe('sessions', () => {
  test('case 4: an invalid session with exit 0 is expired and not queried again', async () => {
    const accounts = hosts({ login: 'work', state: 'error', error: 'HTTP 401: Bad credentials' })
    expect(await states({ accounts, repo: { work: repo(true) } })).toEqual({ work: 'expired' })
    expect(calls.some((c) => c.args.join(' ').includes('repos/'))).toBe(false)
  })
  test('case 18: gh reports "error" when offline too; that is not an expired session', async () => {
    const accounts = hosts({
      login: 'work',
      state: 'error',
      error: 'Get "https": dial tcp: refused',
    })
    expect(await states({ accounts })).toEqual({ work: 'connection' })
  })
  test('case 18: a timeout is a connection problem', async () => {
    expect(await states({ accounts: hosts({ login: 'work', state: 'timeout' }) })).toEqual({
      work: 'connection',
    })
  })
  test('no accounts, gh missing and unreadable output are different', async () => {
    expect(await checkAccess(gh({}), target)).toMatchObject({ status: 'no_session', accounts: [] })
    expect(await checkAccess(() => Promise.resolve(missing), target)).toMatchObject({
      status: 'missing',
    })
    expect(await checkAccess(gh({ accounts: ok('nope') }), target)).toMatchObject({
      status: 'failed',
    })
  })
  test('without a GitHub destination only sessions are checked', async () => {
    const { accounts } = await checkAccess(gh({ accounts: three }), { path: null, branch: 'main' })
    expect(accounts.map((a) => a.state)).toEqual(['session', 'session', 'session'])
    expect(calls.some((c) => c.args[0] === 'api' || c.args.includes('--user'))).toBe(false)
  })
  test('a terminal credential is used as it is, even without a known login', async () => {
    const accounts = hosts(
      { login: '', state: 'error', error: '401', active: true, tokenSource: 'GH_TOKEN' },
      { login: 'home' },
    )
    expect(
      (await checkAccess(gh({ accounts, repo: { home: repo(true) } }), target)).accounts,
    ).toEqual([
      { login: null, active: true, state: 'expired', reason: null },
      { login: 'home', active: false, state: 'write', reason: null },
    ])
    const valid = hosts({ login: 'work', active: true, tokenSource: 'GH_TOKEN' })
    expect(await states({ accounts: valid, repo: { ambient: repo(true) } })).toEqual({
      work: 'write',
    })
  })
})

describe('gh versions', () => {
  test('without --user only the active account is queried', async () => {
    const world = { accounts: three, tokenHelp: '--hostname', repo: { ambient: repo(true) } }
    const result = await checkAccess(gh(world), target)
    expect(result.partial).toBe(true)
    expect(result.accounts.map((a) => a.state)).toEqual(['write', 'unverified', 'unverified'])
  })
  test('without JSON it falls back to the active account', async () => {
    const world = {
      statusHelp: '--hostname',
      user: http(200, { login: 'work' }),
      repo: { ambient: repo(false) },
    }
    expect(await checkAccess(gh(world), target)).toMatchObject({
      status: 'done',
      partial: true,
      accounts: [{ login: 'work', active: true, state: 'read' }],
    })
  })
  test('asks gh not to renew tokens when it knows how', async () => {
    await checkAccess(gh({ accounts: three, tokenHelp: '--user --no-refresh' }), target)
    const token = calls.find((c) => c.args[1] === 'token' && !c.args.includes('--help'))
    expect(token?.args).toContain('--no-refresh')
  })
})

describe('branch rules are separate from repository permission', () => {
  const world = { accounts: three, repo: { home: repo(true) } }
  const branch = async (extra: World) =>
    (await checkAccess(gh({ ...world, ...extra }), target)).branch
  test.each([
    ['open', {}, 'open'],
    ['protected', { branch: http(200, { protected: true }) }, 'restricted'],
    ['ruleset', { rules: http(200, [{ type: 'pull_request' }]) }, 'restricted'],
    ['only blocks deletion', { rules: http(200, [{ type: 'deletion' }]) }, 'open'],
    ['new branch', { branch: http(404) }, 'open'],
    ['rules unavailable', { rules: http(403) }, 'unknown'],
    ['branch timeout', { branch: timeout }, 'unknown'],
  ])('%s', async (_, extra, expected) => {
    expect(await branch(extra)).toBe(expected)
  })
  test('is not asked when nobody can write or there is no branch', async () => {
    expect((await checkAccess(gh({ accounts: three }), target)).branch).toBeNull()
    expect((await checkAccess(gh(world), { path: 'demo/shop', branch: null })).branch).toBeNull()
  })
  test('encodes the branch name', async () => {
    await checkAccess(gh(world), { path: 'demo/shop', branch: 'feat/{owner}?x' })
    expect(
      calls.some((c) => c.args.includes('repos/demo/shop/branches/feat%2F%7Bowner%7D%3Fx')),
    ).toBe(true)
  })
})

describe('safety', () => {
  test('tokens travel only in the environment of their own query and never come back', async () => {
    const world = { accounts: three, repo: { home: repo(true) } }
    const result = await checkAccess(gh(world), target)
    expect(JSON.stringify(result)).not.toContain('fake-token')
    expect(JSON.stringify(calls.map((c) => c.args))).not.toContain('fake-token')
    for (const { args, env } of calls)
      if (env['GH_TOKEN'])
        expect(args.slice(0, 5).join(' ')).toBe('api --include --method GET --hostname')
  })
  test('only reads, always from github.com, and never switches accounts', async () => {
    await checkAccess(gh({ accounts: three, repo: { home: repo(true) } }), target)
    for (const { args } of calls) {
      expect(['auth status', 'auth token', 'api --include']).toContain(args.slice(0, 2).join(' '))
      if (!args.includes('--help')) expect(args[args.indexOf('--hostname') + 1]).toBe('github.com')
      expect(args).not.toContain('--show-token')
    }
  })
  test.each(['../../user', 'a/b/c', 'a/..', 'demo/shop?x=1', 'demo'])(
    'does not query an unsafe path: %s',
    async (path) => {
      const { accounts } = await checkAccess(gh({ accounts: three }), { path, branch: 'main' })
      expect(accounts[0]?.state).toBe('session')
      expect(calls.some((c) => c.args[0] === 'api')).toBe(false)
    },
  )
})

describe('listAccounts', () => {
  const answer =
    (status: Result, config: Result): Run =>
    (_tool, args) =>
      Promise.resolve(args[0] === 'auth' ? status : config)
  const failed: Result = {
    ok: false,
    reason: 'failed',
    code: 1,
    stdout: '',
    stderr: 'unknown flag',
  }
  test('names every account, also those that could not be verified', async () => {
    const account = (login: string, state: string) => ({ login, state, active: false })
    const hosts = {
      'github.com': [
        { ...account('alex-home', 'success'), active: true },
        account('alex-old', 'error'),
        account('', 'error'),
      ],
    }
    const run = answer({ ok: true, stdout: JSON.stringify({ hosts }) }, failed)
    expect(await listAccounts(run)).toEqual({
      logins: ['alex-home', 'alex-old'],
      active: 'alex-home',
      complete: true,
    })
  })
  test('older versions only know the active one', async () => {
    const run = answer(failed, { ok: true, stdout: 'alex-work\n' })
    expect(await listAccounts(run)).toEqual({
      logins: ['alex-work'],
      active: 'alex-work',
      complete: false,
    })
    expect(await listAccounts(answer(failed, failed))).toEqual({
      logins: [],
      active: null,
      complete: false,
    })
  })
})

describe('readEmails', () => {
  const seen: { args: string[]; env: Env }[] = []
  const world =
    (answer: Result, token: Result = ok('fake-token\n')): Run =>
    (_tool, args, options = {}) => {
      seen.push({ args, env: options.env ?? {} })
      return Promise.resolve(args[0] === 'auth' ? token : answer)
    }
  const email = (address: string, verified = true, primary = false) => ({
    email: address,
    verified,
    primary,
    visibility: null,
  })
  test('gives verified addresses only, and never makes one up', async () => {
    seen.length = 0
    const list = [
      email('alex@home.example', true, true),
      email('old@home.example', false),
      email('1+alex-home@users.noreply.github.com'),
    ]
    expect(await readEmails(world(http(200, list)), 'alex-home')).toEqual({
      status: 'done',
      emails: [
        { email: 'alex@home.example', kind: 'primary' },
        { email: '1+alex-home@users.noreply.github.com', kind: 'private' },
      ],
    })
    expect(JSON.stringify(seen.map((c) => c.args))).not.toContain('fake-token')
    expect(seen.at(-1)).toMatchObject({ env: { GH_TOKEN: 'fake-token' } })
    expect(seen.at(-1)?.args).toContain('github.com')
  })
  test.each([
    ['forbidden', http(404)],
    ['forbidden', http(403)],
    ['failed', http(401)],
    ['failed', offline],
    ['failed', http(200, { not: 'a list' })],
  ])('%s without addresses, and nothing else is requested', async (status, answer) => {
    seen.length = 0
    expect(await readEmails(world(answer), 'alex-home')).toEqual({ status, emails: [] })
    expect(seen).toHaveLength(2)
  })
  test('without a session it does not ask GitHub', async () => {
    seen.length = 0
    expect(await readEmails(world(http(200, []), fail(1)), 'alex-home')).toMatchObject({
      status: 'failed',
    })
    expect(seen.every((c) => c.args[0] === 'auth')).toBe(true)
  })
})

describe('ghHas', () => {
  const answer = (...results: Result[]): Run => {
    const queue = [...results]
    return () => Promise.resolve(queue.shift() ?? missing)
  }
  const noRefresh = fail(1, '', 'unknown flag: --no-refresh')
  test('understands versions without --no-refresh or --user', async () => {
    expect(await ghHas(answer(ok('t\n')), 'alex-home')).toBe('yes')
    expect(await ghHas(answer(noRefresh, ok('t\n')), 'alex-home')).toBe('yes')
    expect(await ghHas(answer(noRefresh, fail(1, '', 'no oauth token')), 'alex-home')).toBe('no')
    expect(await ghHas(answer(fail(1, '', 'unknown flag: --user')), 'alex-home')).toBe('old')
    expect(await ghHas(answer(missing), 'alex-home')).toBe('missing')
  })
})

describe('the credential Git would use', () => {
  const run =
    (user: Result): Run =>
    (_tool, args, options = {}) =>
      args.includes('user') && options.env?.['GH_TOKEN'] === 'git-secret'
        ? Promise.resolve(user)
        : gh({ accounts: hosts({ login: 'alex-home', active: true }), repo: {} })(
            _tool,
            args,
            options,
          )
  const target = (credential: () => Promise<string | null>) => ({
    path: 'demo/shop',
    branch: null,
    credential,
  })
  const secret = () => Promise.resolve('git-secret')
  test('GitHub says whose it is, and the secret is not in the result', async () => {
    const check = await checkAccess(run(http(200, { login: 'alex-work' })), target(secret))
    expect(check.git).toEqual({ login: 'alex-work' })
    expect(JSON.stringify(check)).not.toContain('secret')
  })
  test('an absent or rejected credential has no owner', async () => {
    expect((await checkAccess(run(http(401)), target(secret))).git).toEqual({ login: null })
    const none = () => Promise.resolve(null)
    expect((await checkAccess(run(http(200)), target(none))).git).toEqual({ login: null })
  })
  test('is not asked for without a repository, or when it is not safe', async () => {
    const check = await checkAccess(run(http(200)), { path: 'demo/shop', branch: null })
    expect(check.git).toBeUndefined()
    const noPath = await checkAccess(run(http(200)), { ...target(secret), path: null })
    expect(noPath.git).toBeUndefined()
  })
})
