import stringWidth from 'string-width'
import wrapAnsi from 'wrap-ansi'
import type { Accounts } from '../adapters/gh.js'
import type { GitError } from '../adapters/git.js'
import {
  githubPath,
  withGithub,
  type AccessState,
  type AccountAccess,
  type Finding,
  type GithubCheck,
  type Helper,
  type Ident,
  type Status,
} from '../core/identity.js'
import type { ChangeError } from '../app/change.js'
import type { ProfileError } from '../app/profiles.js'
import type { CloneState } from '../core/plan.js'
import { profileState, type Profile, type ProfileColor } from '../core/profile.js'
import type { Key, Translate } from '../i18n/index.js'
import type { Symbol, Theme, Tone } from './theme.js'

/** What each screen says. Shared by the Ink interface and the text mode. */

export const TERMINAL_PAGES = [
  'terminal',
  'termShell',
  'termStyle',
  'termPlace',
  'termReview',
  'termResult',
  'termRemoved',
  'termCustom',
  'termConfig',
  'termCheck',
  'termRemove',
  'termHelp',
] as const
export type TerminalPage = (typeof TERMINAL_PAGES)[number]
export type BasicPage = 'home' | 'details' | 'access' | 'help'
export type Page =
  | BasicPage
  | 'profiles'
  | 'profile'
  | 'delete'
  | 'method'
  | 'account'
  | 'field'
  | 'color'
  | 'draft'
  | 'saved'
  | 'use'
  | 'review'
  | 'undo'
  | 'result'
  | 'recover'
  | 'library'
  | 'settings'
  | 'parts'
  | 'technical'
  | 'emails'
  | 'typo'
  | 'doctor'
  | TerminalPage
export type ErrorCode = GitError | 'UNEXPECTED'

export interface Note {
  text: string
  symbol?: Symbol | undefined
}

export type Block =
  | { heading: string }
  | {
      label: string
      value?: string | undefined
      note?: Note | undefined
      symbol?: Symbol
      /** Color mark before the value. */
      badge?: ProfileColor
    }
  | { text: string; symbol?: Symbol | undefined; muted?: boolean; tone?: Tone }

export interface MenuItem {
  /** An action of the session, optionally with a value: `profile:<id>`. */
  id: string
  label: string
  hint?: string | undefined
  /** Aligned in a column when there is room, as in a form. */
  value?: string
  /** Second line, less prominent. */
  detail?: string
  badge?: ProfileColor
}

export interface View {
  title: string
  blocks: Block[]
  actions: MenuItem[]
  keys: Key
  /** Option that starts selected. The first one when missing. */
  focus?: string
  field?: {
    value: string
    suggestion: string | null
    optional: boolean
    error: string | undefined
  }
  /** Something is running, so the actions do not matter yet. */
  busy?: boolean
}

export interface ViewData {
  inspection: { ok: true; status: Status } | { ok: false; error: ErrorCode }
  /** Result of the explicit GitHub query, if there was one. */
  check: GithubCheck | null
  /** Missing in `status`, which shows no actions. */
  library?:
    | { ok: true; profiles: Profile[]; language: 'es' | 'en' | null }
    | { ok: false; error: ProfileError }
  clone?: ({ ok: true } & CloneState) | { ok: false; error: ChangeError } | null
  /** Name and email Git uses here, to suggest them. */
  identity?: Ident
  /** Accounts signed in to gh, known only after asking for them. */
  accounts?: Accounts | null | undefined
}

export interface Span {
  text: string
  tone?: Tone | undefined
  bold?: boolean
}
export type Line = Span[]

/** Shown when the query itself breaks, so the local information stays usable. */
export const FAILED_CHECK: GithubCheck = {
  status: 'failed',
  accounts: [],
  partial: false,
  branch: null,
}

export const COMPACT_BELOW = 60
export const PLAIN_BELOW = 36
export const MAX_WIDTH = 72

export const GAP: Block = { text: '' }

// Block builders: one way to say each kind of thing on every screen.
export const statusRow = (label: string, value?: string, note?: Note) => ({ label, value, note })
export const statusMessage = (symbol: Symbol, text: string): Block => ({ symbol, text })
export const inner = (title: string, blocks: Block[], actions: MenuItem[]): View => ({
  title,
  blocks,
  actions,
  keys: 'keys.inner',
})
export const cancel = (t: Translate): MenuItem => ({ id: 'back', label: t('action.cancel') })
/** While something local is being read. */
export const loading = (title: string, t: Translate): View => ({
  ...inner(title, [statusMessage('info', t('loading.local'))], [item('back', t)]),
  busy: true,
})
const emptyState = (title: string, text: string, actions: MenuItem[], keys: Key): View => ({
  title,
  blocks: [statusMessage('warning', text)],
  actions,
  keys,
})

