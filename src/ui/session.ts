import type { Accounts, EmailAnswer } from '../adapters/gh.js'
import type { Changes, Committed, Options, Prepared } from '../app/change.js'
import type { Diagnosis } from '../app/diagnose.js'
import type { Profiles } from '../app/profiles.js'
import type {
  InstallPlan,
  Removed,
  ShellCheck,
  TerminalError,
  TerminalService,
} from '../app/terminal.js'
import type { Engine } from '../adapters/shell/detect.js'
import { SHELLS, type Shell } from '../adapters/shell/hooks.js'
import {
  COLOR_MODES,
  DEFAULT_PREFERENCES,
  PLACEMENTS,
  STYLES,
  SYMBOL_SETS,
  type Preferences,
} from '../core/indicator.js'
import type { GithubCheck, Ident, Status } from '../core/identity.js'
import type { Parts, Plan } from '../core/plan.js'
import {
  checkField,
  COLORS,
  FIELDS,
  suggestEmail,
  type Draft,
  type Field,
  type FieldError,
  type Profile,
} from '../core/profile.js'
import type { Lang, Translate } from '../i18n/index.js'
import { stepView, wizardPages } from './profile-views.js'
import { readTerminalState, type TerminalState } from './terminal-views.js'
import {
  FAILED_CHECK,
  TERMINAL_PAGES,
  type Note,
  type Page,
  type View,
  type ViewData,
} from './view.js'

/** What the interface needs from the rest of the program. */
export interface Services {
  inspect: (signal: AbortSignal) => Promise<ViewData['inspection']>
  /** null: there is no project, so only the accounts are checked. */
  check: (status: Status | null, signal: AbortSignal) => Promise<GithubCheck>
  accounts: (signal: AbortSignal) => Promise<Accounts>
  /** Addresses of one account. Uses the network. */
  emails: (login: string, signal: AbortSignal) => Promise<EmailAnswer>
  diagnose: () => Promise<Diagnosis>
  identity: (signal: AbortSignal) => Promise<Ident>
  profiles: Profiles
  changes: Changes
  terminal: TerminalService
  /** Whether this terminal draws typography, for the preview of the indicator. */
  unicode: boolean
  /** Where the files are, ready to be shown. */
  folders: { config: string; state: string }
}

export type Method = 'account' | 'import' | 'manual'

export interface Step {
  page: Page
  /** Kept by action, not index, so it survives menus that change with the size. */
  focus?: string | null
  part?: number
  profileId?: string
  field?: Field
  /** Changing one value from the summary instead of going through the assistant. */
  single?: boolean
  text?: string
  error?: FieldError | undefined
  /** undefined while it is being prepared. */
  prepared?: Prepared | undefined
  outcome?: { of: 'apply' | 'undo' | 'recover'; result: Committed; plan?: Plan | undefined }
  /** Part of the identity being changed, and what each one would do. */
  parts?: Parts
  options?: Options
  diagnosis?: Diagnosis | undefined
  /** Assistant of the terminal integration: what was chosen so far. */
  setup?: { shell: Shell; file?: string | undefined; change: Partial<Preferences> }
  plan?: { ok: true; plan: InstallPlan } | { ok: false; error: TerminalError } | undefined
  engine?: Engine | null
  /** Look being tried in the preview, not saved yet. */
  look?: Preferences
  checks?: ShellCheck[] | undefined
  /** What uninstalling took out. */
  removed?: { shell: Shell; files: Removed[] }
}

export interface Editing {
  method: Method
  values: Draft
  base?: Profile
  /** Only while the profile is being created. `reading` while GitHub is being asked. */
  emails?: EmailAnswer | 'reading' | undefined
  /** An unusual address the person decided to keep. */
  kept?: string
}

export interface SessionOptions {
  /** Saved language, or null to follow the system. */
  translate: (saved: Lang | null) => Translate
  start?: Step
}

const after = <T>(options: readonly T[], now: T): T =>
  options[(options.indexOf(now) + 1) % options.length] ?? now

const CHECK_EXPIRES = 10 * 60_000
const SLOW_MS = 250

