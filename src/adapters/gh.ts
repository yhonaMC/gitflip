import { z } from 'zod'
import { safeLogin, type AccountAccess, type GithubCheck, type Status } from '../core/identity.js'
import type { Env, Result, Run } from './process.js'

const HOST = 'github.com'
const NETWORK_TIMEOUT = 8_000

const AuthStatus = z.object({
  hosts: z.record(
    z.string(),
    z.array(
      z.object({
        login: z.string(),
        state: z.string(),
        active: z.boolean(),
        error: z.string().optional(),
        // May be an absolute path: compared, never returned.
        tokenSource: z.string().optional(),
      }),
    ),
  ),
})

const Repository = z.object({
  permissions: z.object({ push: z.boolean() }),
  archived: z.boolean().optional(),
})
const Branch = z.object({ protected: z.boolean() })
const Rules = z.array(z.object({ type: z.string() }))
const User = z.object({ login: z.string() })

/** Saved account from gh configuration: no network, no keyring, no tokens. */
export async function readGh(run: Run, env: Env, signal?: AbortSignal): Promise<Status['gh']> {
  const result = await run('gh', ['config', 'get', 'user', '--host', HOST], { signal })
  const none = { user: null, savedUser: null, source: null, verification: 'unknown' } as const
  if (!result.ok && result.reason === 'missing') return { ...none, status: 'missing' }

  const savedUser = result.ok ? safeLogin(result.stdout.trim()) : null
  // Presence only. The value never leaves this expression.
  if (env['GH_TOKEN'] || env['GITHUB_TOKEN'])
    return { ...none, status: 'env_token', savedUser, source: 'environment' }
  if (savedUser)
    return { ...none, status: 'configured', user: savedUser, savedUser, source: 'config' }
  const noKey = result.ok ? result.stdout.trim() === '' : /could not find key/.test(result.stderr)
  return { ...none, status: noKey ? 'no_session' : 'unavailable' }
}

type Answer = Pick<AccountAccess, 'state' | 'reason'>

interface Session {
  login: string | null
  active: boolean
  /** null: valid so far, still to be asked about the repository. */
  problem: 'expired' | 'connection' | null
  fromEnv: boolean
}

function parseSessions(result: Result): Session[] | null {
  if (!result.ok) return null
  try {
    const { hosts } = AuthStatus.parse(JSON.parse(result.stdout))
    return (hosts[HOST] ?? []).map(({ login, state, active, error = '', tokenSource = '' }) => ({
      login: safeLogin(login),
      active,
      // gh says "error" for a rejected token and also for a failed connection.
      problem: state === 'success' ? null : /\b401\b/.test(error) ? 'expired' : 'connection',
      fromEnv: tokenSource === 'GH_TOKEN' || tokenSource === 'GITHUB_TOKEN',
    }))
  } catch {
    return null
  }
}

/** Splits the output of `gh api --include`. null when no HTTP answer arrived. */
function parseHttp({ stdout }: Result) {
  const status = /^HTTP\/[\d.]+ (\d{3})/.exec(stdout)
  if (!status) return null
  const [head = '', ...rest] = stdout.split(/\r?\n\r?\n/)
  let body: unknown = null
  try {
    body = JSON.parse(rest.join('\n\n'))
  } catch {
    // Not JSON: the status code is still useful.
  }
  return { code: Number(status[1]), head, body }
}

function classify(result: Result): Answer {
  const http = parseHttp(result)
  // Exit code 4 is gh refusing to ask because it has no usable credential.
  if (!http)
    return {
      state: !result.ok && result.code === 4 ? 'unverified' : 'connection',
      reason: null,
    }
  const { code, head, body } = http
  if (code === 200) {
    const repo = Repository.safeParse(body).data
    if (!repo) return { state: 'unverified', reason: null }
    if (repo.archived) return { state: 'read', reason: 'archived' }
    return { state: repo.permissions.push ? 'write' : 'read', reason: null }
  }
  if (code === 401) return { state: 'expired', reason: null }
  if (code === 429 || (code === 403 && /^(x-ratelimit-remaining: 0|retry-after:)/im.test(head)))
    return { state: 'unverified', reason: 'rate_limit' }
  if (code === 403)
    return { state: 'unconfirmed', reason: /^x-github-sso:/im.test(head) ? 'sso' : 'forbidden' }
  if (code === 404) return { state: 'unconfirmed', reason: 'not_found' }
  return { state: 'unverified', reason: null }
}

