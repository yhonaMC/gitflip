import { access, chmod, constants, mkdir, readFile, rm, rmdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import type { Env, Run } from '../adapters/process.js'
import type { StorePaths } from '../adapters/paths.js'
import { detect, locate, type Detected } from '../adapters/shell/detect.js'
import { hookScript, quote, syntaxOf, type Program, type Shell } from '../adapters/shell/hooks.js'
import {
  codeOf,
  StoreError,
  writeAtomic,
  wrapped,
  type Store,
  type StoreErrorCode,
  type Terminal,
} from '../adapters/store.js'
import {
  addBlock,
  BEGIN,
  decode,
  encode,
  END,
  findBlock,
  removeBlock,
  type BlockState,
} from '../core/block.js'
import { PROTOCOL, type Indicator, type Preferences } from '../core/indicator.js'
import { resolvePrompt } from './resolve-prompt.js'
import type { Outcome } from './profiles.js'

export type TerminalError =
  | StoreErrorCode
  /** The shell did not say which file it reads. */
  | 'LOCATION'
  | 'POLICY'
  | 'ALTERED'
  | 'BROKEN'
  /** The file is not the one that was reviewed. Nothing was written. */
  | 'CHANGED'
  | 'NOT_INSTALLED'
type Failed = { ok: false; error: TerminalError }

export interface InstallPlan {
  shell: Shell
  file: string
  /** Lines that will be added, as they will be written. */
  lines: string[]
  script: string
  /** null when there is no file yet. */
  before: Buffer | null
  after: Buffer
  backup: string
}

export interface Installed {
  shell: Shell
  file: string
  /** `stale`: the lines are there, but the script is missing or belongs to another version. */
  state: BlockState | 'stale'
}

export interface Removed {
  file: string
  /** GitFlip had created it and nothing else was in it. */
  deleted: boolean
}

export interface ShellCheck {
  id: 'preferences' | 'file' | 'script' | 'order' | 'answer'
  level: 'ok' | 'info' | 'warning' | 'error'
  code: string
  shell?: Shell
  detail?: string
}

const windows = process.platform === 'win32'

export interface TerminalOptions {
  run: Run
  env: Env
  cwd: string
  paths: StorePaths
  store: Store
  program: Pick<Program, 'node' | 'cli'>
}

/** Installs, checks and removes the integration. Only `install`, `uninstall` and `save` write. */
export function createTerminal({ run, env, cwd, paths, store, program }: TerminalOptions) {
  const folder = join(paths.config, 'shell')
  const marks = join(paths.state, 'prompt')
  const scriptOf = (shell: Shell) => join(folder, `gitflip.${syntaxOf(shell)}`)
  const contentOf = (shell: Shell, always = false) => {
    const text = hookScript(shell, { ...program, marks }, always)
    // Windows PowerShell reads a file without this mark in an old encoding.
    return syntaxOf(shell) === 'ps1' ? '\ufeff' + text : text
  }
  const backupOf = (shell: Shell) => join(paths.state, 'shell-backup', `${shell}.bak`)

  /** Loads the script only if it is there, so that a leftover line never shows an error. */
  const lineOf = (shell: Shell): string => {
    const syntax = syntaxOf(shell)
    const file = scriptOf(shell)
    const literal = quote[syntax]
    // Starting from a variable keeps the name of the person, and its accents, out of the file.
    const from = (variable: 'APPDATA' | 'HOME') => {
      const base = env[variable]
      if (!base || !file.startsWith(base + sep)) return null
      const rest = file.slice(base.length)
      if (syntax !== 'ps1') return `"$${variable}"${literal(rest.replaceAll('\\', '/'))}`
      // On Windows the rest is always the same. Elsewhere the person chooses part of it.
      return windows ? `"$env:${variable}${rest}"` : `($env:${variable} + ${literal(rest)})`
    }
    const path =
      (windows ? from('APPDATA') : null) ??
      // Windows PowerShell has no HOME unless another program sets it.
      (windows && syntax === 'ps1' ? null : from('HOME')) ??
      literal(syntax === 'ps1' ? file : file.replaceAll('\\', '/'))
    if (syntax === 'ps1') return `if (Test-Path -LiteralPath ${path}) { . ${path} }`
    if (syntax === 'fish') return `test -r ${path}; and source ${path}`
    return `if [ -r ${path} ]; then . ${path}; fi`
  }

  const readOrNull = async (file: string) => {
    try {
      return await readFile(file)
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return null
      throw wrapped(error)
    }
  }
  const stateOf = async (shell: Shell, file: string): Promise<BlockState> => {
    const data = await readOrNull(file)
    return data ? findBlock(decode(data), lineOf(shell)).state : 'missing'
  }
  const scriptWorks = async (shell: Shell) =>
    (await readOrNull(scriptOf(shell)).catch(() => null))?.toString('utf8') === contentOf(shell)
  const attempt = async <T extends object>(
    task: () => Promise<T | Failed>,
  ): Promise<Outcome<T, TerminalError>> => {
    try {
      const result = await task()
      return 'error' in result ? result : { ok: true, ...result }
    } catch (error) {
      return { ok: false, error: error instanceof StoreError ? error.code : 'STORAGE' }
    }
  }
  const fail = (error: TerminalError): Failed => ({ ok: false, error })

  const plan = (shell: Shell, chosen?: string) =>
    attempt<{ plan: InstallPlan }>(async () => {
      const place = await locate(shell, run, env)
      if (!place && !chosen) return fail('LOCATION')
      if (place?.forbidden) return fail('POLICY')
      const file = chosen ?? place?.file ?? ''
      const before = await readOrNull(file)
      const text = decode(before ?? Buffer.alloc(0))
      const line = lineOf(shell)
      const { state } = findBlock(text, line)
      if (state === 'altered') return fail('ALTERED')
      if (state === 'broken') return fail('BROKEN')
      const eol = windows && syntaxOf(shell) === 'ps1' ? '\r\n' : '\n'
      return {
        plan: {
          shell,
          file,
          lines: [BEGIN, line, END],
          script: scriptOf(shell),
          before,
          after: state === 'ok' ? encode(text) : encode(addBlock(text, line, eol)),
          backup: backupOf(shell),
        },
      }
    })

  /** Writes the file only if it is still the one that was read, and reads it back. */
  const replace = async (file: string, before: Buffer | null, after: Buffer) => {
    const now = await readOrNull(file)
    if (!(now === null ? before === null : before?.equals(now))) return false
    if (now?.equals(after)) return true
    // Replacing a file needs permission on its folder only: one made read-only is respected.
    if (now)
      await access(file, constants.W_OK).catch((error: unknown) => {
        throw wrapped(error)
      })
    const mode = now ? (await stat(file)).mode & 0o777 : 0o644
    // The folder of a new profile belongs to the person, so it is not made private.
    if (!now) await mkdir(dirname(file), { recursive: true })
    await writeAtomic(file, after, mode)
    if (now && !windows) await chmod(file, mode)
    return (await readOrNull(file))?.equals(after) ?? false
  }

  return {
    detect: (): Promise<Detected> => detect(run, env),
    load: () => attempt(async () => ({ terminal: await store.readTerminal() })),
    installed: async (): Promise<Installed[]> => {
      const terminal = await store.readTerminal().catch(() => null)
      return Promise.all(
        (terminal?.installs ?? []).map(async ({ shell, file }): Promise<Installed> => {
          const state = await stateOf(shell, file).catch(() => 'broken' as const)
          return {
            shell,
            file,
            state: state === 'ok' && !(await scriptWorks(shell)) ? 'stale' : state,
          }
        }),
      )
    },
    /** The project here, for the preview. */
    indicator: async (): Promise<Indicator> =>
      (await resolvePrompt(run, env, cwd, paths)).indicator,

    plan,
    /**
     * The script and the preferences go first: if something stops it halfway, the file of the
     * person is untouched. That file changes in a single step.
     */
    install: (reviewed: InstallPlan, preferences: Partial<Preferences>) =>
      attempt(() =>
        store.lockTerminal(async () => {
          const { shell, file, before, after, script, backup } = reviewed
          const terminal = await store.readTerminal()
          await writeAtomic(script, contentOf(shell))
          await mkdir(marks, { recursive: true, mode: 0o700 }).catch(() => undefined)
          if (before && !before.equals(after)) await writeAtomic(backup, before)
          const known = terminal.installs.find((i) => i.shell === shell && i.file === file)
          await store.writeTerminal({
            ...terminal,
            ...preferences,
            enabled: true,
            installs: [
              ...terminal.installs.filter((i) => i !== known),
              known ?? { shell, file, created: before === null },
            ],
          })
          try {
            if (await replace(file, before, after)) return {}
          } catch (error) {
            await store.writeTerminal(terminal)
            throw error
          }
          await store.writeTerminal(terminal)
          return fail('CHANGED')
        }),
      ),

    /**
     * Takes out only the lines of GitFlip. The rest of the file stays as it is now, and so do
     * the style and the colors the person chose.
     */
    uninstall: (shell: Shell) =>
      attempt<{ removed: Removed[] }>(() =>
        store.lockTerminal(async () => {
          const removed: Removed[] = []
          const terminal = await store.readTerminal()
          const mine = terminal.installs.filter((i) => i.shell === shell)
          if (!mine.length) {
            // The record may be lost. The lines in the usual file are still recognised.
            const file = (await locate(shell, run, env))?.file
            if (!file || (await stateOf(shell, file)) === 'missing') return fail('NOT_INSTALLED')
            mine.push({ shell, file, created: false })
          }
          for (const { file, created } of mine) {
            const before = await readOrNull(file)
            const text = before && decode(before)
            if (!text || findBlock(text, lineOf(shell)).state === 'missing') continue
            const clean = removeBlock(text, lineOf(shell))
            if (!clean) return fail('BROKEN')
            const deleted = created && clean.text.trim() === ''
            if (deleted) await rm(file)
            else if (!(await replace(file, before, encode(clean)))) return fail('CHANGED')
            removed.push({ file, deleted })
          }
          const installs = terminal.installs.filter((i) => i.shell !== shell)
          const quiet = () => undefined
          await rm(backupOf(shell), { force: true }).catch(quiet)
          if (!installs.some((i) => scriptOf(i.shell) === scriptOf(shell)))
            await rm(scriptOf(shell), { force: true })
          await store.writeTerminal({
            ...terminal,
            enabled: terminal.enabled && installs.length > 0,
            installs,
          })
          if (!installs.length) {
            await rm(marks, { recursive: true, force: true }).catch(quiet)
            // Only when empty: anything else there is not ours.
            await rmdir(folder).catch(quiet)
            await rmdir(dirname(backupOf(shell))).catch(quiet)
          }
          return { removed }
        }),
      ),

    save: (change: Partial<Preferences>) =>
      attempt(() =>
        store.lockTerminal(async () => {
          await store.writeTerminal({ ...(await store.readTerminal()), ...change })
          return {}
        }),
      ),
    setAside: () =>
      attempt(() =>
        store.lockTerminal(async () => {
          await store.setTerminalAside()
          return {}
        }),
      ),

    /** The script for one session, without installing anything. */
    script: (shell: Shell) => hookScript(shell, { ...program, marks }, true),

    check: async (): Promise<ShellCheck[]> => {
      const checks: ShellCheck[] = []
      let terminal: Terminal
      try {
        terminal = await store.readTerminal()
      } catch (error) {
        const code = error instanceof StoreError ? error.code : 'STORAGE'
        return [{ id: 'preferences', level: 'error', code }]
      }
      const { installs, enabled, placement } = terminal
      checks.push(
        !installs.length
          ? { id: 'preferences', level: 'info', code: 'NOT_INSTALLED' }
          : { id: 'preferences', level: enabled ? 'ok' : 'info', code: enabled ? 'ON' : 'OFF' },
      )
      for (const { shell, file } of installs) {
        const data = await readOrNull(file).catch(() => null)
        const text = data && decode(data)
        const found = text && findBlock(text, lineOf(shell))
        const state = found?.state ?? 'missing'
        checks.push({
          id: 'file',
          shell,
          level: state === 'ok' ? 'ok' : 'error',
          code: { ok: 'OK', missing: 'GONE', altered: 'ALTERED', broken: 'BROKEN' }[state],
          detail: file,
        })
        const works = await scriptWorks(shell)
        checks.push({
          id: 'script',
          shell,
          level: works ? 'ok' : 'warning',
          code: works ? 'OK' : 'STALE',
        })
        // An engine that starts later writes its own prompt over this one.
        if (
          text &&
          found?.state === 'ok' &&
          placement === 'prompt' &&
          /starship|oh-my-posh/i.test(text.text.slice(found.to))
        )
          checks.push({ id: 'order', shell, level: 'warning', code: 'ORDER' })
      }
      const began = performance.now()
      const args = [program.cli, 'prompt', '--hook', '--always']
      const answer = await run(program.node, args, { timeoutMs: 5_000 })
      const works = answer.ok && answer.stdout.startsWith(PROTOCOL)
      checks.push({
        id: 'answer',
        level: works ? 'ok' : 'warning',
        code: works ? 'OK' : 'NO_ANSWER',
        ...(works && { detail: `${Math.round(performance.now() - began)} ms` }),
      })
      return checks
    },
  }
}
export type TerminalService = ReturnType<typeof createTerminal>

/** Without the name of the person when it is inside the home folder. */
export const shortPath = (file: string) => {
  const home = homedir()
  return file.startsWith(home + sep) ? '~' + file.slice(home.length) : file
}
