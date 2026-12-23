import { safeLogin, type Status } from '../core/identity.js'
import type { Env, Run } from './process.js'

// Apart from gh.ts so that the prompt does not load a validator.

export const HOST = 'github.com'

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
