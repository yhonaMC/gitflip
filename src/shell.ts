import { SHELLS, type Shell } from './adapters/shell/hooks.js'
import { ENGINES, type Engine } from './adapters/shell/detect.js'
import { shortPath, type TerminalService } from './app/terminal.js'
import type { Translate } from './i18n/index.js'
import { viewText } from './ui/plain.js'
import type { Step } from './ui/session.js'
import {
  integrationOf,
  readTerminalState,
  shellChecks,
  SNIPPETS,
  stylesView,
  terminalView,
} from './ui/terminal-views.js'

/** `gitflip shell`: the parts that answer with text. The rest opens the same screens as the menu. */

const ACTIONS = [
  'open',
  'status',
  'install',
  'uninstall',
  'enable',
  'disable',
  'preview',
  'doctor',
  'init',
  'config',
] as const

export interface ShellCommand {
  action: (typeof ACTIONS)[number]
  shell: Shell | undefined
  engine: Engine | undefined
  file: string | undefined
}

/** Throws TypeError when the command is not valid. */
export function parseShell(
  [name = 'open', word]: string[],
  options: { shell?: string | undefined; file?: string | undefined; json?: boolean | undefined },
): ShellCommand {
  const action = ACTIONS.find((a) => a === name && (a !== 'open' || word === undefined))
  // `init bash` reads better inside `eval` than `init --shell bash`. Both are accepted.
  const named = action === 'init' ? (word ?? options.shell) : options.shell
  const shell = SHELLS.find((s) => s === named)
  const engine = action === 'config' ? ENGINES.find((e) => e === word) : undefined
  if (
    !action ||
    (named !== undefined && !shell) ||
    (word !== undefined && action !== 'init' && action !== 'config') ||
    (action === 'config' && !engine) ||
    (action === 'init' && !shell) ||
    (options.file !== undefined && (action !== 'install' || !shell)) ||
    (options.json && !['open', 'status', 'doctor'].includes(action))
  )
    throw new TypeError('usage')
  return { action, shell, engine, file: options.file }
}

export function shellStart({ action, shell, file }: ShellCommand): Step {
  if (action === 'uninstall') return { page: 'termRemove' }
  if (action !== 'install') return { page: 'terminal' }
  return shell ? { page: 'termStyle', setup: { shell, file, change: {} } } : { page: 'termShell' }
}

interface Context {
  terminal: TerminalService
  unicode: boolean
  width: number
  json: boolean
  interactive: boolean
  t: Translate
}

/** The exit code, or null when the answer is a screen. */
export async function runShell(command: ShellCommand, context: Context): Promise<number | null> {
  const { terminal, unicode, width, json, interactive, t } = context
  const { stdout, stderr } = process
  const { action, shell, engine } = command
  const print = (title: string, blocks: Parameters<typeof viewText>[0]['blocks']) =>
    stdout.write(viewText({ title, blocks, actions: [], keys: 'keys.inner' }, width))

  switch (action) {
    case 'init':
      stdout.write(terminal.script(shell ?? 'bash'))
      return 0
    case 'config':
      stdout.write(SNIPPETS[engine ?? 'starship'] + '\n')
      return 0
    case 'enable':
    case 'disable': {
      const loaded = await terminal.load()
      const result = !loaded.ok
        ? loaded
        : loaded.terminal.installs.length
          ? await terminal.save({ enabled: action === 'enable' })
          : { ok: false as const, error: 'NOT_INSTALLED' as const }
      if (result.ok) stdout.write(t(`term.${action}d`) + '\n')
      else stderr.write(t(`term.error.${result.error}`) + '\n')
      return result.ok ? 0 : 1
    }
    case 'doctor': {
      const checks = await terminal.check()
      // Like every document of GitFlip, without the name of the home folder.
      const safe = checks.map((c) => (c.detail ? { ...c, detail: shortPath(c.detail) } : c))
      if (json) stdout.write(JSON.stringify({ version: 1, checks: safe }, null, 2) + '\n')
      else print(t('term.checkTitle'), shellChecks(checks, t))
      return checks.some((c) => c.level === 'error') ? 1 : 0
    }
    case 'preview': {
      const { title, blocks } = stylesView(await readTerminalState(terminal, unicode), t)
      print(title, blocks)
      return 0
    }
    case 'install':
    case 'uninstall':
      if (interactive) return null
      stderr.write(t('error.TERMINAL') + '\n')
      return 2
    default: {
      if (action === 'open' && interactive && !json) return null
      const state = await readTerminalState(terminal, unicode)
      if (json) {
        const { detected, preferences, error } = state
        const integration = integrationOf(state)
        const installed = state.installed.map((i) => ({ ...i, file: shortPath(i.file) }))
        const { enabled, style, symbols, color, placement } = preferences
        const look = { enabled, style, symbols, color, placement }
        stdout.write(
          JSON.stringify(
            { version: 1, state: integration, detected, preferences: look, installed, error },
            null,
            2,
          ) + '\n',
        )
      } else {
        const view = terminalView('terminal', { page: 'terminal' }, state, t)
        print(view.title, view.blocks)
      }
      return state.error ? 1 : 0
    }
  }
}
