/** Pure rules: no I/O, no process.env, no React. */

export type Source =
  'local' | 'worktree' | 'global' | 'system' | 'environment' | 'automatic' | 'unknown'
export type Transport = 'https' | 'http' | 'ssh' | 'local' | 'other'
export type Helper =
  | 'gcm'
  | 'gh'
  /** A custom helper that asks gh for one fixed account. */
  | 'gh_account'
  | 'store'
  | 'cache'
  | 'wincred'
  | 'osxkeychain'
  | 'libsecret'
  | 'other'
  | 'multiple'
  | 'none'
  | 'unknown'

/** Ordered by importance: the first match is the single suggestion shown on Home. */
export const FINDINGS = [
  'AUTHOR_INCOMPLETE',
  'EMBEDDED_CREDENTIALS',
  'AUTHOR_FROM_ENV',
  'GH_ENV_TOKEN',
  'PREFERENCES_DIFFER',
  'PUSH_MULTIPLE',
  'PUSH_AMBIGUOUS',
  'PUSH_UNSUPPORTED',
  'PUSH_UNAVAILABLE',
  'FETCH_PUSH_DIFFER',
  'AUTHOR_AUTOMATIC',
  'GH_MISSING',
  'GH_NO_SESSION',
  'GH_UNAVAILABLE',
  'PUSH_UNIDENTIFIED',
  'PUSH_SSH',
  'PUSH_NONE',
  'BARE_REPOSITORY',
  'COMMITTER_DIFFERS',
] as const
export type Finding = (typeof FINDINGS)[number]

export interface Ident {
  name: string | null
  email: string | null
}

/** Public JSON contract (`gitflip status --json`). Additive changes only within version 1. */
export interface Status {
  version: 1
  repository: string
  branch: string | null
  head: 'branch' | 'unborn' | 'detached'
  bare: boolean
  author: Ident & {
    status: 'ok' | 'incomplete'
    /** Where the email comes from. */
    source: Source
    nameSource: Source
    /** The email comes from a file pulled in with include/includeIf. */
    included: boolean
  }
  /** Only present when it differs from the author. */
  committer: Ident | null
  push: {
    status: 'ok' | 'none' | 'ambiguous' | 'multiple' | 'unsupported' | 'unavailable'
    remote: string | null
    host: string | null
    path: string | null
    transport: Transport | null
    preferredUser: string | null
    /**
     * Account Git is expected to use, deduced from settings. Never proof of access.
     * `verified` appears only on screen, after an explicit check: `status` uses no network.
     */
    account: { login: string; basis: 'helper' | 'preference' | 'gh' | 'verified' } | null
    credentialHelper: Helper | null
    /** Account written in a custom helper. Read from its text: helpers are never run. */
    helperUser: string | null
    helperSource: Source | null
    /** The helper is configured for this address only. */
    helperPerUrl: boolean
    fetchDiffers: boolean
    embeddedCredentials: boolean
    verification: 'unknown'
  }
  gh: {
    status: 'configured' | 'no_session' | 'env_token' | 'missing' | 'unavailable'
    /** Account gh would act as, or null when it cannot be known locally. */
    user: string | null
    savedUser: string | null
    source: 'config' | 'environment' | 'api' | null
    verification: 'unknown' | 'verified'
  }
  findings: Finding[]
}

export type AccessState =
  /** GitHub reports write permission on the repository. A branch may still reject a push. */
  | 'write'
  | 'read'
  /** 403 or 404: could be missing permission, a private repository or a wrong address. */
  | 'unconfirmed'
  | 'expired'
  | 'unverified'
  | 'connection'
  /** Valid session; there was no github.com repository to ask about. */
  | 'session'

export interface AccountAccess {
  /** null for a terminal credential whose owner is unknown. */
  login: string | null
  active: boolean
  state: AccessState
  reason: 'not_found' | 'forbidden' | 'sso' | 'rate_limit' | 'archived' | null
}

export interface GithubCheck {
  status: 'done' | 'no_session' | 'failed' | 'missing'
  accounts: AccountAccess[]
  /** This gh version only allows checking the active account. */
  partial: boolean
  /** Rules on the current branch, asked only when some account can write. */
  branch: 'restricted' | 'open' | 'unknown' | null
  /** Owner of the credential Git chose, or null if it gave none. Missing when not asked. */
  git?: { login: string | null } | undefined
}

export interface ConfigEntry {
  scope: string
  key: string
  value: string
}

