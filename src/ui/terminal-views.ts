import stringWidth from 'string-width'
import type { Detected } from '../adapters/shell/detect.js'
import { SHELLS, type Shell } from '../adapters/shell/hooks.js'
import {
  shortPath,
  type Installed,
  type ShellCheck,
  type TerminalError,
  type TerminalService,
} from '../app/terminal.js'
import {
  DEFAULT_PREFERENCES,
  draw,
  STYLES,
  type Indicator,
  type Preferences,
  type Style,
} from '../core/indicator.js'
import type { Key, Translate } from '../i18n/index.js'
import { promptWords } from '../i18n/prompt.js'
import type { Step } from './session.js'
import {
  cancel,
  GAP,
  inner,
  item,
  statusMessage,
  statusRow,
  type Block,
  type MenuItem,
  type TerminalPage,
  type View,
} from './view.js'

/** Screens of the terminal integration. */

export interface TerminalState {
  detected: Detected
  preferences: Preferences
  /** The file of preferences cannot be used. */
  error: TerminalError | null
  installed: Installed[]
  indicator: Indicator
  /** `indicator` is an example, because there is no project here. */
  example: boolean
  unicode: boolean
}

export const SAMPLE_INDICATOR: Indicator = {
  version: 1,
  state: 'profile',
  profile: { name: 'Personal', color: 'green' },
  account: { login: 'alex-home', basis: 'preference' },
  transport: 'https',
  remote: 'ok',
  alert: null,
}

const NOTHING: Detected = {
  shell: null,
  unsupported: null,
  session: 'unknown',
  // Any of them can be chosen by hand.
  available: [...SHELLS],
  terminal: null,
  engine: null,
}

export async function readTerminalState(
  service: TerminalService,
  unicode: boolean,
): Promise<TerminalState> {
  const [detected, loaded, installed, indicator] = await Promise.all([
    service.detect().catch(() => NOTHING),
    service.load(),
    service.installed().catch(() => []),
    service.indicator().catch(() => SAMPLE_INDICATOR),
  ])
  const outside = indicator.state === 'outside'
  return {
    detected,
    preferences: loaded.ok ? loaded.terminal : DEFAULT_PREFERENCES,
    error: loaded.ok ? null : loaded.error,
    installed,
    // Outside a project there is nothing to show, so the preview uses an example.
    indicator: outside ? SAMPLE_INDICATOR : indicator,
    example: outside,
    unicode,
  }
}

export const SHELL_NAMES: Record<Shell, string> = {
  powershell: 'Windows PowerShell 5.1',
  pwsh: 'PowerShell 7',
  bash: 'Bash',
  zsh: 'Zsh',
  fish: 'Fish',
}
/** Tested only by automation, or not at all by a person yet. */
const EXPERIMENTAL: Shell[] = ['zsh', 'fish']

export const SNIPPETS = {
  starship: `# ~/.config/starship.toml
[env_var.GITFLIP_PROMPT]
format = "([$env_value]($style) )"
style = "bold purple"`,
  'oh-my-posh': `{
  "type": "text",
  "style": "plain",
  "foreground": "magenta",
  "template": "{{ if .Env.GITFLIP_PROMPT }}{{ .Env.GITFLIP_PROMPT }} {{ end }}"
}`,
}

/** Of the files. What this terminal has loaded is another matter: see `sessionText`. */
export const integrationOf = ({ installed, preferences, detected }: TerminalState) =>
  !installed.length
    ? detected.session === 'temporary'
      ? 'temporary'
      : detected.unsupported
        ? 'unsupported'
        : 'not_installed'
    : installed.some((i) => i.state !== 'ok')
      ? 'incomplete'
      : preferences.enabled
        ? 'on'
        : 'off'

/** Installed files prove nothing about the terminal that is open now. */
function sessionText({ installed, preferences, detected }: TerminalState): Key {
  const { session } = detected
  if (session === 'unknown') return 'term.unknown'
  if (session === 'none') return installed.length ? 'term.session.none' : 'term.session.off'
  if (session === 'temporary') return 'term.session.temporary'
  if (!installed.length) return 'term.session.left'
  return preferences.enabled ? 'term.session.on' : 'term.session.hidden'
}

/** Warp draws its own prompt and does not say which one is active, so this is only advice. */
const warpNote = ({ detected }: TerminalState, t: Translate): Block[] =>
  detected.terminal === 'Warp' ? [GAP, statusMessage('info', t('term.warp'))] : []

