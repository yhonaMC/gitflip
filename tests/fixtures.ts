import type { Terminal } from '../src/adapters/store.js'
import type { TerminalService } from '../src/app/terminal.js'
import { BEGIN, END } from '../src/core/block.js'
import { DEFAULT_PREFERENCES, OUTSIDE } from '../src/core/indicator.js'
import type { Status } from '../src/core/identity.js'
import { ACCOUNT_KEYS, type AccountScope } from '../src/core/auth.js'
import type { Plan, Scope } from '../src/core/plan.js'
import type { Profile } from '../src/core/profile.js'
import type { Services } from '../src/ui/session.js'

/** Fictitious identity shared by unit and TUI tests. */
export const sampleStatus = (): Status => ({
  version: 1,
  repository: 'demo-shop',
  branch: 'main',
  head: 'branch',
  bare: false,
  author: {
    status: 'ok',
    name: 'Alex Rivera',
    email: 'alex@work.example',
    source: 'local',
    nameSource: 'global',
    included: false,
  },
  committer: null,
  push: {
    status: 'ok',
    remote: 'origin',
    host: 'github.com',
    path: 'demo/demo-shop',
    transport: 'https',
    preferredUser: 'alex-home',
    account: { login: 'alex-home', basis: 'preference' },
    credentialHelper: 'gcm',
    helperUser: null,
    helperSource: 'system',
    helperPerUrl: false,
    fetchDiffers: false,
    embeddedCredentials: false,
    verification: 'unknown',
  },
  gh: {
    status: 'configured',
    user: 'alex-work',
    savedUser: 'alex-work',
    source: 'config',
    verification: 'unknown',
  },
  findings: ['PREFERENCES_DIFFER'],
})

export const sampleProfile = (change: Partial<Profile> = {}): Profile => ({
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Personal',
  authorName: 'Alex Rivera',
  email: 'alex@home.example',
  github: { username: 'alex-home', host: 'github.com' },
  color: 'violet',
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-01-02T03:04:05.000Z',
  ...change,
})

/** In-memory services with the same answers as the real ones. Any of them can be replaced. */
export function sampleServices(change: Partial<Services> = {}, profiles: Profile[] = []) {
  const library = { profiles: [...profiles], language: null as 'es' | 'en' | null }
  const services: Services = {
    inspect: () => Promise.resolve({ ok: true, status: sampleStatus() }),
    check: () => Promise.reject(new Error('not expected')),
    accounts: () =>
      Promise.resolve({ logins: ['alex-work', 'alex-home'], active: 'alex-work', complete: true }),
    identity: () => Promise.resolve({ name: 'Alex Rivera', email: 'alex@work.example' }),
    profiles: {
      load: () => Promise.resolve({ ok: true, ...library, profiles: [...library.profiles] }),
      save: (draft, base) => {
        const profile = sampleProfile({
          id: base?.id ?? `id-${library.profiles.length + 1}`,
          name: draft.name,
          authorName: draft.authorName,
          email: draft.email,
          github: draft.github ? { username: draft.github, host: 'github.com' } : null,
          color: draft.color,
        })
        library.profiles = [...library.profiles.filter((p) => p.id !== profile.id), profile]
        return Promise.resolve({ ok: true, profile })
      },
      remove: (id) => {
        library.profiles = library.profiles.filter((p) => p.id !== id)
        return Promise.resolve({ ok: true })
      },
      setLanguage: (language) => {
        library.language = language
        return Promise.resolve({ ok: true })
      },
      setAside: () => Promise.resolve({ ok: true }),
    },
    changes: {
      read: () => Promise.resolve({ ok: true, last: null, pending: null }),
      prepare: (profile) => Promise.resolve({ status: 'ready', plan: samplePlan(profile) }),
      options: (profile) => {
        const ready = { status: 'ready', plan: samplePlan(profile) } as const
        const account = profile.github
          ? ({ status: 'ready', plan: jointPlan(profile) } as const)
          : ({ status: 'blocked', block: 'NO_ACCOUNT' } as const)
        return Promise.resolve({ author: ready, account, both: account })
      },
      scope: () => Promise.resolve(sampleScope()),
      accountScope: () => Promise.resolve(sampleAccountScope()),
      prepareUndo: () => Promise.resolve({ status: 'none' }),
      commit: () => Promise.resolve({ status: 'done' }),
      recover: () => Promise.resolve({ status: 'done' }),
      dismiss: () => Promise.resolve({ ok: true }),
      forget: () => Promise.resolve({ ok: true }),
      setAside: () => Promise.resolve({ ok: true }),
    },
    emails: () => Promise.reject(new Error('not expected')),
    diagnose: () =>
      Promise.resolve({
        versions: { git: '2.54.0', gh: '2.93.0' },
        scope: sampleScope(),
        account: sampleAccountScope(),
      }),
    terminal: sampleTerminal(),
    unicode: true,
    folders: { config: '~/config/gitflip', state: '~/state/gitflip' },
  }
  return { ...services, ...change }
}