export interface Remote {
  transport: Transport
  host: string | null
  path: string | null
  user: string | null
  hasCredentials: boolean
}

/** Replaces terminal controls and bidi overrides in text that comes from outside. */
export const clean = (text: string): string =>
  // eslint-disable-next-line no-control-regex
  text.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, '\ufffd')

const CLEAN_OR_NULL = (text: string) => clean(text.trim()) || null

/** Parses `Name <email> timestamp zone` from the end; the timestamp is discarded. */
export function parseIdent(raw: string): Ident | null {
  const match = /^(.*)<([^<>]*)> \d+ [+-]\d{4}$/s.exec(raw.trim())
  if (!match) return null
  return { name: CLEAN_OR_NULL(match[1] ?? ''), email: CLEAN_OR_NULL(match[2] ?? '') }
}

/** Parses `git config -z --show-scope --get-regexp`: scope NUL key LF value NUL. */
export function parseConfig(raw: string): ConfigEntry[] {
  const parts = raw.split('\0')
  const entries: ConfigEntry[] = []
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const scope = parts[i] ?? ''
    const pair = parts[i + 1] ?? ''
    const lf = pair.indexOf('\n')
    // A key without "=" is Git shorthand for true.
    entries.push(
      lf < 0
        ? { scope, key: pair, value: 'true' }
        : { scope, key: pair.slice(0, lf), value: pair.slice(lf + 1) },
    )
  }
  return entries
}

const TOKEN_PREFIX = /^(gh[a-z]_|github_pat_|glpat-)/i
const LOGIN = /^[a-z0-9][a-z0-9_-]{0,38}$/i

/** A GitHub login that is safe to display. Tokens can appear where a username is expected. */
export const safeLogin = (text: string): string | null =>
  LOGIN.test(text) && !TOKEN_PREFIX.test(text) ? text : null

/** Configured usernames may be emails, so only token shapes are rejected. */
export const safeUsername = (text: string): string | null =>
  TOKEN_PREFIX.test(text) || text.length > 64 || /^[0-9a-f]{40}$/i.test(text) ? null : clean(text)

const isLocalPath = (url: string) =>
  /^(file:|[a-z]:[\\/]|[./\\~])/i.test(url) || !/[:]/.test(url.split('/')[0] ?? '')

export function parseRemote(url: string): Remote {
  const none = { host: null, path: null, user: null, hasCredentials: false }
  if (isLocalPath(url)) return { ...none, transport: 'local' }
  if (/^[a-z0-9+.-]+::/i.test(url)) return { ...none, transport: 'other' }
  const tidy = (path: string) => clean(path.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, ''))

  if (!url.includes('://')) {
    const scp = /^(?:[^@/]+@)?(\[[^\]]+\]|[^:/]+):(.*)$/s.exec(url)
    if (!scp) return { ...none, transport: 'other' }
    return {
      ...none,
      transport: 'ssh',
      host: clean((scp[1] ?? '').toLowerCase()),
      path: tidy(scp[2] ?? ''),
    }
  }

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return { ...none, transport: 'other' }
  }
  const scheme = parsed.protocol.slice(0, -1).replace(/^(git\+ssh|ssh\+git)$/, 'ssh')
  if (scheme !== 'https' && scheme !== 'http' && scheme !== 'ssh')
    return { ...none, transport: 'other' }
  // Web hosts keep a custom port because credential rules depend on it.
  const host = clean((scheme === 'ssh' ? parsed.hostname : parsed.host).toLowerCase())
  const target = { host, path: tidy(parsed.pathname) }
  if (scheme === 'ssh') return { ...none, ...target, transport: scheme }

  const { username, password } = parsed
  const github = host === 'github.com'
  const hasCredentials =
    password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    TOKEN_PREFIX.test(username) ||
    (github && username !== '' && !safeLogin(username))
  // Only github.com logins have a shape we can tell apart from a token.
  const user = github && password === '' ? safeLogin(username) : null
  return { ...target, transport: scheme, user, hasCredentials }
}

const last = (entries: ConfigEntry[], key: string) => entries.findLast((e) => e.key === key)

