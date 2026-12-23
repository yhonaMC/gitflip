import {
  ACCOUNT_BLOCKS,
  ACCOUNT_KEYS,
  type AccountMethod,
  type AccountPlanned,
  type AccountScope,
} from './auth.js'
import type { Ident } from './identity.js'
import { sameIdent } from './profile.js'

/** What may be written, when it must not be, and how to go back. No I/O. */

export const AUTHOR_KEYS = ['user.name', 'user.email'] as const
export type AuthorKey = (typeof AUTHOR_KEYS)[number]
/** The only settings GitFlip writes, always with `git config --local`. */
export const KEYS = [...AUTHOR_KEYS, ACCOUNT_KEYS.helper, ACCOUNT_KEYS.username] as const
export type SettingKey = (typeof KEYS)[number]

/** Which part of the identity changes. */
export type Parts = 'both' | 'author' | 'account'

export interface Change {
  key: SettingKey
  /** All its values in order. Empty: the key did not exist here, unlike an empty value. */
  before: string[]
  after: string[]
}

export interface AccountChange {
  /** Account expected before and after, or null when it is unknown. */
  from: string | null
  to: string | null
  method: AccountMethod
}

export interface Operation {
  kind: 'apply' | 'undo'
  profileId: string | null
  date: string
  changes: Change[]
  account: AccountChange | null
}

/** Private record of one clone. `pending` exists only while writing, or after an interruption. */
export interface CloneState {
  last: Operation | null
  pending: Operation | null
}

/** Everything that decides whether and what to write, except for the account. */
export interface Scope {
  /** Hash of the canonical path of the shared Git folder. */
  cloneId: string
  bare: boolean
  worktrees: number
  worktreeConfig: boolean
  /** Name or email forced by this terminal. */
  fromEnvironment: boolean
  /** author.name or author.email exist and win over user.*. */
  authorKeys: boolean
  /** Values written in the clone itself, and the same reading its included files. */
  own: Record<SettingKey, string[]>
  included: Record<SettingKey, string[]>
  /** What applies when the clone says nothing. */
  inherited: Ident
  author: Ident
}

export const BLOCKS = [
  'PENDING',
  'BARE',
  'WORKTREES',
  'WORKTREE_CONFIG',
  'ENVIRONMENT',
  'AUTHOR_KEYS',
  'INCLUDED',
  'DUPLICATED',
  ...ACCOUNT_BLOCKS,
] as const
export type Block = (typeof BLOCKS)[number]

export interface Plan {
  kind: Operation['kind']
  parts: Parts
  cloneId: string
  profileId: string | null
  changes: Change[]
  from: Ident
  to: Ident
  /** Account that was asked for, even when it was already in place. */
  login: string | null
  /** null when the push account stays as it is. */
  account:
    | (AccountChange & {
        /** The project already had its own manager, which is replaced. */
        replaces: boolean
        otherRemotes: string[]
      })
    | null
}

export type Planned =
  | { status: 'ready'; plan: Plan }
  /** Nothing to write. */
  | { status: 'same' }
  /** Nothing to undo. */
  | { status: 'none' }
  /** The clone no longer has what GitFlip wrote. */
  | { status: 'conflict' }
  | { status: 'blocked'; block: Block }

const equal = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i])

/** Whether every key has the values the operation was going to leave. */
export const isDone = (changes: Change[], own: Scope['own']) =>
  changes.every(({ key, after }) => equal(own[key], after))

/** Reasons that affect any setting of the clone. */
export function cloneBlock(s: Scope): Block | null {
  if (s.bare) return 'BARE'
  if (s.worktrees > 1) return 'WORKTREES'
  return s.worktreeConfig ? 'WORKTREE_CONFIG' : null
}
function authorBlock(s: Scope): Block | null {
  if (s.fromEnvironment) return 'ENVIRONMENT'
  if (s.authorKeys) return 'AUTHOR_KEYS'
  if (AUTHOR_KEYS.some((k) => s.included[k].length !== s.own[k].length)) return 'INCLUDED'
  return AUTHOR_KEYS.some((k) => s.own[k].length > 1) ? 'DUPLICATED' : null
}