export const person = ({ name, email }: Ident) =>
  [name, email && `<${email}>`].filter(Boolean).join(' ')

type ActionName<K> = K extends `action.${infer Name}` ? Name : never
export const item = (id: ActionName<Key>, t: Translate): MenuItem => ({
  id,
  label: t(`action.${id}`),
  ...((id === 'check' || id === 'recheck') && { hint: t('action.network') }),
})

const isWeb = ({ transport }: Status['push']) => transport === 'https' || transport === 'http'

export function pushRow(label: string, { push }: Status, t: Translate): Block {
  if (push.account)
    return statusRow(label, push.account.login, { text: t(`basis.${push.account.basis}`) })
  if (push.status !== 'ok') return statusRow(label, t(`push.${push.status}`))
  if (isWeb(push)) return statusRow(label, t('unidentified'))
  const { transport } = push
  return statusRow(
    label,
    t(transport === 'ssh' || transport === 'local' ? `push.${transport}` : 'push.other'),
  )
}

export function ghRow(label: string, { gh }: Status, t: Translate): Block {
  if (gh.verification === 'verified')
    return statusRow(label, gh.user ?? '', { text: t('checked'), symbol: 'success' })
  if (gh.status === 'configured') return statusRow(label, gh.user ?? '', { text: t('unchecked') })
  return statusRow(label, t(`gh.${gh.status}`))
}

const STATE_SYMBOL: Record<AccessState, Symbol> = {
  write: 'success',
  session: 'success',
  read: 'warning',
  unconfirmed: 'warning',
  expired: 'error',
  connection: 'error',
  unverified: 'info',
}

