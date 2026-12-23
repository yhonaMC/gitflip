import { safeLogin, safeUsername, type Helper, type Status } from './identity.js'

/** Which account a push uses, whether it can change, and how. No I/O. */

/** Only for github.com, and always in the settings of one clone. */
export const ACCOUNT_KEYS = {
  helper: 'credential.https://github.com.helper',
  username: 'credential.https://github.com.username',
} as const
export type AccountKey = (typeof ACCOUNT_KEYS)[keyof typeof ACCOUNT_KEYS]

/**
 * `gcm`: a preferred user, which Git Credential Manager honours.
 * `gh_account`: a helper that asks gh for one account, because `gh auth git-credential` only
 * answers for the active one.
 */
export type AccountMethod = 'gcm' | 'gh_account'

const asHelper = (login: string) =>
  `!f() { test "$1" = get && t=$(gh auth token --hostname github.com --user ${login}) && echo username=${login} && echo "password=$t"; }; f`
/** The form people write by hand. It is recognised and restored, not created. */
const handWritten = (login: string) =>
  `!f() { test "$1" = get && echo username=${login} && echo "password=$(gh auth token --user ${login})"; }; f`

/** Git runs this text in a shell, so nothing but a login may enter it. It holds no secret. */
export function fixedHelper(login: string): string {
  if (safeLogin(login) !== login) throw new Error('not a login')
  return asHelper(login)
}

/** The account of a helper that is exactly one of the known texts. Anything else is unknown. */
export function helperLogin(value: string): string | null {
  const login = safeLogin(/ --user ([\w-]+)\)/.exec(value)?.[1] ?? '')
  return login && (value === asHelper(login) || value === handWritten(login)) ? login : null
}

const SIMPLE = /^(manager(-core)?|!gh auth git-credential)$/
const PLAIN_PATH =
  /^!?(["']?)[^"'`$;&|<>()\n]*\b(git-credential-manager(-core)?|gh)(\.exe)?\1( auth git-credential)?$/

/** Known texts without secrets: the only ones that are recorded or written back. */
export const knownHelper = (value: string) =>
  value === '' || SIMPLE.test(value) || PLAIN_PATH.test(value) || helperLogin(value) !== null

/** Safe to be run by Git at our request. A path is accepted only outside the project. */
export const trustedHelper = (value: string, scope: string) =>
  SIMPLE.test(value) ||
  helperLogin(value) !== null ||
  ((scope === 'global' || scope === 'system') && PLAIN_PATH.test(value))

/** What may be stored in the history and written to Git for these keys. */
export const allowedValue = (key: string, value: string) =>
  key === ACCOUNT_KEYS.helper
    ? knownHelper(value)
    : key !== ACCOUNT_KEYS.username || safeUsername(value) === value

export interface AccountScope {
  push: Status['push']
  /** Managers Git would ask, in order. */
  chain: Helper[]
  /** Every manager in the chain is a known one, so Git may be asked for its answer. */
  trusted: boolean
  own: Record<AccountKey, string[]>
  /** Some of it comes from a file included by the project. */
  included: boolean
  /** The project has other credential rules that apply to this address. */
  otherLocal: boolean
  fromEnvironment: boolean
  /** An http header may carry a credential that wins over any account. */
  extraHeader: boolean
  useHttpPath: boolean
  urlUser: string | null
  /** Other remotes that share the credentials of github.com. */
  otherRemotes: string[]
}

export const ACCOUNT_BLOCKS = [
  'NO_ACCOUNT',
  'NO_REMOTE',
  'REMOTE_AMBIGUOUS',
  'REMOTE_MULTIPLE',
  'REMOTE_UNSUPPORTED',
  'SSH',
  'HOST',
  'EMBEDDED',
  'EXTRA_HEADER',
  'LOCAL_HELPER',
  'CUSTOM_HELPER',
  'NOT_SIGNED_IN',
  'GH_OLD',
  'GH_MISSING',
] as const
export type AccountBlock =
  (typeof ACCOUNT_BLOCKS)[number] | 'ENVIRONMENT' | 'INCLUDED' | 'DUPLICATED'

const REMOTES = {
  none: 'NO_REMOTE',
  ambiguous: 'REMOTE_AMBIGUOUS',
  multiple: 'REMOTE_MULTIPLE',
  unsupported: 'REMOTE_UNSUPPORTED',
  unavailable: 'REMOTE_UNSUPPORTED',
} as const

/** Why the push account of this project cannot be changed, whatever the account. */
export function accountBlock({ push, chain, own, ...s }: AccountScope): AccountBlock | null {
  if (push.status !== 'ok') return REMOTES[push.status]
  if (push.transport === 'ssh') return 'SSH'
  if (push.embeddedCredentials) return 'EMBEDDED'
  if (push.transport !== 'https' || push.host !== 'github.com') return 'HOST'
  if (s.fromEnvironment) return 'ENVIRONMENT'
  if (s.extraHeader) return 'EXTRA_HEADER'
  if (s.included) return 'INCLUDED'
  if (s.otherLocal) return 'LOCAL_HELPER'
  if (chain.includes('other') || chain.includes('unknown')) return 'CUSTOM_HELPER'
  if (Object.entries(own).some(([key, values]) => values.some((v) => !allowedValue(key, v))))
    return 'LOCAL_HELPER'
  if (own[ACCOUNT_KEYS.username].length > 1) return 'DUPLICATED'
  return null
}

const onlyGcm = (chain: Helper[]) => chain.length > 0 && chain.every((h) => h === 'gcm')

export interface Available {
  /** Git Credential Manager has a credential for this account. */
  gcm: boolean
  gh: 'yes' | 'no' | 'old' | 'missing'
}

export type AccountPlanned =
  | {
      status: 'ready'
      method: AccountMethod
      changes: { key: AccountKey; before: string[]; after: string[] }[]
    }
  | { status: 'same' }
  | { status: 'blocked'; block: AccountBlock }

export function planAccount(s: AccountScope, login: string, available: Available): AccountPlanned {
  const blocked = (block: AccountBlock) => ({ status: 'blocked', block }) as const
  const block = accountBlock(s)
  if (block) return blocked(block)
  const { account } = s.push
  // With gh as manager a preference proves nothing: it only answers for its active account.
  const isFixed = account?.basis === 'helper' || (account && onlyGcm(s.chain))
  if (isFixed && account.login.toLowerCase() === login.toLowerCase()) return { status: 'same' }

  const ready = (method: AccountMethod, key: AccountKey, after: string[]): AccountPlanned => ({
    status: 'ready',
    method,
    changes: [{ key, before: s.own[key], after }],
  })
  if (available.gcm && onlyGcm(s.chain) && !s.useHttpPath && !s.urlUser)
    return ready('gcm', ACCOUNT_KEYS.username, [login])
  if (available.gh === 'yes')
    // The empty value drops the managers set elsewhere, only for this clone and address.
    return ready('gh_account', ACCOUNT_KEYS.helper, ['', fixedHelper(login)])
  return blocked(
    available.gh === 'no' ? 'NOT_SIGNED_IN' : available.gh === 'old' ? 'GH_OLD' : 'GH_MISSING',
  )
}
