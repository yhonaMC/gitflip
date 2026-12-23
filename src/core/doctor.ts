import { accountBlock, type AccountScope } from './auth.js'
import type { Finding, GithubCheck, Status } from './identity.js'
import { cloneBlock, type Block, type CloneState, type Scope } from './plan.js'
import { profileState, type Profile } from './profile.js'

/** What is right, what is not, and where it is fixed. No I/O and no text. */

export type Level = 'ok' | 'info' | 'warning' | 'error' | 'unverified'
/** Screens where a problem can be solved. Going there changes nothing. */
export type Fix = 'use' | 'add' | 'check' | 'recover' | 'library' | 'undo'

export type CheckId =
  | 'git'
  | 'gh'
  | 'repository'
  | 'author'
  | 'push'
  | 'authentication'
  | 'ghAccount'
  | 'method'
  | 'switching'
  | 'profiles'
  | 'consistency'
  | 'recovery'

export type Code =
  | 'OK'
  | 'GIT_MISSING'
  | 'GIT_OLD'
  | 'NOT_A_REPOSITORY'
  | 'GIT_UNTRUSTED'
  | 'GIT_FAILED'
  | 'UNEXPECTED'
  | 'PUSH_DEDUCED'
  | 'AUTH_UNVERIFIED'
  | 'AUTH_OTHER'
  | 'AUTH_FAILED'
  | 'NO_PROFILES'
  | 'LIBRARY'
  | 'PROFILE_PARTIAL'
  | 'PROFILE_DIFFERS'
  | 'PREFERENCE_IGNORED'
  | 'PENDING'
  | 'HISTORY'
  | Finding
  | Exclude<Block, 'PENDING'>

export interface Check {
  id: CheckId
  level: Level
  code: Code
  fix?: Fix
}