function stateText({ state, reason }: AccountAccess, t: Translate) {
  const text = t(`state.${state}`)
  return reason && reason !== 'not_found' && reason !== 'forbidden'
    ? `${text} (${t(`reason.${reason}`)})`
    : text
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  a?.toLowerCase() === b?.toLowerCase()

export function accessRow(s: Status, check: GithubCheck | null, t: Translate): Block[] {
  const { push } = s
  if (push.status !== 'ok' || push.host === null) return []
  const label = t('label.access')
  if (!githubPath(push)) return [statusRow(label, undefined, { text: t('access.otherHost') })]
  if (!check?.accounts.length) return [statusRow(label, undefined, { text: t('unchecked') })]
  const expected = push.account && check.accounts.find((a) => same(a.login, push.account?.login))
  if (expected) {
    const text = stateText(expected, t)
    return [
      statusRow(label, undefined, {
        text: text.charAt(0).toLowerCase() + text.slice(1),
        symbol: STATE_SYMBOL[expected.state],
      }),
    ]
  }
  const count = check.accounts.filter((a) => a.state === 'write').length
  const params = { count: String(count), total: String(check.accounts.length) }
  const symbol = count ? 'success' : 'warning'
  return [statusRow(label, undefined, { text: t('access.count', params), symbol })]
}

/** The rest are things to know, not things to fix. */
const WARNINGS = new Set<Finding>([
  'AUTHOR_INCOMPLETE',
  'EMBEDDED_CREDENTIALS',
  'AUTHOR_FROM_ENV',
  'PUSH_AMBIGUOUS',
  'PUSH_UNSUPPORTED',
  'PUSH_UNAVAILABLE',
  'AUTHOR_AUTOMATIC',
  'GH_UNAVAILABLE',
])

function findingMessage(code: Finding, { gh, push }: Status, t: Translate): Block {
  const params = { gh: gh.user ?? '', push: push.account?.login ?? '' }
  return statusMessage(WARNINGS.has(code) ? 'warning' : 'info', t(`finding.${code}`, params))
}

/** What the result means and what to do next. Never chooses between valid accounts. */
function advice({ push }: Status, check: GithubCheck, t: Translate): Block {
  if (check.status !== 'done') return statusMessage('warning', t(`advice.${check.status}`))
  if (!githubPath(push)) return statusMessage('info', t('advice.noRepository'))

  const { accounts } = check
  const writers = accounts.filter((a) => a.state === 'write')
  const [first] = writers
  if (first) {
    const user = first.login ?? t('access.envAccount')
    const users = writers.map((a) => a.login ?? t('access.envAccount')).join(', ')
    if (push.transport === 'ssh') return statusMessage('info', t('advice.ssh', { users }))
    const expected = writers.find((a) => push.account && same(a.login, push.account.login))
    if (expected?.login)
      return statusMessage('success', t('advice.expected', { user: expected.login }))
    if (push.account)
      return statusMessage('warning', t('advice.other', { user: users, push: push.account.login }))
    return writers.length === 1
      ? statusMessage('success', t('advice.single', { user }))
      : statusMessage('info', t('advice.several', { users }))
  }

  // Most fixable cause first.
  const reasons = ['rate_limit', 'sso', 'archived'] as const
  const reason = reasons.find((r) => accounts.some((a) => a.reason === r))
  const states = ['expired', 'read', 'unconfirmed', 'connection'] as const
  const state = states.find((s) => accounts.some((a) => a.state === s))
  return statusMessage('warning', t(`advice.${reason ?? state ?? 'unverified'}`))
}

function location(s: Status, t: Translate) {
  const repo = s.bare ? t('home.bare', { repo: s.repository }) : s.repository
  const branch =
    s.branch === null
      ? t('home.detached')
      : s.head === 'unborn'
        ? t('home.unborn', { branch: s.branch })
        : s.branch
  return t('home.repo', { repo, branch })
}

/** Profile of the last change that is still in place, whatever its author says now. */
export const selectedId = ({ clone }: { clone?: ViewData['clone'] }) =>
  clone?.ok ? (clone.last?.profileId ?? null) : null

export const pushLogin = ({ inspection }: ViewData) =>
  inspection.ok ? (inspection.status.push.account?.login ?? null) : null

/** The one applied here, or those that happen to have the same author. */
function profilesHere(author: Ident, { library, clone }: ViewData): Profile[] {
  if (!library?.ok) return []
  const selected = library.profiles.find((p) => p.id === selectedId({ clone }))
  if (selected) return [selected]
  return library.profiles.filter((p) => profileState(p, author, null, null) === 'matches')
}

function profileRow(author: Ident, data: ViewData, t: Translate): Block[] {
  if (!data.library?.ok || !data.library.profiles.length) return []
  const id = selectedId(data)
  const label = t('label.profile')
  const [first, ...others] = profilesHere(author, data)
  if (!first) return [statusRow(label, t('profile.none'), { text: t('profile.noneText') }), GAP]
  const state = profileState(first, author, id, pushLogin(data)) ?? 'matches'
  const names = [first, ...others].map((p) => p.name).join(', ')
  return [{ ...statusRow(label, names, { text: t(`profile.${state}`) }), badge: first.color }, GAP]
}

/** What needs attention before anything else: an unfinished change or an unreadable file. */
function urgentItems({ library, clone }: ViewData, t: Translate) {
  const damaged = clone && !clone.ok && clone.error === 'DAMAGED'
  const pending = damaged || (clone?.ok && clone.pending !== null)
  return {
    blocks: pending
      ? [statusMessage('warning', t(damaged ? 'history.damaged' : 'finding.PENDING'))]
      : library && !library.ok
        ? [statusMessage('warning', t('finding.LIBRARY'))]
        : [],
    actions: [
      ...(pending ? [item('recover', t)] : []),
      ...(library && !library.ok ? [item('library', t)] : []),
    ],
  }
}

function home(s: Status, data: ViewData, t: Translate): View {
  const { check, library, clone } = data
  const author = person(s.author)
  const incomplete = s.author.status === 'incomplete'
  const [finding] = s.findings
  const urgent = finding === 'AUTHOR_INCOMPLETE' || finding === 'EMBEDDED_CREDENTIALS'
  const recommendation =
    check && !urgent ? advice(s, check, t) : finding && findingMessage(finding, s, t)

  const checkItem = item('check', t)
  if (check) {
    checkItem.label = t('action.seeCheck')
    delete checkItem.hint
  } else if (!githubPath(s.push)) checkItem.label = t('action.checkSessions')

  const attention = urgentItems(data, t)
  const messages = attention.blocks.length
    ? attention.blocks
    : recommendation
      ? [recommendation]
      : []
  const profiles = library?.ok ? library.profiles : null
  return {
    title: location(s, t),
    blocks: [
      ...profileRow(s.author, data, t),
      incomplete
        ? statusRow(t('label.author'), author || undefined, {
            text: t('author.missing'),
            symbol: 'warning',
          })
        : statusRow(t('label.author'), author),
      pushRow(t('label.push'), s, t),
      ghRow(t('label.gh'), s, t),
      ...accessRow(s, check, t),
      ...(messages.length ? [GAP, ...messages] : []),
    ],
    actions: [
      ...attention.actions,
      ...(!profiles
        ? []
        : profiles.length
          ? [
              profilesHere(s.author, data).length
                ? item('use', t)
                : { id: 'use', label: t('action.choose') },
              item('profiles', t),
            ]
          : [{ id: 'add', label: t('action.addFirst') }]),
      ...(s.gh.status === 'missing' ? [] : [checkItem]),
      item('details', t),
      ...(library ? [item('doctor', t)] : []),
      ...(clone?.ok && clone.last ? [item('undo', t)] : []),
      ...(library ? [item('settings', t)] : []),
      item('exit', t),
    ],
    keys: 'keys.home',
  }
}

/** Profiles and accounts do not need a project. */
function homeWithoutProject(error: ErrorCode, data: ViewData, t: Translate): View {
  const outside = error === 'NOT_A_REPOSITORY'
  const { library, check } = data
  const attention = urgentItems(data, t)
  if (outside && library?.ok && !library.profiles.length)
    return {
      title: t('welcome.title'),
      blocks: [{ text: t('welcome.text') }],
      actions: [
        { id: 'add', label: t('action.addFirst') },
        {
          ...item('check', t),
          label: t(check ? 'action.seeCheck' : 'action.checkSessions'),
        },
        item('settings', t),
        item('exit', t),
      ],
      keys: 'keys.home',
    }
  const own = !library
    ? []
    : [
        ...attention.actions,
        ...(library.ok
          ? [
              library.profiles.length
                ? item('profiles', t)
                : { id: 'add', label: t('action.addFirst') },
            ]
          : []),
        check
          ? { id: 'check', label: t('action.seeCheck') }
          : { ...item('check', t), label: t('action.checkSessions') },
      ]
  return {
    title: t(outside ? 'error.titleNoProject' : 'error.title'),
    blocks: [statusMessage(outside ? 'info' : 'warning', t(`error.${error}`)), ...attention.blocks],
    actions: [
      ...(outside ? [...own, item('refresh', t)] : [item('refresh', t), ...own]),
      ...(library ? [item('settings', t)] : []),
      item('exit', t),
    ],
    keys: 'keys.home',
  }
}

const WHY: Partial<Record<Helper, Key>> = {
  other: 'why.custom',
  gh: 'why.gh',
  multiple: 'why.multiple',
  none: 'why.none',
  unknown: 'why.unknown',
}

/** Why the push account is unknown, or known only by name. */
function certainty({ push }: Status, t: Translate): Block[] {
  if (push.status !== 'ok' || !isWeb(push) || !push.credentialHelper) return []
  if (push.account?.basis === 'helper') return [{ text: t('why.declared'), muted: true }]
  if (push.account) return []
  return [{ text: t(WHY[push.credentialHelper] ?? 'why.stored'), muted: true }]
}

function details(s: Status, t: Translate): View {
  const { author, push, gh } = s
  const source = t(`source.${author.source}`)
  const place = [push.host, push.path].filter(Boolean).join('/')
  const helperPlace = push.helperSource && t(`source.${push.helperSource}`)
  const findings = s.findings.filter((f) => f !== 'PUSH_UNIDENTIFIED')
  return {
    title: t('details.title'),
    blocks: [
      { heading: t('details.commit') },
      statusRow(t('details.author'), person(author) || t('author.missing')),
      statusRow(t('details.source'), author.included ? t('source.included', { source }) : source),
      ...(author.nameSource === author.source
        ? []
        : [statusRow(t('details.nameSource'), t(`source.${author.nameSource}`))]),
      ...(s.committer ? [statusRow(t('details.committer'), person(s.committer))] : []),
      GAP,
      { heading: t('details.push') },
      ...(place
        ? [
            statusRow(t('details.destination'), place, {
              text: [push.remote, push.transport].filter(Boolean).join(', '),
            }),
          ]
        : []),
      pushRow(t('details.account'), s, t),
      ...(push.credentialHelper
        ? [statusRow(t('details.helper'), t(`helper.${push.credentialHelper}`))]
        : []),
      ...(helperPlace
        ? [
            statusRow(
              t('details.helperSource'),
              push.helperPerUrl
                ? t('details.perUrl', { source: helperPlace, host: push.host ?? '' })
                : helperPlace,
            ),
          ]
        : []),
      ...certainty(s, t),
      GAP,
      { heading: t('label.gh') },
      ghRow(t('details.account'), s, t),
      ...(gh.savedUser && !same(gh.savedUser, gh.user)
        ? [statusRow(t('details.savedGh'), gh.savedUser)]
        : []),
      ...(findings.length ? [GAP] : []),
      ...findings.map((f) => findingMessage(f, s, t)),
    ],
    actions: [item('refresh', t), item('back', t)],
    keys: 'keys.inner',
  }
}

/**
 * One row per account, those that can write first. An account without access is a warning
 * only when it is the one that will push, or when no other can.
 */
function accountList(accounts: AccountAccess[], expected: string | undefined, t: Translate) {
  const writable = accounts.some((a) => a.state === 'write')
  const symbol = ({ login, state }: AccountAccess) =>
    STATE_SYMBOL[state] === 'warning' && writable && !same(login, expected)
      ? 'info'
      : STATE_SYMBOL[state]
  return accounts
    .toSorted((a, b) => Number(b.state === 'write') - Number(a.state === 'write'))
    .map((account): Block => ({
      symbol: symbol(account),
      label: account.login ?? t('access.envAccount'),
      value: stateText(account, t),
      note: account.active ? { text: t('access.active') } : undefined,
    }))
}

/** Whose credential Git really has, which the permissions above do not prove. */
function gitAccount({ git }: GithubCheck, expected: string | null, t: Translate): Block[] {
  if (!git) return []
  if (!git.login) return [statusMessage('warning', t('access.gitNone'))]
  return expected && !same(git.login, expected)
    ? [statusMessage('warning', t('access.gitOther', { git: git.login, push: expected }))]
    : [statusMessage('success', t('access.gitSame', { user: git.login }))]
}

function access(
  s: Status | null,
  check: GithubCheck | null,
  expected: string | null,
  t: Translate,
): View {
  const path = s && githubPath(s.push)
  const title = path ? t('access.title', { path }) : t('access.sessions')
  if (!check)
    return {
      title,
      blocks: [statusMessage('info', t('loading.github'))],
      actions: [{ id: 'back', label: t('action.cancel') }],
      keys: 'keys.cancel',
      busy: true,
    }
  const useful = check.accounts.some((a) => a.state === 'write' || a.state === 'session')
  const actions = useful
    ? [item('back', t), item('recheck', t)]
    : [item('recheck', t), item('back', t)]
  if (check.status !== 'done')
    return emptyState(title, t(`advice.${check.status}`), actions, 'keys.inner')
  return {
    title,
    blocks: [
      ...accountList(check.accounts, s?.push.account?.login, t),
      GAP,
      ...gitAccount(check, expected, t),
      s ? advice(s, check, t) : statusMessage('info', t('advice.noProject')),
      ...(check.branch
        ? [
            check.branch === 'restricted'
              ? statusMessage('warning', t('branch.restricted', { branch: s?.branch ?? '' }))
              : statusMessage('info', t(`branch.${check.branch}`, { branch: s?.branch ?? '' })),
          ]
        : check.accounts.some((a) => a.state === 'write')
          ? [statusMessage('info', t('branch.open'))]
          : []),
      ...(check.partial ? [statusMessage('info', t('advice.partial'))] : []),
    ],
    actions,
    keys: 'keys.inner',
  }
}

function help(t: Translate): View {
  const terms = ['profile', 'author', 'gh', 'push', 'access'] as const
  return {
    title: t('help.title'),
    blocks: [
      ...terms.flatMap((term): Block[] => [
        { heading: t(`label.${term}`) },
        { text: t(`help.${term}`), muted: true },
      ]),
      GAP,
      { text: t('help.independent') },
      { text: t('help.readonly') },
    ],
    actions: [item('back', t)],
    keys: 'keys.inner',
  }
}

export function viewOf(page: BasicPage, data: ViewData, t: Translate) {
  const { inspection, check } = data
  if (page === 'help') return help(t)
  if (!inspection.ok)
    return page === 'access'
      ? access(null, check, null, t)
      : homeWithoutProject(inspection.error, data, t)
  const status = check ? withGithub(inspection.status, check) : inspection.status
  if (page === 'access') return access(status, check, pushLogin(data), t)
  return page === 'details' ? details(status, t) : home(status, data, t)
}

export const lineText = (line: Line) => line.map((s) => s.text).join('')

export const wrap = (text: string, width: number) =>
  wrapAnsi(text, Math.max(1, width), { hard: true, trim: true }).split('\n')

export const TONES: Record<Symbol, Tone> = {
  success: 'success',
  warning: 'warning',
  error: 'error',
  info: 'muted',
  unknown: 'muted',
}

/** Wraps to the width without cutting values. Labels align only when there is room. */
export function layout(blocks: Block[], width: number, theme: Theme): Line[] {
  const mark = (symbol: Symbol): Span => ({
    text: theme.symbols[symbol] + ' ',
    tone: TONES[symbol],
  })
  const labels = blocks.map((b) => ('label' in b ? stringWidth(b.label) + (b.symbol ? 2 : 0) : 0))
  const column = Math.max(0, ...labels) + 2

  const valued = (block: Extract<Block, { label: string }>, room: number): Line[] => {
    const { badge, note } = block
    const value = block.value === undefined ? undefined : theme.text(block.value)
    if (!badge) return content(value, note, room)
    const [first = [], ...rest] = content(value, note, room - 2)
    const dot: Line = [{ text: theme.symbols.badge + ' ', tone: badge }]
    return [
      [...dot, ...first.map((span, i) => (i ? span : { ...span, bold: true }))],
      ...rest.map((line): Line => [{ text: '  ' }, ...line]),
    ]
  }

  /** Value and note share the line when they fit; otherwise the note goes below. */
  const content = (value: string | undefined, note: Note | undefined, room: number): Line[] => {
    const values = value === undefined ? [] : wrap(value, room).map((text): Line => [{ text }])
    if (!note) return values
    const lead = note.symbol ? [mark(note.symbol)] : []
    const inline: Line = [...lead, { text: note.text, tone: note.symbol ? undefined : 'muted' }]
    const end = values.at(-1)
    if (end && stringWidth(lineText(end)) + 2 + stringWidth(lineText(inline)) <= room)
      return [...values.slice(0, -1), [...end, { text: '  ' }, ...inline]]
    return [
      ...values,
      ...wrap(note.text, room - lead.length * 2).map((text, i): Line => [
        ...(i ? lead.map(() => ({ text: '  ' })) : lead),
        { text, tone: note.symbol ? undefined : 'muted' },
      ]),
    ]
  }

  return blocks.flatMap((block): Line[] => {
    if ('heading' in block) return wrap(block.heading, width).map((text) => [{ text, bold: true }])
    if ('text' in block) {
      const { symbol } = block
      const tone = block.tone ?? (block.muted ? 'muted' : undefined)
      const lines = wrap(theme.text(block.text), width - (symbol ? 2 : 0))
      return lines.map((text, i) => [
        ...(symbol ? [i ? { text: '  ' } : mark(symbol)] : []),
        { text, tone },
      ])
    }
    // With a symbol the label is the subject (an account), so it keeps the normal color.
    const tone: Tone | undefined = block.symbol ? undefined : 'muted'
    const lead = block.symbol ? [mark(block.symbol)] : []
    if (width < COMPACT_BELOW)
      return [
        ...wrap(block.label, width - lead.length * 2).map((text, i): Line => [
          ...(i ? lead.map(() => ({ text: '  ' })) : lead),
          { text, tone },
        ]),
        ...valued(block, width - 2).map((l): Line => [{ text: '  ' }, ...l]),
      ]
    const used = stringWidth(block.label) + lead.length * 2
    return valued(block, width - column).map((line, i) =>
      i
        ? [{ text: ' '.repeat(column) }, ...line]
        : [...lead, { text: block.label + ' '.repeat(column - used), tone }, ...line],
    )
  })
}

export const pageLines = (view: View, width: number, theme: Theme): Line[] => [
  ...layout([{ heading: view.title }], width, theme),
  [],
  ...layout(view.blocks, width, theme),
]
