import type { Committed, Prepared } from '../app/change.js'
import type { Ident } from '../core/identity.js'
import { ACCOUNT_KEYS, helperLogin } from '../core/auth.js'
import type { Change, Plan } from '../core/plan.js'
import {
  checkField,
  COLORS,
  FIELDS,
  profileState,
  type Field,
  type Profile,
} from '../core/profile.js'
import type { Translate } from '../i18n/index.js'
import { doctorView } from './doctor.js'
import { terminalView, type TerminalState } from './terminal-views.js'
import type { Editing, Services, Step } from './session.js'
import {
  accessRow,
  cancel,
  GAP,
  ghRow,
  inner,
  item,
  loading,
  person,
  pushLogin,
  pushRow,
  selectedId,
  statusMessage,
  statusRow,
  viewOf,
  type Block,
  type MenuItem,
  type View,
  type ViewData,
} from './view.js'

/** Screens about profiles and changes. Like view.ts: what to say, not how to draw it. */

export interface Context {
  data: ViewData
  editing: Editing | null
  folders: Services['folders']
  writing: boolean
  terminal: TerminalState | null
}

/** Pages of the assistant in order. Known data is not asked again; the summary can change it. */
export function wizardPages({ method, values }: Editing): ('account' | 'color' | Field)[] {
  if (method === 'manual') return ['name', 'authorName', 'email', 'github', 'color']
  const missing = (['authorName', 'email'] as const).filter((f) => !checkField(f, values[f], []).ok)
  return method === 'account'
    ? ['account', 'name', ...missing.filter((f) => f !== 'email'), 'email']
    : ['name', ...missing, 'github']
}

const profilesOf = (data: ViewData) => (data.library?.ok ? data.library.profiles : [])

/** What is known about the profile here. Never more than what name and email prove. */
function stateNote(profile: Profile, data: ViewData, t: Translate) {
  if (!data.inspection.ok) return undefined
  const { author } = data.inspection.status
  const state = profileState(profile, author, selectedId(data), pushLogin(data))
  return state ? t(`profile.${state}`) : undefined
}

/** The account may have been removed from gh. Said only after a complete list was read. */
function accountText({ github }: Profile, { accounts }: ViewData, t: Translate) {
  if (!github) return t('profile.noAccount')
  const known = accounts?.logins.some((l) => l.toLowerCase() === github.username.toLowerCase())
  return accounts?.complete && !known
    ? t('profile.lostAccount', { user: github.username })
    : github.username
}

const profileItems = (verb: 'profile' | 'review', data: ViewData, t: Translate): MenuItem[] =>
  profilesOf(data).map((p) => ({
    id: `${verb}:${p.id}`,
    label: p.name,
    badge: p.color,
    hint: stateNote(p, data, t),
    detail: `${p.email}  ${accountText(p, data, t)}`,
  }))

function profiles(verb: 'profile' | 'review', data: ViewData, t: Translate): View {
  const items = profileItems(verb, data, t)
  return inner(
    t(verb === 'profile' ? 'profiles.title' : 'use.title'),
    items.length ? [] : [statusMessage('info', t('profiles.empty'))],
    [
      ...items,
      { id: 'add', label: t(items.length ? 'action.add' : 'action.addFirst') },
      item('back', t),
    ],
  )
}

function profile(p: Profile, data: ViewData, t: Translate): View {
  const note = stateNote(p, data, t)
  return inner(
    t('profile.title'),
    [
      { ...statusRow(t('field.name'), p.name, note ? { text: note } : undefined), badge: p.color },
      statusRow(t('field.authorName'), p.authorName),
      statusRow(t('field.email'), p.email),
      statusRow(t('field.github'), accountText(p, data, t)),
    ],
    [
      ...(data.inspection.ok ? [{ id: `review:${p.id}`, label: t('action.useHere') }] : []),
      item('edit', t),
      item('delete', t),
      item('back', t),
    ],
  )
}

const confirmDelete = (p: Profile, t: Translate): View =>
  inner(
    t('delete.title', { name: p.name }),
    [statusMessage('info', t('delete.keeps')), statusMessage('warning', t('delete.final'))],
    [cancel(t), { id: 'remove', label: t('action.remove') }],
  )