/** Installs in memory, to walk the screens without touching any file. */
export function sampleTerminal(change: Partial<TerminalService> = {}): TerminalService {
  let terminal: Terminal = { ...DEFAULT_PREFERENCES, installs: [] }
  const done = () => Promise.resolve({ ok: true } as const)
  return {
    detect: () =>
      Promise.resolve({
        shell: 'pwsh',
        unsupported: null,
        session: 'none',
        available: ['powershell', 'pwsh', 'zsh'],
        terminal: 'Windows Terminal',
        engine: null,
      }),
    load: () => Promise.resolve({ ok: true, terminal }),
    installed: () =>
      Promise.resolve(terminal.installs.map(({ shell, file }) => ({ shell, file, state: 'ok' }))),
    indicator: () => Promise.resolve(OUTSIDE),
    plan: (shell) =>
      Promise.resolve({
        ok: true,
        plan: {
          shell,
          file: '/home/alex/profile',
          lines: [BEGIN, 'load gitflip', END],
          script: '/home/alex/gitflip.ps1',
          before: Buffer.from('mine\n'),
          after: Buffer.from('mine\nblock\n'),
          backup: '/home/alex/copy',
        },
      }),
    install: ({ shell, file }, preferences) => {
      const installs = [{ shell, file, created: false }]
      terminal = { ...terminal, ...preferences, enabled: true, installs }
      return done()
    },
    uninstall: () => {
      const removed = terminal.installs.map(({ file }) => ({ file, deleted: false }))
      terminal = { ...terminal, enabled: false, installs: [] }
      return Promise.resolve({ ok: true, removed })
    },
    save: (preferences) => {
      terminal = { ...terminal, ...preferences }
      return done()
    },
    setAside: done,
    script: () => '',
    check: () => Promise.resolve([{ id: 'answer', level: 'ok', code: 'OK', detail: '9 ms' }]),
    ...change,
  }
}

export const samplePlan = (profile: Profile): Plan => ({
  kind: 'apply',
  cloneId: 'c1',
  profileId: profile.id,
  parts: 'author',
  changes: [{ key: 'user.email', before: ['alex@work.example'], after: [profile.email] }],
  from: { name: 'Alex Rivera', email: 'alex@work.example' },
  to: { name: 'Alex Rivera', email: profile.email },
  login: null,
  account: null,
})

/** Author and account at once, from alex-home to the one of the profile. */
export const jointPlan = (profile: Profile): Plan => {
  const to = profile.github?.username ?? 'alex-work'
  return {
    ...samplePlan(profile),
    parts: 'both',
    changes: [
      ...samplePlan(profile).changes,
      { key: ACCOUNT_KEYS.username, before: ['alex-home'], after: [to] },
    ],
    login: to,
    account: { from: 'alex-home', to, method: 'gcm', replaces: false, otherRemotes: [] },
  }
}

export const sampleAccountScope = (change: Partial<AccountScope> = {}): AccountScope => ({
  push: sampleStatus().push,
  chain: ['gcm'],
  trusted: true,
  own: { [ACCOUNT_KEYS.helper]: [], [ACCOUNT_KEYS.username]: ['alex-home'] },
  included: false,
  otherLocal: false,
  fromEnvironment: false,
  extraHeader: false,
  useHttpPath: false,
  urlUser: null,
  otherRemotes: [],
  ...change,
})

const values = { 'user.name': [], 'user.email': [] }
export const sampleScope = (change: Partial<Scope> = {}): Scope => ({
  cloneId: 'c1',
  bare: false,
  worktrees: 1,
  worktreeConfig: false,
  fromEnvironment: false,
  authorKeys: false,
  own: { ...values, ...sampleAccountScope().own },
  included: { ...values, ...sampleAccountScope().own },
  inherited: { name: 'Alex Rivera', email: 'alex@work.example' },
  author: { name: 'Alex Rivera', email: 'alex@work.example' },
  ...change,
})