/** Mirrors Git: pushRemote, remote.pushDefault, branch remote, only remote, origin. */
export function pushRemote(
  entries: ConfigEntry[],
  branch: string | null,
  remotes: string[],
): { status: 'ok' | 'none' | 'ambiguous' | 'unsupported'; name: string | null } {
  const setting =
    (branch !== null && last(entries, `branch.${branch}.pushremote`)) ||
    last(entries, 'remote.pushdefault') ||
    (branch !== null && last(entries, `branch.${branch}.remote`))
  if (setting)
    return remotes.includes(setting.value)
      ? { status: 'ok', name: setting.value }
      : { status: 'unsupported', name: null }
  if (remotes.length === 0) return { status: 'none', name: null }
  const name = remotes.length === 1 ? remotes[0] : remotes.find((r) => r === 'origin')
  return name === undefined ? { status: 'ambiguous', name: null } : { status: 'ok', name }
}

const SCOPES: Record<string, Source> = {
  local: 'local',
  worktree: 'worktree',
  global: 'global',
  system: 'system',
  command: 'environment',
}

/** `direct` holds the same entries read with --no-includes. */
export function configSource(
  role: 'author' | 'committer',
  field: 'name' | 'email',
  entries: ConfigEntry[],
  direct: ConfigEntry[],
  fromEnv: boolean,
): { source: Source; included: boolean } {
  if (fromEnv) return { source: 'environment', included: false }
  const found = last(entries, `${role}.${field}`) ?? last(entries, `user.${field}`)
  if (!found) return { source: 'automatic', included: false }
  const included = !direct.some(
    (e) => e.scope === found.scope && e.key === found.key && e.value === found.value,
  )
  return { source: SCOPES[found.scope] ?? 'unknown', included }
}

// Fillers used next to a token: they do not name an account.
const PLACEHOLDER = /^(x-access-token|x-oauth-basic|oauth2|token|git|user(name)?)$/i

const onlyAccount = (matches: Iterable<RegExpMatchArray>): string | null => {
  const [name, ...others] = new Set([...matches].map((m) => m[1] ?? ''))
  return name !== undefined && !others.length && !PLACEHOLDER.test(name) ? safeLogin(name) : null
}

/**
 * Reads the account a custom helper names literally. The command is only text here.
 * An account passed to `gh auth token` wins: GitHub identifies people by the token.
 */