export interface Facts {
  versions: { git: string | null; gh: string | null }
  inspection:
    | { ok: true; status: Status }
    | {
        ok: false
        error: 'NOT_A_REPOSITORY' | 'GIT_MISSING' | 'GIT_UNTRUSTED' | 'GIT_FAILED' | 'UNEXPECTED'
      }
  /** null when they could not be read. */
  scope: Scope | null
  account: AccountScope | null
  /** null: the file cannot be read. */
  profiles: Profile[] | null
  clone: CloneState | null
  check: GithubCheck | null
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && a.toLowerCase() === b?.toLowerCase()

/** Writing needs `--path-format`, from Git 2.31. */
const isOld = (version: string) => {
  const [major = 0, minor = 0] = version.split('.').map(Number)
  return major < 2 || (major === 2 && minor < 31)
}

const REMOTE_PROBLEMS = [
  'EMBEDDED_CREDENTIALS',
  'PUSH_MULTIPLE',
  'PUSH_AMBIGUOUS',
  'PUSH_UNSUPPORTED',
  'PUSH_UNAVAILABLE',
  'PUSH_SSH',
  'PUSH_NONE',
  'PUSH_UNIDENTIFIED',
] as const
const REMOTE_LEVEL: Record<(typeof REMOTE_PROBLEMS)[number], Level> = {
  EMBEDDED_CREDENTIALS: 'error',
  PUSH_MULTIPLE: 'warning',
  PUSH_AMBIGUOUS: 'warning',
  PUSH_UNSUPPORTED: 'warning',
  PUSH_UNAVAILABLE: 'warning',
  PUSH_SSH: 'info',
  PUSH_NONE: 'info',
  PUSH_UNIDENTIFIED: 'unverified',
}

export function diagnose(facts: Facts): Check[] {
  const { versions, inspection, profiles, clone } = facts
  const checks: Check[] = []
  const add = (id: CheckId, level: Level, code: Code = 'OK', fix?: Fix) => {
    checks.push({ id, level, code, ...(fix && { fix }) })
  }

  const error = inspection.ok ? null : inspection.error
  if (error === 'GIT_MISSING') add('git', 'error', error)
  else if (versions.git && isOld(versions.git)) add('git', 'warning', 'GIT_OLD')
  else add('git', 'ok')
  if (versions.gh) add('gh', 'ok')
  else add('gh', 'info', 'GH_MISSING')

  if (error && error !== 'GIT_MISSING')
    add('repository', error === 'NOT_A_REPOSITORY' ? 'info' : 'error', error)
  if (inspection.ok) project(inspection.status, facts, add)

  if (!profiles) add('profiles', 'error', 'LIBRARY', 'library')
  else if (!profiles.length) add('profiles', 'info', 'NO_PROFILES', 'add')
  else add('profiles', 'ok')

  if (inspection.ok) {
    if (!clone) add('recovery', 'error', 'HISTORY', 'recover')
    else if (clone.pending) add('recovery', 'error', 'PENDING', 'recover')
    else add('recovery', 'ok')
  }
  return checks
}

function project(
  status: Status,
  { scope, account, profiles, clone, check }: Facts,
  add: (id: CheckId, level: Level, code?: Code, fix?: Fix) => void,
) {
  const { push, gh, findings } = status
  const has = (code: Finding) => findings.includes(code)
  const choose: Fix = profiles?.length ? 'use' : 'add'
  add('repository', 'ok')

  if (has('AUTHOR_INCOMPLETE')) add('author', 'error', 'AUTHOR_INCOMPLETE', choose)
  else if (has('AUTHOR_FROM_ENV')) add('author', 'warning', 'AUTHOR_FROM_ENV')
  else if (has('AUTHOR_AUTOMATIC')) add('author', 'warning', 'AUTHOR_AUTOMATIC', choose)
  else add('author', 'ok')

  const problem = REMOTE_PROBLEMS.find(has)
  if (problem)
    add(
      'push',
      REMOTE_LEVEL[problem],
      problem,
      problem === 'PUSH_UNIDENTIFIED' ? choose : undefined,
    )
  else if (push.account) add('push', 'ok', 'PUSH_DEDUCED')

  // gh only answers for its active account, so another preferred user gets no credential.
  const ignored =
    push.account?.basis === 'preference' &&
    push.credentialHelper === 'gh' &&
    gh.user !== null &&
    !same(gh.user, push.account.login)
  if (push.status === 'ok' && push.host === 'github.com' && push.transport === 'https') {
    if (ignored) add('method', 'warning', 'PREFERENCE_IGNORED', choose)
    else add('method', 'ok')
    const git = check?.git
    if (!git) add('authentication', 'unverified', 'AUTH_UNVERIFIED', 'check')
    else if (!git.login) add('authentication', 'warning', 'AUTH_FAILED', 'check')
    else if (push.account && !same(git.login, push.account.login))
      add('authentication', 'warning', 'AUTH_OTHER', choose)
    else add('authentication', 'ok')
  }

  const ghProblem = (['GH_ENV_TOKEN', 'GH_NO_SESSION', 'GH_UNAVAILABLE'] as const).find(has)
  if (ghProblem) add('ghAccount', ghProblem === 'GH_UNAVAILABLE' ? 'warning' : 'info', ghProblem)
  else if (!has('GH_MISSING')) add('ghAccount', 'ok')

  const block = (scope && cloneBlock(scope)) ?? (account && accountBlock(account))
  if (block && block !== 'PENDING') add('switching', 'info', block)
  else if (account) add('switching', 'ok')
  else add('switching', 'unverified', 'UNEXPECTED')

  const selected = profiles?.find((p) => p.id === clone?.last?.profileId)
  const state =
    selected && profileState(selected, status.author, selected.id, push.account?.login ?? null)
  if (state === 'differs') add('consistency', 'warning', 'PROFILE_DIFFERS', 'use')
  else if (state === 'authorOnly' || state === 'accountOnly')
    add('consistency', 'info', 'PROFILE_PARTIAL', 'use')
  // Different accounts can be on purpose.
  else if (has('PREFERENCES_DIFFER')) add('consistency', 'info', 'PREFERENCES_DIFFER')
  else add('consistency', 'ok')
}
