import { ghHas } from '../adapters/gh.js'
import {
  gcmHas,
  readAccountScope,
  readScope,
  writeSetting,
  type GitError,
} from '../adapters/git.js'
import type { Env, Run } from '../adapters/process.js'
import { StoreError, type Store, type StoreErrorCode } from '../adapters/store.js'
import { planAccount, type AccountPlanned, type AccountScope } from '../core/auth.js'
import {
  isDone,
  planApply,
  planUndo,
  restoreSteps,
  type Change,
  type CloneState,
  type Operation,
  type Parts,
  type Plan,
  type Planned,
  type Scope,
  type Target,
} from '../core/plan.js'
import { sameIdent, type Profile } from '../core/profile.js'
import { inspect } from './inspect.js'
import type { Outcome } from './profiles.js'

export type ChangeError = GitError | StoreErrorCode | 'UNEXPECTED'
type Failed = { status: 'failed'; error: ChangeError }

export type Prepared = Planned | Failed
/** What each choice would do for one profile here. */
export type Options = Record<Parts, Prepared>
export type Committed =
  | { status: 'done' }
  /** Something differs from what was reviewed. Nothing was written. */
  | { status: 'conflict' }
  /** A write failed or was cancelled, and the clone is as it was. */
  | { status: 'reverted' | 'cancelled' }
  /** It could not be taken back completely. The record is kept for recovery. */
  | { status: 'incomplete' }
  /** Nothing was written. */
  | Failed

class Stop extends Error {
  constructor(readonly code: ChangeError) {
    super(code)
  }
}
const codeOf = (error: unknown): ChangeError =>
  error instanceof Stop || error instanceof StoreError ? error.code : 'UNEXPECTED'
const failed = (error: unknown): Failed => ({ status: 'failed', error: codeOf(error) })

/**
 * Changes the identity of one clone as a transaction: lock, compare again with what was
 * reviewed, record, write, verify, and go back when anything fails.
 */
