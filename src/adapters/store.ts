import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, realpath, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { allowedValue } from '../core/auth.js'
import { KEYS, type CloneState } from '../core/plan.js'
import { checkField, COLORS, FIELDS, type Profile } from '../core/profile.js'
import {
  COLOR_MODES,
  DEFAULT_PREFERENCES,
  PLACEMENTS,
  STYLES,
  SYMBOL_SETS,
  type Preferences,
} from '../core/indicator.js'
import { cloneFile, libraryFile, terminalFile, type StorePaths } from './paths.js'
import { SHELLS, type Shell } from './shell/hooks.js'

export { storePaths, type StorePaths } from './paths.js'

export type StoreErrorCode =
  | 'DAMAGED'
  /** Written by a later GitFlip. */
  | 'NEWER'
  | 'PERMISSION'
  /** Another GitFlip is writing. */
  | 'BUSY'
  | 'STORAGE'

/** Carries a code only: file errors include private paths. */
export class StoreError extends Error {
  constructor(readonly code: StoreErrorCode) {
    super(code)
  }
}

export const codeOf = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code
export const wrapped = (error: unknown) =>
  error instanceof StoreError
    ? error
    : new StoreError(
        ['EACCES', 'EPERM', 'EROFS'].includes(codeOf(error) ?? '') ? 'PERMISSION' : 'STORAGE',
      )

export interface Library {
  profiles: Profile[]
  language: 'es' | 'en' | null
}

const LibraryFile = z
  .strictObject({
    version: z.literal(1),
    language: z.enum(['es', 'en']).nullable(),
    profiles: z.array(
      z.strictObject({
        id: z.uuid(),
        name: z.string(),
        authorName: z.string(),
        email: z.string(),
        github: z
          .strictObject({ username: z.string(), host: z.string().regex(/^[a-z0-9.-]+$/) })
          .nullable(),
        color: z.enum(COLORS),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
      }),
    ),
  })
  // The same rules as when typing, so an edited file cannot bring in what the UI rejects.
  .refine(({ profiles }) =>
    profiles.every((p, i) => {
      const draft = { ...p, github: p.github?.username ?? '' }
      return (
        profiles.findIndex((other) => other.id === p.id) === i &&
        FIELDS.every((f) => checkField(f, draft[f], profiles, p.id).ok)
      )
    }),
  )

/** What the person chose for the terminal, and where GitFlip added its lines. */
export interface Terminal extends Preferences {
  installs: { shell: Shell; file: string; /** GitFlip created the file. */ created: boolean }[]
}
const TerminalFile = z.strictObject({
  version: z.literal(1),
  enabled: z.boolean(),
  style: z.enum(STYLES),
  symbols: z.enum(SYMBOL_SETS),
  color: z.enum(COLOR_MODES),
  placement: z.enum(PLACEMENTS),
  installs: z.array(
    z.strictObject({ shell: z.enum(SHELLS), file: z.string(), created: z.boolean() }),
  ),
})

/** Phase 2 kept one value or null. */
const Values = z.union([
  z.array(z.string()),
  z
    .string()
    .nullable()
    .transform((value) => (value === null ? [] : [value])),
])
const OperationFile = z.strictObject({
  kind: z.enum(['apply', 'undo']),
  profileId: z.string().nullable(),
  date: z.iso.datetime(),
  changes: z.array(
    z
      .strictObject({ key: z.enum(KEYS), before: Values, after: Values })
      // Git runs managers: an edited file cannot make GitFlip write an unknown one.
      .refine(({ key, before, after }) =>
        [...before, ...after].every((value) => allowedValue(key, value)),
      ),
  ),
  account: z
    .strictObject({
      from: z.string().nullable(),
      to: z.string().nullable(),
      method: z.enum(['gcm', 'gh_account']),
    })
    .nullable()
    .default(null),
})
const CLONE_VERSION = 2
const CloneFile = z.strictObject({
  version: z.union([z.literal(1), z.literal(CLONE_VERSION)]),
  last: OperationFile.nullable(),
  pending: OperationFile.nullable(),
})

async function readJson<T>(file: string, schema: z.ZodType<T>, empty: T, latest = 1): Promise<T> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return empty
    throw wrapped(error)
  }
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new StoreError('DAMAGED')
  }
  const version = z.object({ version: z.number() }).safeParse(json).data?.version
  if (version !== undefined && version > latest) throw new StoreError('NEWER')
  const parsed = schema.safeParse(json)
  if (!parsed.success) throw new StoreError('DAMAGED')
  return parsed.data
}

const writeJson = (file: string, value: unknown) =>
  writeAtomic(file, JSON.stringify(value, null, 2) + '\n')

/** Writes next to the target and renames, so readers see the old or the new file, never half. */
export async function writeAtomic(file: string, data: string | Buffer, mode = 0o600) {
  // Keeps a link made by the user (for example to a dotfiles folder) instead of replacing it.
  const target = await realpath(file).catch(() => file)
  const temporary = `${target}.${randomUUID()}.tmp`
  try {
    await mkdir(dirname(target), { recursive: true, mode: 0o700 })
    const handle = await open(temporary, 'wx', mode)
    try {
      await handle.writeFile(data)
      await handle.sync()
    } finally {
      await handle.close()
    }
    for (let attempt = 1; ; attempt++) {
      try {
        await rename(temporary, target)
        return
      } catch (error) {
        // On Windows an antivirus or an indexer may hold the file for an instant.
        if (attempt === 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(error) ?? ''))
          throw error
        await sleep(30 * attempt)
      }
    }
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined)
    throw wrapped(error)
  }
}

