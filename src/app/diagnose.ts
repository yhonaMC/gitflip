import { checkAccess } from '../adapters/gh.js'
import { askCredential } from '../adapters/git.js'
import type { Run } from '../adapters/process.js'
import type { AccountScope } from '../core/auth.js'
import type { Facts } from '../core/doctor.js'
import { githubPath, type GithubCheck, type Status } from '../core/identity.js'
import type { Changes } from './change.js'

/** What the diagnosis needs besides what the start screen already read. */
export type Diagnosis = Pick<Facts, 'versions' | 'scope' | 'account'>

/** Local and read-only. What cannot be read is null, not a failure. */
export async function readDiagnosis(run: Run, changes: Changes): Promise<Diagnosis> {
  const version = async (tool: string) => {
    const result = await run(tool, ['--version'])
    return result.ok ? (/\d+\.\d+(\.\d+)?/.exec(result.stdout)?.[0] ?? null) : null
  }
  const [git, gh, scope, account] = await Promise.all([
    version('git'),
    version('gh'),
    changes.scope().catch(() => null),
    changes.accountScope().catch(() => null),
  ])
  return { versions: { git, gh }, scope, account }
}

/** Git may be asked for its credential: only known managers would run, and it would be used. */
const canAsk = ({ push, trusted, extraHeader }: AccountScope) =>
  trusted &&
  !extraHeader &&
  !push.embeddedCredentials &&
  push.transport === 'https' &&
  push.host === 'github.com'

/** Uses the network: only for an explicit request. */
export async function checkProject(
  run: Run,
  changes: Changes,
  status: Status | null,
  signal: AbortSignal,
): Promise<GithubCheck> {
  const path = status && githubPath(status.push)
  const scope = path ? await changes.accountScope().catch(() => null) : null
  return checkAccess(
    run,
    {
      path,
      branch: status?.branch ?? null,
      credential: scope && canAsk(scope) ? (s) => askCredential(run, scope, s) : undefined,
    },
    signal,
  )
}