function drawn(look: Preferences, { indicator, unicode }: TerminalState, t: Translate) {
  const { symbols } = look
  return draw(indicator, {
    style: look.style,
    symbols: symbols === 'auto' ? (unicode ? 'unicode' : 'ascii') : symbols,
    unicode,
    words: promptWords[t('lang') === 'es' ? 'es' : 'en'],
    measure: stringWidth,
  })
}

/** The indicator as it would look, without touching the real prompt. */
function preview(look: Preferences, state: TerminalState, t: Translate): Block[] {
  const { text, tone } = drawn(look, state, t)
  return [
    { heading: t(state.example ? 'term.previewExample' : 'term.preview') },
    text
      ? { text, ...(look.color !== 'none' && { tone }) }
      : { text: t('term.nothing'), muted: true },
  ]
}

const styleItem = (style: Style, state: TerminalState, t: Translate): MenuItem => ({
  id: `style:${style}`,
  label: t(`term.style.${style}`),
  hint: drawn({ ...state.preferences, style }, state, t).text || t('term.nothing'),
})

function overview(state: TerminalState, t: Translate): View {
  const { detected, preferences, installed, error } = state
  const unknown = t('term.unknown')
  if (error)
    return inner(
      t('term.title'),
      [statusMessage('warning', t(`term.error.${error}`)), statusMessage('info', t('term.safe'))],
      [
        ...(error === 'DAMAGED' ? [{ id: 'terminalAside', label: t('action.aside') }] : []),
        item('back', t),
      ],
    )
  const on = installed.length > 0
  const integration = integrationOf(state)
  return inner(
    t('term.title'),
    [
      statusRow(t('term.terminal'), detected.terminal ?? unknown),
      statusRow(
        t('term.shell'),
        detected.shell ? SHELL_NAMES[detected.shell] : (detected.unsupported ?? unknown),
        detected.unsupported ? { text: t('term.unsupported') } : undefined,
      ),
      statusRow(
        t('term.engine'),
        detected.engine === 'starship'
          ? 'Starship'
          : detected.engine
            ? 'Oh My Posh'
            : t('term.noEngine'),
      ),
      statusRow(
        t('term.state'),
        t(`term.state.${integration}`),
        on ? { text: installed.map((i) => SHELL_NAMES[i.shell]).join(', ') } : undefined,
      ),
      statusRow(t('term.session'), t(sessionText(state))),
      statusRow(t('term.styleLabel'), t(`term.style.${preferences.style}`)),
      GAP,
      ...preview(preferences, state, t),
      ...(integration === 'incomplete' ? [GAP, statusMessage('warning', t('term.problem'))] : []),
      ...warpNote(state, t),
    ],
    [
      ...(on
        ? [item(preferences.enabled ? 'termStyle' : 'termEnable', t)]
        : [item('termInstall', t), item('termStyle', t)]),
      item('termCustom', t),
      ...(on
        ? [
            item('termCheck', t),
            ...(preferences.enabled ? [item('termDisable', t)] : []),
            item('termRemove', t),
            { id: 'termInstall', label: t('term.another') },
          ]
        : []),
      item('termConfig', t),
      item('termHelp', t),
      item('back', t),
    ],
  )
}

function chooseShell({ detected, installed }: TerminalState, t: Translate): View {
  const { available, shell, unsupported } = detected
  const options = available.map((s): MenuItem => {
    const hints = [
      ...(s === shell ? [t('term.detected')] : []),
      ...(installed.some((i) => i.shell === s) ? [t('term.already')] : []),
      ...(EXPERIMENTAL.includes(s) ? [t('term.experimental')] : []),
    ]
    return { id: `shell:${s}`, label: SHELL_NAMES[s], hint: hints.join(', ') || undefined }
  })
  return {
    ...inner(
      t('term.chooseShell'),
      [
        available.length
          ? statusMessage(
              'info',
              unsupported
                ? t('term.shellOther', { shell: unsupported })
                : t(shell ? 'term.shellFound' : 'term.shellUnknown'),
            )
          : statusMessage('warning', t('term.noShell')),
      ],
      [...options, item('back', t)],
    ),
    ...(shell && { focus: `shell:${shell}` }),
  }
}

