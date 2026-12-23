import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { findExecutable, type Env, type Run } from '../process.js'
import { SHELLS, type Shell } from './hooks.js'

/** What can be known about the terminal. Anything that is only a guess is null. */
export interface Detected {
  /** Program that started GitFlip, when it is a shell. */
  shell: Shell | null
  /** Name of that program when it is a shell the integration does not support. */
  unsupported: string | null
  /** What the script says about the terminal GitFlip was opened from. */
  session: SessionState
  /** Shells of this computer, to choose one. */
  available: Shell[]
  terminal: string | null
  engine: Engine | null
}
/** `unknown`: the shell is not known, so what it says could come from another one. */
export type SessionState = 'installed' | 'temporary' | 'none' | 'unknown'
export const ENGINES = ['starship', 'oh-my-posh'] as const
export type Engine = (typeof ENGINES)[number]

const windows = process.platform === 'win32'

const UNSUPPORTED: Record<string, string> = {
  cmd: 'CMD',
  nu: 'Nushell',
  elvish: 'Elvish',
  xonsh: 'Xonsh',
  tcsh: 'tcsh',
  ksh: 'ksh',
}

/** Name of the program that started GitFlip, without its folder or extension. */
async function parentName(run: Run, pid: number): Promise<string> {
  let name: string
  if (windows) {
    const result = await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'])
    name = (result.ok && /^"([^"]+)"/m.exec(result.stdout)?.[1]) || ''
  } else
    try {
      name = readFileSync(`/proc/${pid}/comm`, 'utf8')
    } catch {
      const result = await run('ps', ['-o', 'comm=', '-p', String(pid)])
      name = (result.ok && result.stdout.trim().split('/').at(-1)) || ''
    }
  return name
    .trim()
    .toLowerCase()
    .replace(/^-/, '')
    .replace(/\.exe$/, '')
}

/** Windows PowerShell exists only on Windows: elsewhere that name opens PowerShell 7. */
const editionOf = (shell: string) => (!windows && shell === 'powershell' ? 'pwsh' : shell)

/** The variable reaches programs opened from there, so the shell it names has to be this one. */
function sessionOf(env: Env, shell: Shell | null): SessionState {
  const [name, mode] = (env['GITFLIP_SESSION'] ?? '').split(':')
  if (!name) return 'none'
  if (!shell) return 'unknown'
  const here = editionOf(name) === editionOf(shell)
  return here && (mode === 'installed' || mode === 'temporary') ? mode : 'none'
}

const TERMINALS: Record<string, string> = {
  vscode: 'Visual Studio Code',
  WarpTerminal: 'Warp',
  'iTerm.app': 'iTerm2',
  Apple_Terminal: 'Terminal',
  WezTerm: 'WezTerm',
  ghostty: 'Ghostty',
  Hyper: 'Hyper',
  tmux: 'tmux',
}

function terminalOf(env: Env): string | null {
  // The inner one first: an editor opened from Windows Terminal keeps its variables.
  const program = TERMINALS[env['TERM_PROGRAM'] ?? '']
  if (program) return program
  if (env['WT_SESSION']) return 'Windows Terminal'
  if (env['ConEmuTask']) return 'ConEmu'
  return null
}

function engineOf(env: Env): Engine | null {
  if (env['STARSHIP_SHELL']) return 'starship'
  return env['POSH_SHELL'] || env['POSH_SESSION_ID'] ? 'oh-my-posh' : null
}

function isAvailable(shell: Shell, env: Env): boolean {
  const file = findExecutable(shell, env)
  if (shell !== 'bash' || !windows) return file !== null
  // The one in System32 opens WSL, which has its own files. Git for Windows brings another.
  if (env['MSYSTEM'] || (file && !/[\\/]system32[\\/]/i.test(file))) return true
  const git = findExecutable('git', env)
  return git !== null && existsSync(resolve(dirname(git), '..', 'bin', 'bash.exe'))
}

export async function detect(run: Run, env: Env, pid = process.ppid): Promise<Detected> {
  const name = await parentName(run, pid)
  const shell = SHELLS.find((s) => s === name) ?? null
  return {
    shell,
    // npx and `npm run` go through CMD on Windows, whatever shell the person uses.
    unsupported: env['npm_execpath'] ? null : (UNSUPPORTED[name] ?? null),
    session: sessionOf(env, shell),
    available: SHELLS.filter((shell) => isAvailable(shell, env)),
    terminal: terminalOf(env),
    engine: engineOf(env),
  }
}

export interface Location {
  file: string
  /** PowerShell refuses to load any profile with this policy. */
  forbidden: boolean
}

// Base64, because the console may use an encoding that loses characters of the path.
const ASK_PROFILE =
  '[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("$($PROFILE.CurrentUserCurrentHost)`n$(Get-ExecutionPolicy)"))'

/** The file each shell reads when it opens. null when it cannot be known. */
export async function locate(shell: Shell, run: Run, env: Env): Promise<Location | null> {
  if (shell === 'powershell' || shell === 'pwsh') {
    // Asked, not guessed: OneDrive and company policies move the Documents folder.
    const args = ['-NoProfile', '-NonInteractive', '-Command', ASK_PROFILE]
    const result = await run(shell, args, { timeoutMs: 20_000 })
    if (!result.ok) return null
    const [file, policy = ''] = Buffer.from(result.stdout.trim(), 'base64')
      .toString('utf8')
      .split('\n')
    return file ? { file, forbidden: /^(Restricted|AllSigned)$/.test(policy.trim()) } : null
  }
  const home = env['HOME'] || (windows && env['USERPROFILE']) || homedir()
  const file = {
    bash: join(home, '.bashrc'),
    zsh: join(env['ZDOTDIR'] || home, '.zshrc'),
    fish: join(env['XDG_CONFIG_HOME'] || join(home, '.config'), 'fish', 'conf.d', 'gitflip.fish'),
  }[shell]
  return { file, forbidden: false }
}