function declaredAccount(command: string): { helper: Helper; user: string | null } {
  const fromGh = onlyAccount(
    command.matchAll(
      /\bgh(?:\.exe)?["']?\s+auth\s+token\b[^;&|)]*?\s(?:--user|-u)[\s=]+["']?([^\s"';&|()]+)/g,
    ),
  )
  if (fromGh) return { helper: 'gh_account', user: fromGh }
  return { helper: 'other', user: onlyAccount(command.matchAll(/\busername=([^\s"';&|()\\]*)/g)) }
}

function helperKind(value: string): Helper {
  const command = value.trim()
  if (/^\S*git-credential-manager(-core)?(\.exe)?$|^manager(-core)?$/i.test(command)) return 'gcm'
  if (/git-credential-manager(-core)?(\.exe)?["']?$/i.test(command)) return 'gcm'
  if (/\bgh(\.exe)?["']? auth git-credential$/i.test(command)) return 'gh'
  const name = command.split(/\s/)[0]
  if (name === 'store' || name === 'cache' || name === 'wincred') return name
  if (name === 'osxkeychain' || name === 'libsecret') return name
  return 'other'
}

export interface Credentials {
  helper: Helper
  user: string | null
  source: Source | null
  perUrl: boolean
}

/** Whether `credential.<pattern>.*` applies to an address. null: not interpreted. */
export function appliesTo(pattern: string | undefined, remote: Remote): boolean | null {
  if (pattern === undefined) return true
  if (pattern.includes('*')) return null
  const scope = parseRemote(pattern)
  if (scope.transport !== remote.transport || scope.host !== remote.host) return false
  return !scope.path || remote.path === scope.path || !!remote.path?.startsWith(scope.path + '/')
}

type Link = Credentials & { scope: string; value: string }

/** Managers Git would ask, in order. null when a rule is not interpreted. Never run or shown. */
export function credentialChain(entries: ConfigEntry[], remote: Remote): Link[] | null {
  let chain: Link[] = []
  for (const { scope: origin, key, value } of entries) {
    const rule = /^credential\.(?:(.+)\.)?helper$/s.exec(key)
    if (!rule) continue
    const pattern = rule[1]
    const applies = appliesTo(pattern, remote)
    if (applies === null) return null
    if (!applies) continue
    if (value === '') chain = []
    else {
      const kind = helperKind(value)
      chain.push({
        ...(kind === 'other' ? declaredAccount(value) : { helper: kind, user: null }),
        source: SCOPES[origin] ?? 'unknown',
        perUrl: pattern !== undefined,
        scope: origin,
        value,
      })
    }
  }
  return chain
}

export function readCredentials(entries: ConfigEntry[], remote: Remote): Credentials {
  const nothing = { user: null, source: null, perUrl: false }
  const chain = credentialChain(entries, remote)
  if (!chain) return { ...nothing, helper: 'unknown' }
  const final = chain.at(-1)
  if (!final) return { ...nothing, helper: 'none' }
  // The same helper listed twice behaves as one. Otherwise any of them could answer.
  if (!chain.every((c) => c.helper === final.helper && c.user === final.user))
    return { ...nothing, helper: 'multiple' }
  // Not the whole link: the text of a manager may hold a secret.
  const { helper, user, source, perUrl } = final
  return { helper, user, source, perUrl }
}

/** Repository on github.com whose access can be asked about. */
export const githubPath = ({ status, host, path }: Status['push']) =>
  status === 'ok' && (host === 'github.com' || host === 'ssh.github.com') ? path : null

type Facts = Omit<Status, 'findings'>

/** A helper's own answer replaces the preferred user; gh as helper uses its active account. */
export function pushAccount({ push, gh }: Facts): Status['push']['account'] {
  if (push.status !== 'ok' || (push.transport !== 'https' && push.transport !== 'http')) return null
  if (push.helperUser) return { login: push.helperUser, basis: 'helper' }
  if (push.preferredUser) return { login: push.preferredUser, basis: 'preference' }
  if (push.credentialHelper === 'gh' && push.host === 'github.com' && gh.user)
    return { login: gh.user, basis: 'gh' }
  return null
}

/** Adds everything that is derived from the facts. */
export function complete(facts: Facts): Status {
  const status = { ...facts, push: { ...facts.push, account: pushAccount(facts) } }
  return { ...status, findings: findingsOf(status) }
}

export function findingsOf(s: Facts): Finding[] {
  const { author, push, gh } = s
  const active: Record<Finding, boolean> = {
    AUTHOR_INCOMPLETE: author.status === 'incomplete',
    EMBEDDED_CREDENTIALS: push.embeddedCredentials,
    AUTHOR_FROM_ENV: author.source === 'environment' || author.nameSource === 'environment',
    GH_ENV_TOKEN: gh.status === 'env_token',
    PREFERENCES_DIFFER:
      gh.user !== null &&
      push.host === 'github.com' &&
      push.account !== null &&
      gh.user.toLowerCase() !== push.account.login.toLowerCase(),
    PUSH_MULTIPLE: push.status === 'multiple',
    PUSH_AMBIGUOUS: push.status === 'ambiguous',
    PUSH_UNSUPPORTED:
      push.status === 'unsupported' || (push.status === 'ok' && push.transport === 'other'),
    PUSH_UNAVAILABLE: push.status === 'unavailable',
    FETCH_PUSH_DIFFER: push.fetchDiffers,
    AUTHOR_AUTOMATIC: author.status === 'ok' && author.source === 'automatic',
    GH_MISSING: gh.status === 'missing',
    GH_NO_SESSION: gh.status === 'no_session',
    GH_UNAVAILABLE: gh.status === 'unavailable',
    PUSH_UNIDENTIFIED:
      push.status === 'ok' &&
      (push.transport === 'https' || push.transport === 'http') &&
      push.account === null,
    PUSH_SSH: push.transport === 'ssh',
    PUSH_NONE: push.status === 'none',
    BARE_REPOSITORY: s.bare,
    COMMITTER_DIFFERS: s.committer !== null,
  }
  return FINDINGS.filter((code) => active[code])
}

/** Folds an explicit GitHub check into the local status. */
export function withGithub(before: Status, check: GithubCheck): Status {
  const login = check.git?.login
  const status: Status = login
    ? { ...before, push: { ...before.push, account: { login, basis: 'verified' } } }
    : before
  const active = check.accounts.find((a) => a.active)
  if (!active?.login || ['expired', 'unverified', 'connection'].includes(active.state))
    return status
  const verified: Status = {
    ...status,
    gh: { ...status.gh, user: active.login, source: 'api', verification: 'verified' },
  }
  // A checked account is a fact: it is not deduced again from the settings.
  if (!login) return complete(verified)
  return { ...verified, findings: findingsOf(verified) }
}