function method({ identity }: ViewData, t: Translate): View {
  const git = identity?.name || identity?.email
  return inner(
    t('method.title'),
    [{ text: t('method.text'), muted: true }],
    [
      { id: 'method:account', label: t('method.account'), hint: t('action.network') },
      ...(git
        ? [{ id: 'method:import', label: t('method.import'), hint: identity.email ?? '' }]
        : []),
      { id: 'method:manual', label: t('method.manual') },
      item('back', t),
    ],
  )
}

function progress(step: Step, editing: Editing | null, t: Translate): Block[] {
  if (!editing || step.single || editing.base) return []
  const pages = wizardPages(editing)
  const index = pages.findIndex(
    (p) =>
      p === (step.page === 'field' ? step.field : step.page === 'emails' ? 'email' : step.page),
  )
  const params = { step: String(index + 1), total: String(pages.length + 1) }
  return [{ text: t('wizard.progress', params), muted: true }, GAP]
}

function account(step: Step, { data, editing }: Context, t: Translate): View {
  const title = t('account.title')
  const { accounts } = data
  if (!accounts)
    return {
      ...inner(title, [statusMessage('info', t('loading.github'))], [cancel(t)]),
      keys: 'keys.cancel',
      busy: true,
    }
  const manual = { id: 'method:manual', label: t('method.manual') }
  if (!accounts.logins.length)
    return inner(
      title,
      [statusMessage('info', t(accounts.complete ? 'account.none' : 'account.failed'))],
      [{ id: 'accounts', label: t('action.retry') }, manual, item('back', t)],
    )
  return inner(
    title,
    [...progress(step, editing, t), { text: t('account.text'), muted: true }],
    [
      ...accounts.logins.map((login) => {
        const names = profilesOf(data)
          .filter((p) => p.github?.username.toLowerCase() === login.toLowerCase())
          .map((p) => p.name)
        const notes = [
          login === accounts.active && t('access.active'),
          names.length > 0 && t('account.profiles', { names: names.join(', ') }),
        ]
        return {
          id: `account:${login}`,
          label: login,
          hint: notes.filter(Boolean).join(', ') || undefined,
        }
      }),
      item('back', t),
    ],
  )
}

/** The addresses that can be offered, always with who says they are valid. */
function emails(step: Step, { data, editing }: Context, t: Translate): View {
  const title = t('field.email')
  const found = editing?.emails
  const user = editing?.values.github ?? ''
  if (found === 'reading')
    return {
      ...inner(title, [statusMessage('info', t('loading.github'))], [cancel(t)]),
      keys: 'keys.cancel',
      busy: true,
    }
  const list = found?.emails ?? []
  const git = data.identity?.email
  const useGit = git && checkField('email', git, []).ok && !list.some((e) => e.email === git)
  const failed = found && (found.status !== 'done' || !list.length)
  return inner(
    title,
    [
      ...progress(step, editing, t),
      { text: t('emails.text'), muted: true },
      ...(failed
        ? [statusMessage('info', t(`emails.${found.status === 'done' ? 'none' : found.status}`))]
        : []),
    ],
    [
      ...(found?.status === 'done'
        ? []
        : [{ id: 'emails', label: t('emails.find', { user }), hint: t('action.network') }]),
      ...list.map(({ email, kind }) => ({
        id: `email:${email}`,
        label: email,
        hint: t(`emails.${kind}`),
      })),
      ...(useGit ? [{ id: `email:${git}`, label: git, hint: t('emails.git') }] : []),
      { id: 'other', label: t('emails.other') },
      item('back', t),
    ],
  )
}

function typo({ text = '' }: Step, editing: Editing | null, t: Translate): View {
  const email = editing?.values.email ?? ''
  return inner(
    t('typo.title', { domain: text.slice(text.lastIndexOf('@') + 1) }),
    [{ text: t('typo.text'), muted: true }],
    [
      { id: 'typo:fix', label: t('typo.fix', { email: text }) },
      { id: 'typo:keep', label: t('typo.keep', { email }) },
      item('back', t),
    ],
  )
}

