import type { Status } from '../src/core/identity.js'
import { ACCOUNT_KEYS, type AccountScope } from '../src/core/auth.js'
import type { Scope } from '../src/core/plan.js'
import type { Profile } from '../src/core/profile.js'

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