function chooseStyle(step: Step, state: TerminalState, t: Translate): View {
  const current = `style:${state.preferences.style}`
  // The preview follows the selection. Nothing is saved until one is chosen.
  const style = STYLES.find((s) => `style:${s}` === (step.focus ?? current))
  return {
    ...inner(
      t('term.chooseStyle'),
      [
        ...preview({ ...state.preferences, ...(style && { style }) }, state, t),
        GAP,
        { text: t(`term.about.${style ?? state.preferences.style}`), muted: true },
      ],
      [...STYLES.map((s) => styleItem(s, state, t)), item('back', t)],
    ),
    focus: current,
  }
}

const choosePlace = (step: Step, t: Translate): View => {
  const engine = step.engine === 'starship' ? 'Starship' : 'Oh My Posh'
  return inner(
    t('term.place', { engine }),
    [{ text: t('term.placeText', { engine }) }],
    [
      { id: 'place:variable', label: t('term.placeEngine', { engine }), hint: t('term.placeCopy') },
      { id: 'place:prompt', label: t('term.placePrompt') },
      item('back', t),
    ],
  )
}

function review({ plan, setup }: Step, state: TerminalState, t: Translate): View {
  const title = t('term.reviewTitle')
  if (!plan)
    return {
      ...inner(title, [statusMessage('info', t('loading.local'))], [cancel(t)]),
      busy: true,
    }
  if (!plan.ok)
    return inner(
      title,
      [
        statusMessage('warning', t(`term.error.${plan.error}`)),
        statusMessage('info', t('result.nothing')),
      ],
      [item('back', t)],
    )
  const { shell, file, before, after, lines, script, backup } = plan.plan
  const same = before?.equals(after)
  return inner(
    title,
    [
      statusRow(t('term.shell'), SHELL_NAMES[shell]),
      statusRow(t('term.file'), shortPath(file), {
        text: t(same ? 'term.fileSame' : before ? 'term.fileAdds' : 'term.fileCreates'),
      }),
      statusRow(t('term.script'), shortPath(script), { text: t('term.scriptOwn') }),
      ...(before && !same ? [statusRow(t('term.backup'), shortPath(backup))] : []),
      GAP,
      ...preview({ ...state.preferences, ...setup?.change }, state, t),
      GAP,
      { heading: t('term.lines') },
      ...lines.map((text): Block => ({ text, muted: true })),
      GAP,
      statusMessage('info', t('term.untouched')),
    ],
    [cancel(t), { id: 'install', label: t('term.confirm') }],
  )
}

const snippet = (text: string): Block[] =>
  // Non-breaking spaces survive the wrapping, which removes the indentation.
  text.split('\n').map((line) => ({
    text: line.replace(/^ +/, (s) => '\u00a0'.repeat(s.length)),
    muted: true,
  }))

function result({ plan, setup }: Step, state: TerminalState, t: Translate): View {
  if (!plan?.ok)
    return inner(
      t('result.title'),
      [statusMessage('warning', t(`term.error.${plan?.error ?? 'STORAGE'}`))],
      [item('terminal', t), item('home', t), item('exit', t)],
    )
  const engine = setup?.change.placement === 'variable' ? state.detected.engine : null
  return inner(
    t('term.done'),
    [
      statusMessage('success', t('term.verified')),
      statusMessage('info', t('term.newTerminal')),
      ...(engine ? [GAP, { text: t('term.paste') }, GAP, ...snippet(SNIPPETS[engine])] : []),
      ...warpNote(state, t),
      GAP,
      { text: t('term.leave'), muted: true },
    ],
    [item('terminal', t), item('home', t), item('exit', t)],
  )
}

function customize({ look }: Step, state: TerminalState, t: Translate): View {
  const now = look ?? state.preferences
  return inner(
    t('action.termCustom'),
    [...preview(now, state, t), GAP, { text: t('term.customText'), muted: true }],
    [
      { id: 'symbols', label: t('term.symbols'), value: t(`term.symbols.${now.symbols}`) },
      { id: 'colors', label: t('term.color'), value: t(`term.color.${now.color}`) },
      { id: 'saveLook', label: t('term.save') },
      cancel(t),
    ],
  )
}