function field(step: Step, { data, editing }: Context, t: Translate): View {
  const name = step.field ?? 'name'
  const { identity, inspection } = data
  const suggestions = {
    name: (editing?.method === 'account' && editing.values.github) || null,
    authorName: identity?.name,
    email: identity?.email,
    github: inspection.ok ? inspection.status.gh.savedUser : null,
  }
  const suggestion = suggestions[name]
  const login = editing?.values.github ?? ''
  return {
    title: t(`field.${name}`),
    blocks: [
      ...progress(step, editing, t),
      { text: t(`hint.${name}`), muted: true },
      ...(suggestion && suggestion !== step.text
        ? [
            statusMessage(
              'info',
              t(name === 'email' && login ? 'hint.suggestedEmail' : 'hint.suggested', {
                value: suggestion,
                user: login,
              }),
            ),
          ]
        : []),
    ],
    actions: [],
    field: {
      value: step.text ?? '',
      suggestion: suggestion ?? null,
      optional: name === 'github',
      error: step.error && t(`invalid.${step.error}`),
    },
    keys: suggestion ? 'keys.fieldSuggested' : 'keys.field',
  }
}

const color = (step: Step, { editing }: Context, t: Translate): View => ({
  ...inner(
    t('color.title'),
    [...progress(step, editing, t), { text: t('color.text'), muted: true }],
    COLORS.map((c) => ({ id: `color:${c}`, label: t(`color.${c}`), badge: c })),
  ),
  focus: `color:${editing?.values.color ?? 'violet'}`,
})

function draft({ values, base }: Editing, t: Translate): View {
  return inner(
    t(base ? 'draft.edit' : 'draft.title'),
    [{ text: t('draft.text'), muted: true }],
    [
      item('save', t),
      ...FIELDS.map((f) => ({
        id: `field:${f}`,
        label: t(`field.${f}`),
        value: values[f] || t('profile.noAccount'),
      })),
      {
        id: 'field:color',
        label: t('field.color'),
        value: t(`color.${values.color}`),
        badge: values.color,
      },
      cancel(t),
    ],
  )
}

const saved = (p: Profile, { inspection }: ViewData, t: Translate): View =>
  inner(
    t('saved.title'),
    [
      { ...statusRow(t('label.profile'), p.name), badge: p.color },
      GAP,
      statusMessage('success', t('saved.text')),
    ],
    [
      ...(inspection.ok ? [{ id: `review:${p.id}`, label: t('action.applyHere') }] : []),
      item('home', t),
    ],
  )

const personLines = ({ from, to, changes }: Plan, t: Translate): Block[] =>
  changes.flatMap(({ key }) => {
    const part = key === 'user.name' ? 'name' : key === 'user.email' ? 'email' : null
    if (!part) return []
    const show = (ident: Ident) => ident[part] || t('review.unset')
    return [statusRow(t(`review.${part}`), `${show(from)} → ${show(to)}`)]
  })

function accountLines({ kind, account }: Plan, t: Translate): Block[] {
  if (!account) return []
  const show = (login: string | null) => login ?? t('review.byConfig')
  return [
    statusRow(t('label.push'), `${show(account.from)} → ${show(account.to)}`),
    ...(kind === 'apply' ? [statusRow(t('details.helper'), t(`helper.${account.method}`))] : []),
  ]
}

const LABELS = {
  'user.name': 'review.name',
  'user.email': 'review.email',
  [ACCOUNT_KEYS.helper]: 'details.helper',
  [ACCOUNT_KEYS.username]: 'label.push',
} as const

/** Values of a setting. A manager is described: its command is never shown. */
function valuesText(key: Change['key'], values: string[], t: Translate): string {
  if (!values.length) return t('recover.inherited')
  if (key !== ACCOUNT_KEYS.helper) return values.join(', ')
  return values
    .filter((v) => v !== '')
    .map((value) => {
      const user = helperLogin(value)
      return user ? t('technical.gh', { user }) : t('technical.manager')
    })
    .concat(values[0] === '' ? t('technical.reset') : [])
    .join('; ')
}

const technical = ({ prepared }: Step, t: Translate): View =>
  inner(
    t('technical.title'),
    [
      { text: t('technical.text'), muted: true },
      ...(prepared?.status === 'ready' ? prepared.plan.changes : []).flatMap(
        ({ key, before, after }): Block[] => [
          GAP,
          { heading: key },
          statusRow(t('technical.before'), valuesText(key, before, t)),
          statusRow(t('technical.after'), valuesText(key, after, t)),
        ],
      ),
    ],
    [item('back', t)],
  )