const LOCK_WAIT = 4_000
const LOCK_EXPIRES = 10 * 60_000
const Lock = z.object({ pid: z.number(), token: z.string() })

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return codeOf(error) === 'EPERM'
  }
}

const readLock = async (file: string) => {
  try {
    return Lock.parse(JSON.parse(await readFile(file, 'utf8')))
  } catch {
    return null
  }
}

/**
 * One GitFlip at a time, through a file only one process can create.
 * ponytail: a lock whose process ended, or older than ten minutes, is taken over. Two processes
 * taking it over at the same instant are told apart by reading the token back after a pause.
 */
async function withLock<T>(file: string, task: () => Promise<T>): Promise<T> {
  const token = randomUUID()
  const deadline = Date.now() + LOCK_WAIT
  try {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  } catch (error) {
    throw wrapped(error)
  }
  let tookOver = false
  for (;;) {
    try {
      const handle = await open(file, 'wx', 0o600)
      try {
        await handle.writeFile(JSON.stringify({ pid: process.pid, token }))
      } finally {
        await handle.close()
      }
      if (tookOver) await sleep(100)
      if ((await readLock(file))?.token === token) break
    } catch (error) {
      // Windows answers EPERM while the previous lock is being deleted.
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(codeOf(error) ?? '')) throw wrapped(error)
      const [owner, info] = await Promise.all([readLock(file), stat(file).catch(() => null)])
      const old = info !== null && Date.now() - info.mtimeMs > LOCK_EXPIRES
      if (old || (owner && !alive(owner.pid))) {
        tookOver = true
        await rm(file, { force: true }).catch(() => undefined)
        continue
      }
      if (Date.now() > deadline) throw info ? new StoreError('BUSY') : wrapped(error)
    }
    await sleep(25 + Math.random() * 25)
  }
  try {
    return await task()
  } finally {
    if ((await readLock(file))?.token === token)
      await rm(file, { force: true, maxRetries: 5, retryDelay: 30 }).catch(() => undefined)
  }
}

export function createStore(paths: StorePaths) {
  const library = libraryFile(paths)
  const clone = (id: string) => cloneFile(paths, id)
  const readLibrary = async (): Promise<Library> => {
    const empty = { version: 1 as const, language: null, profiles: [] }
    const { profiles, language } = await readJson(library, LibraryFile, empty)
    return { profiles, language }
  }
  const readClone = async (id: string): Promise<CloneState> => {
    const empty = { version: 1 as const, last: null, pending: null }
    const { last, pending } = await readJson(clone(id), CloneFile, empty, CLONE_VERSION)
    return { last, pending }
  }

  const terminal = terminalFile(paths)
  const readTerminal = async (): Promise<Terminal> => {
    const empty = { version: 1 as const, ...DEFAULT_PREFERENCES, installs: [] }
    const { enabled, style, symbols, color, placement, installs } = await readJson(
      terminal,
      TerminalFile,
      empty,
    )
    return { enabled, style, symbols, color, placement, installs }
  }

  /** Renames a file that cannot be read. A healthy one, or a newer one, stays. */
  const setAside = async (file: string, read: () => Promise<unknown>) => {
    try {
      await read()
    } catch (error) {
      if (!(error instanceof StoreError) || error.code !== 'DAMAGED') throw error
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      try {
        await rename(file, file.replace(/\.json$/, `.damaged-${stamp}.json`))
      } catch (failure) {
        throw wrapped(failure)
      }
    }
  }

  return {
    readLibrary,
    /** Reads and writes under the same lock, so two windows never lose each other's work. */
    updateLibrary: (change: (library: Library) => Library) =>
      withLock(join(paths.config, 'profiles.lock'), async () =>
        writeJson(library, { version: 1, ...change(await readLibrary()) }),
      ),
    setLibraryAside: () =>
      withLock(join(paths.config, 'profiles.lock'), () => setAside(library, readLibrary)),
    readTerminal,
    /** One change to the terminal at a time, also while it edits a file of the person. */
    lockTerminal: <T>(task: () => Promise<T>) =>
      withLock(join(paths.config, 'terminal.lock'), task),
    writeTerminal: (value: Terminal) => writeJson(terminal, { version: 1, ...value }),
    setTerminalAside: () => setAside(terminal, readTerminal),
    readClone,
    writeClone: (id: string, state: CloneState) =>
      writeJson(clone(id), { version: CLONE_VERSION, ...state }),
    setCloneAside: (id: string) => setAside(clone(id), () => readClone(id)),
    lockClone: <T>(id: string, task: () => Promise<T>) =>
      withLock(join(paths.state, 'clones', `${id}.lock`), task),
  }
}
export type Store = ReturnType<typeof createStore>