function config({ installed, preferences }: TerminalState, t: Translate): View {
  return inner(
    t('action.termConfig'),
    [
      ...(installed.length
        ? installed.map((i) => statusRow(SHELL_NAMES[i.shell], shortPath(i.file)))
        : [statusMessage('info', t('term.state.not_installed'))]),
      statusRow(t('term.placement'), t(`term.placement.${preferences.placement}`)),
      GAP,
      { heading: 'Starship' },
      ...snippet(SNIPPETS.starship),
      GAP,
      { heading: 'Oh My Posh' },
      ...snippet(SNIPPETS['oh-my-posh']),
      GAP,
      { text: t('term.engineNote'), muted: true },
    ],
    [item('back', t)],
  )
}

const CHECK_SYMBOL = { ok: 'success', info: 'info', warning: 'warning', error: 'error' } as const

export function shellChecks(checks: ShellCheck[], t: Translate): Block[] {
  return checks.map((check): Block => {
    const { id, level, code, shell, detail } = check
    const name = t(`term.check.${id}`)
    return {
      symbol: CHECK_SYMBOL[level],
      label: shell ? `${name} (${SHELL_NAMES[shell]})` : name,
      value: t(
        (id === 'preferences' && level === 'error'
          ? `term.error.${code}`
          : `term.code.${code}`) as Key,
      ),
      note: detail ? { text: id === 'file' ? shortPath(detail) : detail } : undefined,
    }
  })
}

const check = ({ checks }: Step, t: Translate): View =>
  checks
    ? inner(t('term.checkTitle'), shellChecks(checks, t), [
        item('back', t),
        { id: 'termRecheck', label: t('action.refresh') },
      ])
    : {
        ...inner(t('term.checkTitle'), [statusMessage('info', t('loading.local'))], [cancel(t)]),
        busy: true,
      }

const remove = ({ installed }: TerminalState, t: Translate): View =>
  inner(
    t('term.removeTitle'),
    installed.length
      ? [
          ...installed.map((i) => statusRow(SHELL_NAMES[i.shell], shortPath(i.file))),
          GAP,
          statusMessage('info', t('term.removeText')),
        ]
      : [statusMessage('info', t('term.error.NOT_INSTALLED'))],
    [
      cancel(t),
      ...installed.map((i) => ({
        id: `uninstall:${i.shell}`,
        label: t('term.removeFrom', { shell: SHELL_NAMES[i.shell] }),
      })),
    ],
  )

/** Explicit, because the indicator stays in the terminals that are already open. */
const uninstalled = ({ removed }: Step, t: Translate): View =>
  inner(
    t('term.removed'),
    [
      ...(removed?.files.length
        ? removed.files.map(({ file, deleted }) =>
            statusMessage(
              'success',
              t(deleted ? 'term.removedFile' : 'term.removedLines', { file: shortPath(file) }),
            ),
          )
        : [statusMessage('info', t('term.removedNothing'))]),
      GAP,
      { heading: t('term.kept') },
      { text: t('term.keptText'), muted: true },
      GAP,
      statusMessage('info', t('term.removedOpen')),
    ],
    [item('terminal', t), item('home', t), item('exit', t)],
  )

const help = (t: Translate): View =>
  inner(
    t('term.helpTitle'),
    [
      ...(['what', 'off', 'try', 'manual'] as const).flatMap((topic): Block[] => [
        { heading: t(`term.help.${topic}`) },
        { text: t(`term.help.${topic}Text`), muted: true },
      ]),
    ],
    [item('back', t)],
  )

export function terminalView(
  page: TerminalPage,
  step: Step,
  state: TerminalState,
  t: Translate,
): View {
  switch (page) {
    case 'terminal':
      return overview(state, t)
    case 'termShell':
      return chooseShell(state, t)
    case 'termStyle':
      return chooseStyle(step, state, t)
    case 'termPlace':
      return choosePlace(step, t)
    case 'termReview':
      return review(step, state, t)
    case 'termResult':
      return result(step, state, t)
    case 'termRemoved':
      return uninstalled(step, t)
    case 'termCustom':
      return customize(step, state, t)
    case 'termConfig':
      return config(state, t)
    case 'termCheck':
      return check(step, t)
    case 'termRemove':
      return remove(state, t)
    case 'termHelp':
      return help(t)
  }
}

/** All the styles at once, for `gitflip shell preview`. */
export const stylesView = (state: TerminalState, t: Translate): View =>
  inner(
    t(state.example ? 'term.previewExample' : 'term.preview'),
    STYLES.map((style) =>
      statusRow(
        t(`term.style.${style}`),
        drawn({ ...state.preferences, style }, state, t).text || t('term.nothing'),
      ),
    ),
    [],
  )