/** Why nothing can be written, and what to do about it. */
function obstacle(prepared: Prepared, t: Translate): { text: string; actions: MenuItem[] } | null {
  switch (prepared.status) {
    case 'ready':
      return null
    case 'same':
    case 'none':
    case 'conflict':
      return { text: t(`prepared.${prepared.status}`), actions: [] }
    case 'blocked':
      return {
        text: t(`block.${prepared.block}`),
        actions: prepared.block === 'PENDING' ? [item('recover', t)] : [],
      }
    case 'failed':
      return prepared.error === 'DAMAGED'
        ? { text: t('history.damaged'), actions: [item('recover', t)] }
        : {
            text: failureText(prepared.error, t),
            actions: [{ id: 'again', label: t('action.retry') }],
          }
  }
}

function failureText(error: Extract<Prepared, { status: 'failed' }>['error'], t: Translate) {
  switch (error) {
    case 'DAMAGED':
    case 'NEWER':
    case 'PERMISSION':
    case 'BUSY':
    case 'STORAGE':
      return t(`store.${error}`)
    default:
      return t(`error.${error}`)
  }
}

/** Which half of the profile to use. Only what can be done here is offered. */
function parts({ options, profileId }: Step, data: ViewData, t: Translate): View {
  const target = profilesOf(data).find((p) => p.id === profileId)
  const title = t('parts.title', { name: target?.name ?? '' })
  if (!options) return loading(title, t)
  const { author, account, both } = options
  const isReady = (p: Prepared) => p.status === 'ready'
  if (author.status === 'same' && account.status === 'same')
    return inner(title, [statusMessage('success', t('prepared.same'))], [item('back', t)])

  // One entry per reason: a linked folder, for example, stops both halves.
  const problems = [author, account].filter((p) => !isReady(p) && p.status !== 'same')
  const obstacles = problems.flatMap((p) => obstacle(p, t) ?? [])
  const messages = [...new Set(obstacles.map((o) => o.text))].map((text) =>
    statusMessage(isReady(author) || isReady(account) ? 'info' : 'warning', text),
  )
  // With one half already in place, the other one completes the profile.
  const single = author.status !== 'same' && account.status !== 'same'
  // The name of each option says what will really change.
  const rest =
    author.status === 'same' ? 'onlyAccount' : account.status === 'same' ? 'onlyAuthor' : 'both'
  const actions: MenuItem[] = [
    ...(isReady(both) ? [{ id: 'part:both', label: t(`parts.${rest}`) }] : []),
    ...(isReady(author) && (single || !isReady(both))
      ? [{ id: 'part:author', label: t('parts.author') }]
      : []),
    ...(isReady(account) && (single || !isReady(both))
      ? [{ id: 'part:account', label: t('parts.account') }]
      : []),
  ]
  const extra = new Map(obstacles.flatMap((o) => o.actions).map((a) => [a.id, a]))
  return inner(
    title,
    [
      ...(author.status === 'same' ? [statusMessage('success', t('parts.sameAuthor'))] : []),
      ...(account.status === 'same'
        ? [
            statusMessage(
              'success',
              t('parts.sameAccount', { user: target?.github?.username ?? '' }),
            ),
          ]
        : []),
      ...messages,
    ],
    [...actions, ...extra.values(), cancel(t)],
  )
}