// Rules that do not get in the way of an ordinary push.
const HARMLESS_RULES = new Set(['deletion', 'non_fast_forward'])

function classifyBranch(branch: Result, rules: Result): GithubCheck['branch'] {
  const info = parseHttp(branch)
  const list = parseHttp(rules)
  const active = list?.code === 200 ? Rules.safeParse(list.body).data : undefined
  const isProtected = info?.code === 200 ? Branch.safeParse(info.body).data?.protected : undefined
  if (isProtected || active?.some((r) => !HARMLESS_RULES.has(r.type))) return 'restricted'
  // A branch that is not on GitHub yet answers 404; rules still apply to its name.
  return active && (isProtected === false || info?.code === 404) ? 'open' : 'unknown'
}

/**
 * Asks GitHub what each signed-in account may do on the push destination.
 *
 * Runs only when the person asks. Each token is obtained from gh, kept in memory while this
 * function runs, and passed only through the environment of the `gh api` calls made for it.
 * The active account of gh never changes, and nothing is written.
 */
export async function checkAccess(
  run: Run,
  target: {
    path: string | null
    branch: string | null
    /** Credential Git would use, asked for only when every manager is known. */
    credential?: ((signal?: AbortSignal) => Promise<string | null>) | undefined
  },
  signal?: AbortSignal,
): Promise<GithubCheck> {
  const network = { signal, timeoutMs: NETWORK_TIMEOUT }
  const path = target.path && /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/.test(target.path) ? target.path : null
  const get = (endpoint: string, env: Env) =>
    run('gh', ['api', '--include', '--method', 'GET', '--hostname', HOST, endpoint], {
      ...network,
      env,
    })
  const ended = (status: GithubCheck['status'], partial = false): GithubCheck => ({
    status,
    accounts: [],
    partial,
    branch: null,
  })

  const [statusHelp, tokenHelp] = await Promise.all([
    run('gh', ['auth', 'status', '--help'], { signal }),
    run('gh', ['auth', 'token', '--help'], { signal }),
  ])
  if (!statusHelp.ok && statusHelp.reason === 'missing') return ended('missing')
  const canList = statusHelp.stdout.includes('--json')
  const canChoose = tokenHelp.stdout.includes('--user')
  const noRefresh = tokenHelp.stdout.includes('--no-refresh') ? ['--no-refresh'] : []

  let sessions: Session[] | null
  if (canList) {
    sessions = parseSessions(
      await run('gh', ['auth', 'status', '--hostname', HOST, '--json', 'hosts'], network),
    )
    if (!sessions) return ended('failed')
    if (!sessions.length) return ended('no_session')
  } else {
    const user = await get('user', {})
    const http = parseHttp(user)
    if (!http && !user.ok && user.code === 4) return ended('no_session', true)
    const login = User.safeParse(http?.body).data?.login ?? ''
    if (http && http.code !== 200 && http.code !== 401) return ended('failed', true)
    const problem = http ? (http.code === 401 ? 'expired' : null) : 'connection'
    sessions = [{ login: safeLogin(login), active: true, problem, fromEnv: true }]
  }

  /** Environment that makes gh act as this account, or null when it cannot be chosen. */
  const actAs = async ({ login, active, fromEnv }: Session): Promise<Env | null> => {
    if (fromEnv) return {}
    if (canChoose && login) {
      const args = ['auth', 'token', '--hostname', HOST, '--user', login, ...noRefresh]
      const result = await run('gh', args, { signal })
      const token = result.ok ? result.stdout.trim() : ''
      return /^\S+$/.test(token) ? { GH_TOKEN: token } : null
    }
    return active ? {} : null
  }

  /** Whose credential Git has. GitHub is the only one that can tell. */
  const owner = async (ask: NonNullable<typeof target.credential>) => {
    const token = await ask(signal)
    const http = token && parseHttp(await get('user', { GH_TOKEN: token }))
    const login = http && http.code === 200 ? User.safeParse(http.body).data?.login : null
    return { login: login ? safeLogin(login) : null }
  }
  const gitOwner = path && target.credential ? owner(target.credential) : undefined

  const asked = await Promise.all(
    sessions.map(async (session): Promise<{ account: AccountAccess; env: Env | null }> => {
      const { login, active, problem } = session
      const done = (answer: Answer, env: Env | null = null) => ({
        account: { login, active, ...answer },
        env,
      })
      if (problem) return done({ state: problem, reason: null })
      if (!path) return done({ state: 'session', reason: null })
      const env = await actAs(session)
      if (!env) return done({ state: 'unverified', reason: null })
      return done(classify(await get(`repos/${path}`, env)), env)
    }),
  )

  const accounts = asked.map((a) => a.account)
  const writer = asked.find((a) => a.account.state === 'write')?.env

  let branch: GithubCheck['branch'] = null
  if (path && writer && target.branch !== null) {
    const name = encodeURIComponent(target.branch)
    branch = classifyBranch(
      ...(await Promise.all([
        get(`repos/${path}/branches/${name}`, writer),
        get(`repos/${path}/rules/branches/${name}`, writer),
      ])),
    )
  }
  const partial = !canList || (!canChoose && accounts.length > 1)
  return { status: 'done', accounts, partial, branch, git: await gitOwner }
}

