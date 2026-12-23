import type { Status } from '../src/core/identity.js'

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