function review(step: Step, { data }: Context, t: Translate): View {
  const undo = step.page === 'undo'
  const target = profilesOf(data).find((p) => p.id === step.profileId)
  const half = target?.github && step.parts !== 'both' ? (step.parts ?? 'author') : null
  const name = target?.name ?? ''
  const { prepared } = step
  // The other half may be in place already. The title only promises what will change.
  const changes = !half && target?.github && prepared?.status === 'ready' ? prepared.plan : null
  const only = !changes?.account
    ? changes && 'author'
    : personLines(changes, t).length
      ? null
      : 'account'
  const part = half ?? only
  const title = undo ? t('undo.title') : t(part ? `review.title.${part}` : 'review.title', { name })
  if (!prepared) return loading(title, t)
  const problem = obstacle(prepared, t)
  if (problem || prepared.status !== 'ready' || !data.inspection.ok) {
    const calm = prepared.status === 'same' || prepared.status === 'none'
    const forget = undo && prepared.status === 'conflict' ? [item('forget', t)] : []
    return inner(
      title,
      [statusMessage(calm ? 'success' : 'warning', problem?.text ?? '')],
      [item('back', t), ...(problem?.actions ?? []), ...forget],
    )
  }
  const { status } = data.inspection
  const { plan } = prepared
  const { account } = plan
  const pushAccount = status.push.account
  const people = personLines(plan, t)
  const wanted = undo || account ? undefined : target?.github?.username
  const differs = wanted && pushAccount && wanted.toLowerCase() !== pushAccount.login.toLowerCase()
  const info = (text: string) => statusMessage('info', text)
  return inner(
    title,
    [
      statusRow(t('review.repository'), status.repository),
      ...(target ? [{ ...statusRow(t('label.profile'), target.name), badge: target.color }] : []),
      ...people,
      ...accountLines(plan, t),
      GAP,
      { heading: t('review.unchanged') },
      ...(people.length ? [] : [statusRow(t('label.author'), person(status.author))]),
      ...(account ? [] : [pushRow(t('label.push'), status, t)]),
      statusRow(t('review.global'), t('review.globalText')),
      ghRow(t('label.gh'), status, t),
      GAP,
      ...(differs
        ? [info(t('review.otherAccount', { push: pushAccount.login, user: wanted }))]
        : []),
      ...(account?.replaces && pushAccount?.basis === 'helper'
        ? [info(t('review.replaces', { user: pushAccount.login }))]
        : []),
      ...(!undo && account?.method === 'gh_account' ? [info(t('review.viaGh'))] : []),
      ...(account?.otherRemotes.length
        ? [info(t('review.otherRemotes', { remotes: account.otherRemotes.join(', ') }))]
        : []),
      info(
        t(!account ? 'review.scope' : people.length ? 'review.scopeBoth' : 'review.scopeAccount'),
      ),
    ],
    [
      cancel(t),
      { id: 'commit', label: t(undo ? 'action.undoNow' : 'action.apply') },
      item('technical', t),
    ],
  )
}

function result({ outcome }: Step, { data }: Context, t: Translate): View {
  const status: Committed = outcome?.result ?? { status: 'failed', error: 'UNEXPECTED' }
  const of = outcome?.of ?? 'apply'
  const plan = outcome?.plan
  const inspection = data.inspection.ok ? data.inspection.status : null
  if (status.status === 'done') {
    const target = profilesOf(data).find((p) => p.id === plan?.profileId)
    // Half a profile is never announced as the whole one.
    const half = of === 'apply' && plan && target?.github && plan.parts !== 'both'
    return inner(
      t(half ? `result.${plan.parts as 'author' | 'account'}` : `result.${of}`),
      [
        ...(inspection
          ? [
              statusRow(t('field.authorName'), inspection.author.name ?? t('review.unset')),
              statusRow(t('field.email'), inspection.author.email ?? t('review.unset')),
              pushRow(t('label.push'), inspection, t),
              ...accessRow(inspection, data.check, t),
              GAP,
            ]
          : []),
        statusMessage('success', t('result.verified')),
        ...(plan?.account && of === 'apply' && !data.check
          ? [statusMessage('info', t('result.notChecked'))]
          : []),
        { text: t('result.untouched'), muted: true },
      ],
      [
        item('home', t),
        ...(plan?.account && of === 'apply' ? [item('check', t)] : []),
        ...(of === 'apply' ? [item('undo', t)] : []),
        item('exit', t),
      ],
    )
  }
  const text =
    status.status === 'failed'
      ? `${failureText(status.error, t)} ${t('result.nothing')}`
      : t(`result.${status.status}`)
  return inner(
    t('result.title'),
    [statusMessage(status.status === 'incomplete' ? 'error' : 'warning', text)],
    [
      ...(status.status === 'incomplete' ? [item('recover', t)] : []),
      item('home', t),
      item('exit', t),
    ],
  )
}

