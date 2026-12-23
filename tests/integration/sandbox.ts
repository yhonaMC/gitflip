import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished } from 'vitest'
import { createRunner, type Result, type Run } from '../../src/adapters/process.js'

// Allow-list: identity, tokens and Git overrides from the real session never reach a test.
const KEEP = /^(path|pathext|systemroot|windir|comspec|temp|tmp|tmpdir)$/i

export interface Sandbox {
  root: string
  home: string
  env: Record<string, string>
  /** Creates a repo with fictitious local identity unless told otherwise. */
  repo: (name?: string, options?: { identity?: boolean }) => string
  git: (cwd: string, ...args: string[]) => string
  globalConfig: string
}

export function sandbox(): Sandbox {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'gitflip-test-')))
  // Windows keeps the folder locked until a cancelled child has fully exited.
  onTestFinished(() => rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }))
  const home = join(root, 'home')
  mkdirSync(home)
  const globalConfig = join(home, 'gitconfig')
  writeFileSync(globalConfig, '')
  const inherited = Object.entries(process.env).filter(([k, v]) => KEEP.test(k) && v !== undefined)
  const env: Record<string, string> = {
    ...(Object.fromEntries(inherited) as Record<string, string>),
    HOME: home,
    USERPROFILE: home,
    APPDATA: home,
    LOCALAPPDATA: home,
    XDG_CONFIG_HOME: home,
    XDG_STATE_HOME: home,
    GH_CONFIG_DIR: join(home, 'gh'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_CEILING_DIRECTORIES: root,
    GIT_TERMINAL_PROMPT: '0',
    // Git Credential Manager would otherwise read the accounts of this computer.
    GCM_CREDENTIAL_STORE: 'plaintext',
    GCM_PLAINTEXT_STORE_PATH: join(root, 'gcm'),
    LANG: 'en_US.UTF-8',
  }
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const repo: Sandbox['repo'] = (name = 'demo-shop', { identity = true } = {}) => {
    const dir = join(root, name)
    mkdirSync(dir, { recursive: true })
    git(dir, 'init', '-q', '-b', 'main')
    if (identity) {
      git(dir, 'config', 'user.name', 'Alex Rivera')
      git(dir, 'config', 'user.email', 'alex@work.example')
    }
    return dir
  }
  return { root, home, env, repo, git, globalConfig }
}

export const ok = (stdout: string): Result => ({ ok: true, stdout })
export const fail = (code: number, stderr = '', stdout = ''): Result => ({
  ok: false,
  reason: 'failed',
  code,
  stdout,
  stderr,
})
export const missing: Result = { ok: false, reason: 'missing', code: null, stdout: '', stderr: '' }

/** Real Git in the sandbox; gh is always a double. */
export const runner =
  (box: Sandbox, cwd: string, gh: (args: string[]) => Result = () => missing): Run =>
  (tool, args, options) =>
    tool === 'gh'
      ? Promise.resolve(gh(args))
      : createRunner({ cwd, env: box.env })(tool, args, options)