export function createChanges(run: Run, env: Env, store: Store) {
  const scopeOf = async (): Promise<Scope> => {
    const result = await readScope(run, env)
    if (!result.ok) throw new Stop(result.error)
    return result.value
  }

  const accountScope = async (): Promise<AccountScope> => {
    const inspection = await inspect(run, env)
    if (!inspection.ok) throw new Stop(inspection.error)
    const scope = await readAccountScope(run, inspection.status.push)
    if (!scope) throw new Stop('GIT_FAILED')
    return scope
  }

  /** Asks the managers for the account only when it could really be used. */
  const accountPlan = async (login: string) => {
    const scope = await accountScope()
    let planned: AccountPlanned = planAccount(scope, login, { gcm: true, gh: 'yes' })
    if (planned.status === 'ready') {
      const gcm = planned.method === 'gcm' && (await gcmHas(run, login))
      planned = planAccount(scope, login, { gcm, gh: gcm ? 'no' : await ghHas(run, login) })
    }
    return { scope, planned }
  }
  const apply = async (scope: Scope, target: Target): Promise<Planned> => {
    const { parts, login } = target
    return planApply(
      scope,
      target,
      parts === 'author' || login === null ? null : await accountPlan(login),
    )
  }
  const targetOf = (profile: Profile, parts: Parts): Target => ({
    profileId: profile.id,
    parts,
    author: { name: profile.authorName, email: profile.email },
    login: profile.github?.username ?? null,
  })

  const plan = async (
    make: (scope: Scope, state: CloneState) => Planned | Promise<Planned>,
  ): Promise<Prepared> => {
    try {
      const scope = await scopeOf()
      const state = await store.readClone(scope.cloneId)
      return state.pending ? { status: 'blocked', block: 'PENDING' } : await make(scope, state)
    } catch (error) {
      return failed(error)
    }
  }

  const write = async (steps: Change[], signal?: AbortSignal) => {
    for (const step of steps) {
      if (signal?.aborted) return false
      if (!(await writeSetting(run, step))) return false
    }
    return !signal?.aborted
  }

  /** Takes back only values that are still the ones GitFlip wrote. */
  const restore = async (changes: Change[]): Promise<boolean> => {
    const { steps, clean } = restoreSteps(changes, (await scopeOf()).own)
    await write(steps)
    const left = restoreSteps(changes, (await scopeOf()).own)
    return clean && left.clean && !left.steps.length
  }

  const verified = async ({ kind, changes, to, account }: Plan) => {
    const scope = await scopeOf()
    if (!isDone(changes, scope.own)) return false
    if (kind === 'undo') return true
    if (!sameIdent(scope.author, to)) return false
    if (!account?.to) return true
    // Read as any other program would, so a rule that wins over ours is noticed.
    const now = (await accountScope()).push.account
    return now?.login.toLowerCase() === account.to.toLowerCase()
  }

  /** Runs with the clone locked. */
  const locked = async <T>(task: (scope: Scope, state: CloneState) => Promise<T>): Promise<T> => {
    const { cloneId } = await scopeOf()
    return store.lockClone(cloneId, async () =>
      task(await scopeOf(), await store.readClone(cloneId)),
    )
  }
  const update = async (
    change: (scope: Scope, state: CloneState) => CloneState,
  ): Promise<Outcome<object, ChangeError>> => {
    try {
      await locked((scope, state) => store.writeClone(scope.cloneId, change(scope, state)))
      return { ok: true }
    } catch (error) {
      return { ok: false, error: codeOf(error) }
    }
  }

  return {
    read: async (): Promise<Outcome<CloneState, ChangeError>> => {
      try {
        return { ok: true, ...(await store.readClone((await scopeOf()).cloneId)) }
      } catch (error) {
        return { ok: false, error: codeOf(error) }
      }
    },

    /** What decides the push account here. Rejects when the project cannot be read. */
    accountScope,
    scope: scopeOf,

    prepare: (profile: Profile, parts: Parts) =>
      plan((scope) => apply(scope, targetOf(profile, parts))),
    /** The three choices, reading the project once. */
    options: async (profile: Profile): Promise<Options> => {
      const { login } = targetOf(profile, 'both')
      let account: Awaited<ReturnType<typeof accountPlan>> | null = null
      let problem: Failed | null = null
      try {
        if (login !== null) account = await accountPlan(login)
      } catch (error) {
        problem = failed(error)
      }
      const option = (parts: Parts) =>
        problem && parts !== 'author'
          ? Promise.resolve(problem)
          : plan((scope) => planApply(scope, targetOf(profile, parts), account))
      const [author, onlyAccount, both] = await Promise.all([
        option('author'),
        option('account'),
        option('both'),
      ])
      return { author, account: onlyAccount, both }
    },
    prepareUndo: () => plan((scope, state) => planUndo(scope, state.last)),

    commit: async (reviewed: Plan, signal?: AbortSignal): Promise<Committed> => {
      try {
        return await locked(async (scope, { last, pending }): Promise<Committed> => {
          const now =
            reviewed.kind === 'undo'
              ? planUndo(scope, last)
              : await apply(scope, {
                  profileId: reviewed.profileId,
                  parts: reviewed.parts,
                  author: { name: reviewed.to.name ?? '', email: reviewed.to.email ?? '' },
                  login: reviewed.login,
                })
          if (pending || now.status !== 'ready') return { status: 'conflict' }
          if (JSON.stringify(now.plan) !== JSON.stringify(reviewed)) return { status: 'conflict' }

          const { cloneId } = scope
          const { kind, profileId, changes } = reviewed
          const operation: Operation = {
            kind,
            profileId,
            date: new Date().toISOString(),
            changes,
            account: reviewed.account && {
              from: reviewed.account.from,
              to: reviewed.account.to,
              method: reviewed.account.method,
            },
          }
          await store.writeClone(cloneId, { last, pending: operation })
          try {
            if ((await write(changes, signal)) && (await verified(reviewed))) {
              await store.writeClone(cloneId, {
                last: kind === 'apply' ? operation : null,
                pending: null,
              })
              return { status: 'done' }
            }
          } catch {
            // Handled below, like any other failure.
          }
          try {
            if (await restore(changes)) {
              await store.writeClone(cloneId, { last, pending: null })
              return { status: signal?.aborted ? 'cancelled' : 'reverted' }
            }
          } catch {
            // The record stays, so recovery is offered next time.
          }
          return { status: 'incomplete' }
        })
      } catch (error) {
        return failed(error)
      }
    },

    /** Finishes an interrupted operation by going back to the values before it. */
    recover: async (): Promise<Committed> => {
      try {
        return await locked(async ({ cloneId }, { last, pending }): Promise<Committed> => {
          if (pending) {
            if (!(await restore(pending.changes))) return { status: 'incomplete' }
            await store.writeClone(cloneId, { last, pending: null })
          }
          return { status: 'done' }
        })
      } catch (error) {
        return failed(error)
      }
    },

    /** Accepts the clone as it is. A change that did finish can still be undone. */
    dismiss: () =>
      update(({ own }, { last, pending }) => {
        if (!pending || !isDone(pending.changes, own)) return { last, pending: null }
        return { last: pending.kind === 'apply' ? pending : null, pending: null }
      }),

    /** Drops the record of the last change without touching the clone. */
    forget: () => update((_scope, { pending }) => ({ last: null, pending })),

    setAside: async (): Promise<Outcome<object, ChangeError>> => {
      try {
        const { cloneId } = await scopeOf()
        await store.lockClone(cloneId, () => store.setCloneAside(cloneId))
        return { ok: true }
      } catch (error) {
        return { ok: false, error: codeOf(error) }
      }
    },
  }
}
export type Changes = ReturnType<typeof createChanges>