function recover({ data, folders }: Context, t: Translate): View {
  const title = t('recover.title')
  const { clone } = data
  if (clone && !clone.ok && clone.error === 'DAMAGED')
    return inner(
      title,
      [
        statusMessage('warning', t('history.damaged')),
        { text: t('history.aside', { folder: folders.state }), muted: true },
      ],
      [item('back', t), { id: 'cloneAside', label: t('action.aside') }],
    )
  const pending = clone?.ok ? clone.pending : null
  if (!pending)
    return inner(title, [statusMessage('success', t('recover.none'))], [item('back', t)])
  return inner(
    title,
    [
      statusMessage('warning', t('recover.text')),
      GAP,
      ...pending.changes.map(({ key, before }) =>
        statusRow(t(LABELS[key]), valuesText(key, before, t)),
      ),
      GAP,
      { text: t('recover.respect'), muted: true },
    ],
    [item('restore', t), item('dismiss', t), item('back', t)],
  )
}

function library({ data, folders }: Context, t: Translate): View {
  const error = data.library && !data.library.ok ? data.library.error : null
  if (!error)
    return inner(
      t('library.title'),
      [statusMessage('success', t('library.fine'))],
      [item('back', t)],
    )
  return inner(
    t('library.title'),
    [
      statusMessage(
        'warning',
        t(`store.${error === 'INVALID' || error === 'CONFLICT' ? 'STORAGE' : error}`),
      ),
      statusRow(t('settings.profiles'), folders.config),
      ...(error === 'DAMAGED' ? [GAP, { text: t('library.aside'), muted: true }] : []),
    ],
    [
      item('refresh', t),
      ...(error === 'DAMAGED' ? [{ id: 'libraryAside', label: t('action.aside') }] : []),
      item('back', t),
    ],
  )
}

function settings({ data, folders }: Context, t: Translate): View {
  const current = data.library?.ok ? data.library.language : null
  const option = (id: 'auto' | 'es' | 'en'): MenuItem => ({
    id: `lang:${id}`,
    label: id === 'es' ? 'Español' : id === 'en' ? 'English' : t('settings.auto'),
    hint: id === (current ?? 'auto') ? t('settings.current') : undefined,
  })
  return inner(
    t('settings.title'),
    [
      statusRow(t('settings.profiles'), folders.config),
      statusRow(t('settings.history'), folders.state),
      { text: t('settings.privacy'), muted: true },
      GAP,
      { heading: t('settings.language') },
    ],
    [option('auto'), option('es'), option('en'), item('terminal', t), item('back', t)],
  )
}

export function stepView(step: Step, context: Context, t: Translate): View {
  const { data, editing, writing } = context
  const view = pageView(step, context, t)
  if (writing)
    return {
      title: view.title,
      blocks: [statusMessage('info', t('loading.writing'))],
      actions: [],
      keys: 'keys.writing',
      busy: true,
    }
  return view

  function pageView(step: Step, context: Context, t: Translate): View {
    const target = profilesOf(data).find((p) => p.id === step.profileId)
    const missing = () => profiles('profile', data, t)
    switch (step.page) {
      case 'home':
      case 'details':
      case 'access':
      case 'help':
        return viewOf(step.page, data, t)
      case 'profiles':
        return profiles('profile', data, t)
      case 'use':
        return profiles('review', data, t)
      case 'profile':
        return target ? profile(target, data, t) : missing()
      case 'delete':
        return target ? confirmDelete(target, t) : missing()
      case 'saved':
        return target ? saved(target, data, t) : missing()
      case 'method':
        return method(data, t)
      case 'account':
        return account(step, context, t)
      case 'field':
        return field(step, context, t)
      case 'color':
        return color(step, context, t)
      case 'draft':
        return editing ? draft(editing, t) : missing()
      case 'review':
      case 'undo':
        return review(step, context, t)
      case 'result':
        return result(step, context, t)
      case 'recover':
        return recover(context, t)
      case 'library':
        return library(context, t)
      case 'settings':
        return settings(context, t)
      case 'parts':
        return parts(step, data, t)
      case 'technical':
        return technical(step, t)
      case 'emails':
        return emails(step, context, t)
      case 'typo':
        return typo(step, editing, t)
      case 'doctor':
        return step.diagnosis ? doctorView(data, step.diagnosis, t) : loading(t('doctor.title'), t)
      default:
        return context.terminal
          ? terminalView(step.page, step, context.terminal, t)
          : loading(t('term.title'), t)
    }
  }
}