/** What a GitHub answer depends on. When any of it changes, the answer is dropped. */
const checkKey = (inspection: ViewData['inspection']) => {
  if (!inspection.ok) return 'no project'
  const { repository, branch, push, gh } = inspection.status
  const { remote, transport, host, path, account, credentialHelper } = push
  return JSON.stringify([
    [repository, branch, remote, transport, host, path, account?.login],
    [account?.basis, credentialHelper],
    [gh.status, gh.savedUser],
  ])
}

/**
 * Screens, navigation and actions, without React or a terminal. The Ink interface and the
 * text mode both show `view()` and report back what the person chose or typed.
 */
export function createSession(services: Services, { translate, start }: SessionOptions) {
  let steps: Step[] = [start ?? { page: 'home' }]
  let data: ViewData | null = null
  let t = translate(null)
  let editing: Editing | null = null
  let terminal: TerminalState | null = null
  let notice: Note | null = null
  let slow = false
  let checkedAt = 0
  let running = new AbortController()
  /** Set while Git or the files are being written: nothing else may start. */
  let writing: AbortController | null = null
  let interrupted = false
  let failure = 0
  let version = 0
  let onExit: (code: number) => void = () => undefined
  const listeners = new Set<() => void>()

  const changed = () => {
    version++
    for (const listener of listeners) listener()
  }
  const step = (): Step => steps.at(-1) ?? { page: 'home' }
  const library = () => (data?.library?.ok ? data.library : null)
  const profileOf = (id: string | undefined) => library()?.profiles.find((p) => p.id === id)

  /** One reading at a time: starting or leaving aborts the previous one. */
  const begin = () => {
    running.abort()
    running = new AbortController()
    return running.signal
  }

  async function load() {
    const signal = begin()
    const timer = setTimeout(() => {
      slow = true
      changed()
    }, SLOW_MS)
    const failed = { ok: false, error: 'UNEXPECTED' } as const
    const [inspection, loaded, clone] = await Promise.all([
      services.inspect(signal).catch(() => failed),
      services.profiles.load().catch(() => ({ ok: false, error: 'STORAGE' }) as const),
      services.changes.read().catch(() => failed),
    ])
    const identity = inspection.ok
      ? inspection.status.author
      : await services.identity(signal).catch(() => ({ name: null, email: null }))
    clearTimeout(timer)
    if (signal.aborted) return false
    slow = false
    const keep = data?.check && checkKey(data.inspection) === checkKey(inspection)
    data = {
      inspection,
      library: loaded,
      clone: inspection.ok ? clone : null,
      identity,
      accounts: data?.accounts ?? null,
      check: keep ? (data?.check ?? null) : null,
    }
    if (loaded.ok) t = translate(loaded.language)
    changed()
    return true
  }

  /** The person asked for this: it is the only place that uses the network, with `accounts`. */
  async function query() {
    if (!data) return
    const signal = begin()
    data = { ...data, check: null }
    changed()
    const { inspection } = data
    const check = await services
      .check(inspection.ok ? inspection.status : null, signal)
      .catch(() => FAILED_CHECK)
    if (signal.aborted) return
    checkedAt = Date.now()
    const logins = check.accounts.flatMap((a) => a.login ?? [])
    const complete = check.status === 'done' && !check.partial
    const active = check.accounts.find((a) => a.active)?.login
    data = { ...data, check, accounts: complete ? { logins, active, complete } : data.accounts }
    step().focus = null
    changed()
  }

  async function findAccounts() {
    if (!data || data.accounts?.complete) return
    const signal = begin()
    data = { ...data, accounts: null }
    changed()
    const accounts = await services.accounts(signal).catch(() => ({ logins: [], complete: false }))
    if (signal.aborted) return
    data = { ...data, accounts }
    changed()
  }

  const push = (next: Step) => {
    steps = [...steps, next]
    changed()
  }
  /** Replaces a finished flow, so going back never returns to its middle. */
  const settle = (next: Step) => {
    steps = steps[0]?.page === 'home' ? [steps[0], next] : [next]
    changed()
  }

  /** Runs a write to its end. Ctrl+C asks it to stop and leaves when it has. */
  async function write<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
    const controller = new AbortController()
    writing = controller
    changed()
    try {
      return await task(controller.signal)
    } catch {
      return null
    } finally {
      writing = null
      if (interrupted) onExit(130)
      else changed()
    }
  }

  const storageError = (error: string) => {
    notice = { symbol: 'error', text: t(`store.${error}` as 'store.STORAGE') }
  }

  async function prepare() {
    const current = step()
    const profile = profileOf(current.profileId)
    const { changes } = services
    const failed: Prepared = { status: 'failed', error: 'UNEXPECTED' }
    if (current.page === 'parts') {
      const none: Options = { author: failed, account: failed, both: failed }
      current.options = profile ? await changes.options(profile).catch(() => none) : none
      changed()
      return
    }
    const task =
      current.page === 'undo'
        ? changes.prepareUndo()
        : profile && changes.prepare(profile, current.parts ?? 'author')
    const prepared = await (task ?? Promise.resolve(failed)).catch(() => failed)
    current.prepared = prepared
    failure = { conflict: 4, failed: 1, blocked: 1, ready: 0, same: 0, none: 0 }[prepared.status]
    changed()
  }

  async function finish(
    of: 'apply' | 'undo' | 'recover',
    task: (signal: AbortSignal) => Promise<Committed>,
    plan?: Plan,
  ) {
    const result = (await write(task)) ?? { status: 'failed', error: 'UNEXPECTED' }
    if (interrupted) return
    failure = result.status === 'done' ? 0 : result.status === 'conflict' ? 4 : 1
    await load()
    settle({ page: 'result', outcome: { of, result, plan } })
  }

  const openField = (field: Field, single = false) => {
    push({ page: 'field', field, single, text: editing?.values[field] ?? '' })
  }

  /** Next page of the assistant after the current one, or the summary. */
  const advance = () => {
    if (!editing) return
    if (step().single) {
      steps = steps.slice(0, -1)
      changed()
      return
    }
    const { page, field } = step()
    const pages = wizardPages(editing)
    const now = page === 'field' ? (field ?? 'name') : page === 'emails' ? 'email' : page
    const next = pages[pages.indexOf(now as Field) + 1]
    if (next === undefined) push({ page: 'draft' })
    else if (next === 'color' || next === 'account') push({ page: next })
    else if (next === 'email' && editing.method === 'account') push({ page: 'emails' })
    else openField(next)
  }

  /** Continues with an address, or asks first when its domain looks mistyped. */
  const setEmail = (value: string) => {
    if (!editing) return
    editing.values.email = value
    const meant = value === editing.kept ? null : suggestEmail(value)
    if (meant) push({ page: 'typo', text: meant })
    else advance()
  }

  async function findEmails() {
    if (!editing) return
    const mine = editing
    const signal = begin()
    mine.emails = 'reading'
    changed()
    const answer = await services
      .emails(mine.values.github, signal)
      .catch(() => ({ status: 'failed', emails: [] }) as const)
    if (signal.aborted) return
    mine.emails = { ...answer, emails: [...answer.emails] }
    step().focus = null
    changed()
  }

  async function diagnose() {
    const current = step()
    current.diagnosis = undefined
    changed()
    current.diagnosis = await services
      .diagnose()
      .catch(() => ({ versions: { git: null, gh: null }, scope: null, account: null }))
    changed()
  }

  async function loadTerminal() {
    terminal = await readTerminalState(services.terminal, services.unicode)
    changed()
  }

  async function terminalWrite(
    task: () => Promise<{ ok: true } | { ok: false; error: TerminalError }>,
    message: 'term.saved' | 'term.enabled' | 'term.disabled',
    leave: boolean,
  ) {
    const result = await write(task)
    if (interrupted) return
    await loadTerminal()
    if (result?.ok) {
      if (leave) steps = steps.slice(0, -1)
      if (!steps.length) steps = [{ page: 'terminal' }]
      notice = { symbol: 'success', text: t(message) }
    } else notice = { symbol: 'error', text: t(`term.error.${result?.error ?? 'STORAGE'}`) }
    failure = result?.ok ? 0 : 1
    changed()
  }

  /** Next question of the assistant. Where the text goes is asked only when an engine is seen. */
  async function review() {
    const { setup } = step()
    if (!setup) return
    push({ page: 'termReview', setup })
    const current = step()
    current.plan = await services.terminal.plan(setup.shell, setup.file)
    failure = current.plan.ok ? 0 : 1
    changed()
  }

  async function install() {
    const { plan, setup } = step()
    if (!plan?.ok || !setup) return
    const result = await write(() => services.terminal.install(plan.plan, setup.change))
    if (interrupted) return
    await loadTerminal()
    failure = result?.ok ? 0 : 1
    settle({
      page: 'termResult',
      setup,
      plan: result?.ok ? plan : { ok: false, error: result?.error ?? 'STORAGE' },
    })
  }

  async function uninstall(shell: Shell) {
    const result = await write(() => services.terminal.uninstall(shell))
    if (interrupted) return
    await loadTerminal()
    failure = result?.ok ? 0 : 1
    if (result?.ok) settle({ page: 'termRemoved', removed: { shell, files: result.removed } })
    else {
      notice = { symbol: 'error', text: t(`term.error.${result?.error ?? 'STORAGE'}`) }
      changed()
    }
  }

  async function checkTerminal() {
    const current = step()
    current.checks = undefined
    changed()
    current.checks = await services.terminal.check().catch(() => [])
    changed()
  }

  async function beginWizard(method: Method) {
    const git = data?.identity
    const known = (field: 'authorName' | 'email', value: string | null | undefined) =>
      value && checkField(field, value, []).ok ? value : ''
    const used = library()?.profiles.map((p) => p.color) ?? []
    editing = {
      method,
      values: {
        name: '',
        // The name rarely depends on the account. The email does, so it is only suggested.
        authorName: method === 'manual' ? '' : known('authorName', git?.name),
        email: method === 'import' ? known('email', git?.email) : '',
        github: '',
        color: COLORS.find((c) => !used.includes(c)) ?? 'violet',
      },
    }
    if (method !== 'account') {
      openField('name')
      return
    }
    push({ page: 'account' })
    await findAccounts()
  }

  async function save() {
    if (!editing) return
    // Going back may have left a value unchecked.
    const { values, base } = editing
    const wrong = FIELDS.find(
      (f) => !checkField(f, values[f], library()?.profiles ?? [], base?.id).ok,
    )
    if (wrong) {
      openField(wrong, true)
      submit(values[wrong])
      return
    }
    const result = await write(() => services.profiles.save(values, base))
    if (interrupted) return
    if (!result?.ok) {
      storageError(result?.error ?? 'STORAGE')
      changed()
      return
    }
    // Only the chosen address stays.
    editing.emails = undefined
    await load()
    const { id } = result.profile
    if (base) {
      steps = steps.slice(0, -1)
      notice = { symbol: 'success', text: t('notice.updated') }
      changed()
    } else settle({ page: 'saved', profileId: id })
  }

  async function remove() {
    const id = step().profileId
    if (id === undefined) return
    const result = await write(() => services.profiles.remove(id))
    if (interrupted) return
    if (result?.ok) {
      await load()
      steps = steps.filter((s) => s.profileId !== id)
      if (!steps.length) steps = [{ page: 'home' }]
      notice = { symbol: 'success', text: t('notice.deleted') }
    } else storageError(result?.error ?? 'STORAGE')
    changed()
  }

  /** Small writes that end where they began, or one step back. */
  async function simple(
    task: () => Promise<{ ok: true } | { ok: false; error: string }>,
    leave = true,
  ) {
    const result = await write(task)
    if (interrupted) return
    if (result?.ok) {
      await load()
      if (leave) steps = steps.length > 1 ? steps.slice(0, -1) : [{ page: 'home' }]
      notice = { symbol: 'success', text: t('notice.done') }
    } else storageError(result?.error ?? 'STORAGE')
    changed()
  }

  const leave = () => {
    running.abort()
    onExit(steps[0]?.page === 'home' ? 0 : failure)
  }

  function back() {
    if (writing) return
    notice = null
    const current = step()
    if (['access', 'account', 'emails'].includes(current.page)) running.abort()
    if (editing?.emails === 'reading') editing.emails = undefined
    if (current.page === 'field' && !current.single && editing && current.field)
      editing.values[current.field] = current.text ?? ''
    if (steps.length === 1) {
      leave()
      return
    }
    steps = steps.slice(0, -1)
    changed()
  }

  function submit(text: string) {
    const current = step()
    if (current.page !== 'field' || !current.field || !editing) return
    const { profiles } = library() ?? { profiles: [] }
    const result = checkField(current.field, text, profiles, editing.base?.id)
    current.text = text
    current.error = result.ok ? undefined : result.error
    if (result.ok) {
      editing.values[current.field] = result.value
      current.text = result.value
      if (current.field === 'email') setEmail(result.value)
      else advance()
    } else changed()
  }

  /** Resolves when everything the action started has ended. */
  async function act(action: string): Promise<void> {
    if (writing) return
    notice = null
    step().focus = action
    const [verb = '', value = ''] = action.split(/:(.*)/s)
    const current = step()
    switch (verb) {
      case 'details':
      case 'help':
      case 'profiles':
      case 'use':
      case 'settings':
      case 'library':
      case 'recover':
      case 'delete':
        push({ page: verb, ...(current.profileId && { profileId: current.profileId }) })
        return
      case 'check':
        push({ page: 'access' })
        // A result already obtained is shown again without using the network.
        return data?.check ? undefined : query()
      case 'recheck':
        return query()
      case 'refresh':
        if ((await load()) && data?.inspection.ok) {
          notice = { symbol: 'success', text: t('notice.refreshed') }
          changed()
        }
        if (step().page === 'doctor') await diagnose()
        return
      case 'back':
        back()
        return
      case 'home':
        steps = [{ page: 'home' }]
        changed()
        return
      case 'exit':
        leave()
        return
      case 'add':
        push({ page: 'method' })
        return
      case 'method':
        return beginWizard(value as Method)
      case 'accounts':
        return findAccounts()
      case 'account':
        if (editing) {
          editing.values.github = value
          editing.emails = undefined
        }
        advance()
        return
      case 'color':
        if (editing) editing.values.color = COLORS.find((c) => c === value) ?? 'default'
        advance()
        return
      case 'emails':
        return findEmails()
      case 'email':
        setEmail(value)
        return
      case 'other':
        openField('email')
        return
      case 'typo': {
        if (!editing) return
        const chosen = value === 'fix' ? (current.text ?? '') : editing.values.email
        if (value === 'keep') editing.kept = chosen
        steps = steps.slice(0, -1)
        // A new step, so the cursor goes to the end of the corrected text.
        if (step().page === 'field') steps = [...steps.slice(0, -1), { ...step(), text: chosen }]
        editing.values.email = chosen
        advance()
        return
      }
      case 'terminal':
        push({ page: 'terminal' })
        return loadTerminal()
      case 'termInstall':
        push({ page: 'termShell' })
        return
      case 'shell': {
        const shell = SHELLS.find((s) => s === value)
        if (shell) push({ page: 'termStyle', setup: { shell, change: {} } })
        return
      }
      case 'termStyle':
      case 'termConfig':
      case 'termHelp':
      case 'termRemove':
        push({ page: verb })
        return
      case 'termCustom':
        push({ page: verb, look: { ...(terminal?.preferences ?? DEFAULT_PREFERENCES) } })
        return
      case 'style': {
        const style = STYLES.find((s) => s === value)
        if (!style) return
        if (!current.setup)
          return terminalWrite(() => services.terminal.save({ style }), 'term.saved', true)
        const { setup } = current
        current.setup = { ...setup, change: { ...setup.change, style } }
        if (!terminal?.detected.engine) {
          current.setup.change.placement = 'prompt'
          return review()
        }
        push({ page: 'termPlace', setup: current.setup, engine: terminal.detected.engine })
        return
      }
      case 'place': {
        const placement = PLACEMENTS.find((p) => p === value)
        if (!placement || !current.setup) return
        current.setup = {
          ...current.setup,
          change: { ...current.setup.change, placement },
        }
        return review()
      }
      case 'install':
        return install()
      case 'symbols':
        if (current.look)
          current.look = { ...current.look, symbols: after(SYMBOL_SETS, current.look.symbols) }
        changed()
        return
      case 'colors':
        if (current.look)
          current.look = { ...current.look, color: after(COLOR_MODES, current.look.color) }
        changed()
        return
      case 'saveLook': {
        const { look } = current
        if (!look) return
        const { symbols, color } = look
        return terminalWrite(() => services.terminal.save({ symbols, color }), 'term.saved', true)
      }
      case 'termEnable':
        return terminalWrite(() => services.terminal.save({ enabled: true }), 'term.enabled', false)
      case 'termDisable':
        return terminalWrite(
          () => services.terminal.save({ enabled: false }),
          'term.disabled',
          false,
        )
      case 'uninstall': {
        const shell = SHELLS.find((s) => s === value)
        return shell && uninstall(shell)
      }
      case 'terminalAside':
        return terminalWrite(() => services.terminal.setAside(), 'term.saved', false)
      case 'termCheck':
        push({ page: 'termCheck' })
        return checkTerminal()
      case 'termRecheck':
        return checkTerminal()
      case 'doctor':
        push({ page: 'doctor' })
        return diagnose()
      case 'edit': {
        const base = profileOf(current.profileId)
        if (!base) return
        const { name, authorName, email, github, color } = base
        editing = {
          method: 'manual',
          base,
          values: { name, authorName, email, github: github?.username ?? '', color },
        }
        push({ page: 'draft' })
        return
      }
      case 'field':
        if (value === 'color') push({ page: 'color', single: true })
        else openField(value as Field, true)
        return
      case 'save':
        return save()
      case 'profile':
        push({ page: 'profile', profileId: value })
        return
      case 'remove':
        return remove()
      case 'review':
        // Without an account there is nothing to choose.
        push(
          profileOf(value)?.github
            ? { page: 'parts', profileId: value }
            : { page: 'review', profileId: value, parts: 'author' },
        )
        return prepare()
      case 'part':
        push({
          page: 'review',
          parts: value as Parts,
          ...(current.profileId && { profileId: current.profileId }),
        })
        return prepare()
      case 'technical':
        push({ page: 'technical', prepared: current.prepared })
        return
      case 'undo':
        push({ page: 'undo' })
        return prepare()
      case 'again':
        current.prepared = undefined
        delete current.options
        changed()
        return prepare()
      case 'commit':
        if (current.prepared?.status === 'ready') {
          const { plan } = current.prepared
          return finish(plan.kind, (signal) => services.changes.commit(plan, signal), plan)
        }
        return
      case 'restore':
        return finish('recover', () => services.changes.recover())
      case 'dismiss':
        return simple(() => services.changes.dismiss())
      case 'forget':
        return simple(() => services.changes.forget())
      case 'cloneAside':
        return simple(() => services.changes.setAside())
      case 'libraryAside':
        return simple(() => services.profiles.setAside())
      case 'lang':
        return simple(
          () => services.profiles.setLanguage(value === 'es' || value === 'en' ? value : null),
          false,
        )
    }
  }

  return {
    /** Reads everything once and prepares the first page. */
    async start(exit: (code: number) => void) {
      onExit = exit
      if (!(await load())) return
      const { page } = step()
      if (page === 'review' || page === 'undo' || page === 'parts') await prepare()
      if (page === 'doctor') await diagnose()
      if (TERMINAL_PAGES.some((p) => p === page)) await loadTerminal()
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    version: () => version,
    step,
    /** null while the first reading runs. */
    view(): View | null {
      if (!data) return null
      if (data.check && Date.now() - checkedAt > CHECK_EXPIRES && step().page !== 'access')
        data = { ...data, check: null }
      const context = {
        data,
        editing,
        folders: services.folders,
        writing: writing !== null,
        terminal,
      }
      return stepView(step(), context, t)
    },
    data: () => data,
    t: () => t,
    slow: () => slow,
    notice: () => notice,
    clearNotice() {
      if (!notice) return
      notice = null
      changed()
    },
    /** Remembers the focus and the part of a long page. */
    place(place: Pick<Step, 'focus' | 'part'>) {
      Object.assign(step(), place)
      changed()
    },
    edit(text: string) {
      const current = step()
      current.text = text
      current.error = undefined
      changed()
    },
    act,
    submit,
    back,
    help() {
      if (!writing && data && step().page !== 'help') push({ page: 'help' })
    },
    interrupt() {
      if (writing) {
        interrupted = true
        writing.abort()
      } else {
        running.abort()
        onExit(130)
      }
    },
    /** The window closed: stop reading, and take back a write that is still running. */
    dispose: () => {
      running.abort()
      writing?.abort()
    },
  }
}
export type Session = ReturnType<typeof createSession>
