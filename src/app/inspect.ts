import { readGh } from '../adapters/gh.js'
import { readGit, type GitError } from '../adapters/git.js'
import type { Env, Run } from '../adapters/process.js'
import { complete, type Status } from '../core/identity.js'

export type Inspection = { ok: true; status: Status } | { ok: false; error: GitError }

/** Local, read-only. A gh failure never hides what Git knows. */
export async function inspect(run: Run, env: Env, signal?: AbortSignal): Promise<Inspection> {
  const [git, gh] = await Promise.all([readGit(run, env, signal), readGh(run, env, signal)])
  signal?.throwIfAborted()
  if (!git.ok) return git
  return { ok: true, status: complete({ ...git.value, gh }) }
}