export interface Accounts {
  logins: string[]
  active?: string | null | undefined
  complete: boolean
}

/**
 * Names of the accounts signed in to gh. Runs only when the person asks: gh checks each
 * session against GitHub to list them, and names are returned even without a connection.
 */
export async function listAccounts(run: Run, signal?: AbortSignal): Promise<Accounts> {
  const args = ['auth', 'status', '--hostname', HOST, '--json', 'hosts']
  const sessions = parseSessions(await run('gh', args, { signal, timeoutMs: NETWORK_TIMEOUT }))
  if (sessions)
    return {
      logins: sessions.flatMap((s) => s.login ?? []),
      active: sessions.find((s) => s.active)?.login,
      complete: true,
    }
  // Older versions cannot list: the active account is in the settings.
  const { savedUser } = await readGh(run, {}, signal)
  return { logins: savedUser ? [savedUser] : [], active: savedUser, complete: false }
}

/** `null` when gh has no session for this account. The value is a secret. */
async function tokenOf(run: Run, login: string, signal?: AbortSignal) {
  const args = ['auth', 'token', '--hostname', HOST, '--user', login]
  let result = await run('gh', [...args, '--no-refresh'], { signal })
  if (!result.ok && result.stderr.includes('unknown flag: --no-refresh'))
    result = await run('gh', args, { signal })
  if (result.ok) return /^\S+$/.test(result.stdout.trim()) ? result.stdout.trim() : null
  if (result.reason === 'missing') return 'missing' as const
  return result.stderr.includes('unknown flag') ? ('old' as const) : null
}

/** Whether gh can give a credential for this account. No network, and the token is discarded. */
export async function ghHas(run: Run, login: string): Promise<'yes' | 'no' | 'old' | 'missing'> {
  const token = await tokenOf(run, login)
  return token === 'missing' || token === 'old' ? token : token ? 'yes' : 'no'
}

const Emails = z.array(z.object({ email: z.string(), verified: z.boolean(), primary: z.boolean() }))
const NOREPLY = /@users\.noreply\.github\.com$/i

export interface EmailAnswer {
  /** `forbidden`: the session has no permission to read them. It is never asked for. */
  status: 'done' | 'forbidden' | 'failed'
  /** Verified addresses only, as GitHub gives them. None is made up. */
  emails: { email: string; kind: 'primary' | 'verified' | 'private' }[]
}

/** Verified addresses of one account. Runs only when the person asks. */
export async function readEmails(
  run: Run,
  login: string,
  signal?: AbortSignal,
): Promise<EmailAnswer> {
  const token = await tokenOf(run, login, signal)
  if (!token || token === 'missing' || token === 'old') return { status: 'failed', emails: [] }
  const args = ['api', '--include', '--method', 'GET', '--hostname', HOST, 'user/emails']
  const http = parseHttp(
    await run('gh', args, { signal, timeoutMs: NETWORK_TIMEOUT, env: { GH_TOKEN: token } }),
  )
  if (http?.code === 403 || http?.code === 404) return { status: 'forbidden', emails: [] }
  const list = http?.code === 200 ? Emails.safeParse(http.body).data : undefined
  if (!list) return { status: 'failed', emails: [] }
  return {
    status: 'done',
    emails: list
      .filter((e) => e.verified)
      .map(({ email, primary }) => ({
        email,
        kind: NOREPLY.test(email) ? 'private' : primary ? 'primary' : 'verified',
      })),
  }
}
