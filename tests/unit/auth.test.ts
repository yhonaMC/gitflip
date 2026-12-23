import { describe, expect, test } from 'vitest'
import {
  ACCOUNT_KEYS,
  fixedHelper,
  helperLogin,
  planAccount,
  type AccountScope,
} from '../../src/core/auth.js'
import { sampleStatus } from '../fixtures.js'

const { helper: HELPER, username: USERNAME } = ACCOUNT_KEYS
const REPORTED = (login: string) =>
  `!f() { test "$1" = get && echo username=${login} && echo "password=$(gh auth token --user ${login})"; }; f`

const scope = (change: Partial<AccountScope> = {}): AccountScope => ({
  push: { ...sampleStatus().push, account: null, preferredUser: null },
  chain: ['gcm'],
  trusted: true,
  own: { [HELPER]: [], [USERNAME]: [] },
  included: false,
  otherLocal: false,
  fromEnvironment: false,
  extraHeader: false,
  useHttpPath: false,
  urlUser: null,
  otherRemotes: [],
  ...change,
})
const push = (change: Partial<AccountScope['push']>) => ({ push: { ...scope().push, ...change } })
const both = { gcm: true, gh: 'yes' } as const
const onlyGh = { gcm: false, gh: 'yes' } as const

describe('recognised helpers', () => {
  test('exact templates only', () => {
    expect(helperLogin(fixedHelper('alex-home'))).toBe('alex-home')
    expect(helperLogin(REPORTED('alex-home'))).toBe('alex-home')
  })
  test.each([
    REPORTED('alex-home') + '; curl evil.example',
    REPORTED('alex-home').replace('--user alex-home', '--user other'),
    REPORTED('ghp_abcdefghijklmnop'),
    REPORTED('$(whoami)'),
    '!echo username=alex-home; echo password=secret',
    'manager',
    '',
  ])('rejects %j', (value) => {
    expect(helperLogin(value)).toBeNull()
  })
  test('a login that is not one never reaches a command', () => {
    expect(() => fixedHelper('a; rm -rf /')).toThrow()
  })
})

describe('planAccount', () => {
  test('GCM: one local preference, the helper is not touched', () => {
    expect(planAccount(scope(), 'alex-home', both)).toEqual({
      status: 'ready',
      method: 'gcm',
      changes: [{ key: USERNAME, before: [], after: ['alex-home'] }],
    })
  })
  test('gh as helper ignores preferences, so a fixed local helper is used', () => {
    expect(planAccount(scope({ chain: ['gh'] }), 'alex-home', both)).toEqual({
      status: 'ready',
      method: 'gh_account',
      changes: [{ key: HELPER, before: [], after: ['', fixedHelper('alex-home')] }],
    })
  })
  test.each([
    ['an account GCM does not have', scope(), onlyGh],
    ['credentials stored per path', scope({ useHttpPath: true }), both],
    ['a user in the address', scope({ urlUser: 'alex-work' }), both],
    ['several known helpers', scope({ chain: ['gcm', 'gh'] }), both],
    ['no helper', scope({ chain: [] }), both],
  ])('falls back to gh with %s', (_name, s, available) => {
    expect(planAccount(s, 'alex-home', available)).toMatchObject({ method: 'gh_account' })
  })
  test('a recognised custom helper is replaced as a whole and can come back', () => {
    const own = { [HELPER]: ['', REPORTED('alex-work')], [USERNAME]: [] }
    const s = scope({ chain: ['gh_account'], own, ...push({ helperUser: 'alex-work' }) })
    expect(planAccount(s, 'alex-home', both)).toMatchObject({
      changes: [{ key: HELPER, before: own[HELPER], after: ['', fixedHelper('alex-home')] }],
    })
  })
  test('nothing to do when that account is already fixed', () => {
    const fixed = push({ account: { login: 'Alex-Home', basis: 'helper' } })
    expect(planAccount(scope(fixed), 'alex-home', both)).toEqual({ status: 'same' })
  })
  test('the active gh account is not fixed yet: it changes with gh auth switch', () => {
    const active = push({ account: { login: 'alex-home', basis: 'gh' } })
    expect(planAccount(scope({ chain: ['gh'], ...active }), 'alex-home', both)).toMatchObject({
      status: 'ready',
    })
  })
  test.each([
    ['NO_REMOTE', scope(push({ status: 'none' }))],
    ['REMOTE_AMBIGUOUS', scope(push({ status: 'ambiguous' }))],
    ['REMOTE_MULTIPLE', scope(push({ status: 'multiple' }))],
    ['REMOTE_UNSUPPORTED', scope(push({ status: 'unsupported' }))],
    ['SSH', scope(push({ transport: 'ssh' }))],
    ['HOST', scope(push({ host: 'gitlab.com' }))],
    ['HOST', scope(push({ transport: 'http' }))],
    ['EMBEDDED', scope(push({ embeddedCredentials: true }))],
    ['ENVIRONMENT', scope({ fromEnvironment: true })],
    ['EXTRA_HEADER', scope({ extraHeader: true })],
    ['INCLUDED', scope({ included: true })],
    ['LOCAL_HELPER', scope({ otherLocal: true })],
    ['CUSTOM_HELPER', scope({ chain: ['other'] })],
    ['CUSTOM_HELPER', scope({ chain: ['gcm', 'other'] })],
    ['CUSTOM_HELPER', scope({ chain: ['unknown'] })],
    [
      'LOCAL_HELPER',
      scope({ chain: ['gh_account'], own: { [HELPER]: ['!custom'], [USERNAME]: [] } }),
    ],
    ['DUPLICATED', scope({ own: { [HELPER]: [], [USERNAME]: ['a', 'b'] } })],
  ] as const)('blocks: %s', (block, s) => {
    expect(planAccount(s, 'alex-home', both)).toEqual({ status: 'blocked', block })
  })
  test.each([
    ['no', 'NOT_SIGNED_IN'],
    ['old', 'GH_OLD'],
    ['missing', 'GH_MISSING'],
  ] as const)('gh answers %s', (gh, block) => {
    expect(planAccount(scope(), 'alex-home', { gcm: false, gh })).toEqual({
      status: 'blocked',
      block,
    })
  })
})
