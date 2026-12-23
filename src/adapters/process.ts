import { execFile } from 'node:child_process'
import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'

export type Env = Record<string, string | undefined>

export type Result =
  | {
      ok: true
      stdout: string
      /** Some tools answer here. Never shown. */
      stderr?: string
    }
  | {
      ok: false
      reason: 'missing' | 'timeout' | 'cancelled' | 'failed'
      code: number | null
      stdout: string
      /** For classification inside adapters only. May hold private data: never show it. */
      stderr: string
    }

export interface RunOptions {
  timeoutMs?: number
  signal?: AbortSignal | undefined
  /** Extra variables for this call only. The way to pass a secret: arguments are visible. */
  env?: Env
  /** Text for its standard input. */
  input?: string
}

export type Run = (tool: string, args: string[], options?: RunOptions) => Promise<Result>

const LOCAL_TIMEOUT = 2_000
const MAX_OUTPUT = 1024 * 1024

/**
 * Git for Windows puts a launcher in PATH that prepares variables and starts the real program.
 * Reading settings does not need them, and going straight there saves a process.
 */
export function directGit(env: Env): string {
  const file = findExecutable('git', env)
  if (!file || !/[\\/]cmd[\\/]git\.exe$/i.test(file)) return 'git'
  const found = ['ucrt64', 'mingw64', 'clangarm64']
    .map((name) => join(file, '..', '..', name, 'bin', 'git.exe'))
    .find((path) => existsSync(path))
  return found ?? 'git'
}

/**
 * Resolves a program through absolute PATH entries only. Letting the OS search would
 * include the current folder on Windows, where an untrusted project could plant git.exe.
 */
export function findExecutable(name: string, env: Env): string | null {
  const windows = process.platform === 'win32'
  // Copies of process.env lose the case-insensitive lookup Windows relies on.
  const key = Object.keys(env).find((k) => (windows ? k.toUpperCase() : k) === 'PATH') ?? 'Path'
  for (const dir of (env[key] ?? '').split(delimiter)) {
    const folder = dir.replace(/^"(.*)"$/, '$1')
    if (!isAbsolute(folder)) continue
    const file = join(folder, windows ? `${name}.exe` : name)
    try {
      if (!statSync(file).isFile()) continue
      accessSync(file, constants.X_OK)
      return file
    } catch {
      // Not here: keep looking.
    }
  }
  return null
}

export function createRunner({ cwd, env }: { cwd: string; env: Env }): Run {
  const childEnv: Env = {
    ...env,
    // Stable messages to classify, no prompts, no optional writes, no telemetry.
    LC_ALL: 'C',
    LANGUAGE: 'C',
    NO_COLOR: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    GCM_INTERACTIVE: 'never',
    GH_PROMPT_DISABLED: '1',
    GH_NO_UPDATE_NOTIFIER: '1',
    GH_TELEMETRY: 'false',
    GH_FORCE_TTY: undefined,
    GH_DEBUG: undefined,
    CLICOLOR_FORCE: undefined,
  }
  return (tool, args, { timeoutMs = LOCAL_TIMEOUT, signal, env: extra, input } = {}) =>
    new Promise((resolve) => {
      const file = isAbsolute(tool) ? tool : findExecutable(tool, env)
      if (!file) {
        resolve({ ok: false, reason: 'missing', code: null, stdout: '', stderr: '' })
        return
      }
      const child = execFile(
        file,
        args,
        {
          cwd,
          env: { ...childEnv, ...extra },
          timeout: timeoutMs,
          maxBuffer: MAX_OUTPUT,
          windowsHide: true,
          encoding: 'utf8',
          ...(signal && { signal }),
        },
        (error, stdout, stderr) => {
          if (!error) {
            resolve({ ok: true, stdout, stderr })
            return
          }
          const code = typeof error.code === 'number' ? error.code : null
          const reason = signal?.aborted
            ? 'cancelled'
            : error.killed && error.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
              ? 'timeout'
              : 'failed'
          resolve({ ok: false, reason, code, stdout, stderr })
        },
      )
      child.stdin?.on('error', () => undefined)
      child.stdin?.end(input)
    })
}