const FIELD = { 'user.name': 'name', 'user.email': 'email' } as const
const isAuthor = (key: SettingKey): key is AuthorKey => key in FIELD

export interface Target {
  profileId: string | null
  parts: Parts
  author: Ident & { name: string; email: string }
  login: string | null
}

/** `account` is what planAccount answered for this login, when the account is wanted. */
export function planApply(
  scope: Scope,
  { profileId, parts, author: wanted, login }: Target,
  account: { scope: AccountScope; planned: AccountPlanned } | null,
): Planned {
  const withAuthor = parts !== 'account'
  const planned = parts === 'author' ? null : account?.planned
  const block = cloneBlock(scope) ?? (withAuthor ? authorBlock(scope) : null)
  if (block) return { status: 'blocked', block }
  if (parts !== 'author' && !planned) return { status: 'blocked', block: 'NO_ACCOUNT' }
  if (planned?.status === 'blocked') return planned

  const { cloneId, author: from } = scope
  const to = withAuthor ? wanted : from
  const changes: Change[] =
    !withAuthor || sameIdent(from, wanted)
      ? []
      : AUTHOR_KEYS.filter(
          (key) => !sameIdent({ ...wanted, [FIELD[key]]: from[FIELD[key]] }, wanted),
        ).map((key) => ({ key, before: scope.own[key], after: [wanted[FIELD[key]]] }))
  const ready = planned?.status === 'ready' ? planned : null
  if (ready) changes.push(...ready.changes)
  if (!changes.length) return { status: 'same' }
  return {
    status: 'ready',
    plan: {
      kind: 'apply',
      parts,
      cloneId,
      profileId,
      changes,
      from,
      to,
      login: parts === 'author' ? null : login,
      account:
        ready && account
          ? {
              from: account.scope.push.account?.login ?? null,
              to: login,
              method: ready.method,
              replaces: account.scope.own[ACCOUNT_KEYS.helper].length > 0,
              otherRemotes: account.scope.otherRemotes,
            }
          : null,
    },
  }
}

export function planUndo(scope: Scope, last: Operation | null): Planned {
  if (!last) return { status: 'none' }
  const authorKeys = last.changes.map((c) => c.key).filter(isAuthor)
  const block = cloneBlock(scope) ?? (authorKeys.length ? authorBlock(scope) : null)
  if (block) return { status: 'blocked', block }
  if (!isDone(last.changes, scope.own)) return { status: 'conflict' }
  const to = { ...scope.author }
  for (const { key, before } of last.changes)
    if (isAuthor(key)) to[FIELD[key]] = before[0] ?? scope.inherited[FIELD[key]]
  const { account } = last
  return {
    status: 'ready',
    plan: {
      kind: 'undo',
      parts: !account ? 'author' : authorKeys.length ? 'both' : 'account',
      cloneId: scope.cloneId,
      profileId: null,
      changes: last.changes.map(({ key, before, after }) => ({
        key,
        before: after,
        after: before,
      })),
      from: scope.author,
      to,
      login: null,
      account: account && {
        ...account,
        from: account.to,
        to: account.from,
        replaces: false,
        otherRemotes: [],
      },
    },
  }
}

/** A list is written value by value, so an interruption leaves its beginning. */
const isStartOf = (values: string[], list: string[]) =>
  values.length > 0 && values.length < list.length && values.every((v, i) => v === list[i])

/**
 * Steps that take a half-done operation back. `clean` is false when some value is neither
 * the old nor the new one: someone else wrote it, so it is left alone.
 */
export function restoreSteps(changes: Change[], own: Scope['own']) {
  const steps: Change[] = []
  let isClean = true
  for (const { key, before, after } of changes.toReversed()) {
    const now = own[key]
    if (equal(now, before)) continue
    if (equal(now, after) || isStartOf(now, after) || isStartOf(now, before))
      steps.push({ key, before: now, after: before })
    else isClean = false
  }
  return { steps, clean: isClean }
}
