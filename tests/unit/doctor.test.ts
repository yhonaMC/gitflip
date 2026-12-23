import { describe, expect, test } from 'vitest'
import { diagnose, type Facts } from '../../src/core/doctor.js'
import { complete, type Status } from '../../src/core/identity.js'
import { sampleAccountScope, sampleProfile, sampleScope, sampleStatus } from '../fixtures.js'

const statusWith = (change: Partial<Status>) => complete({ ...sampleStatus(), ...change })
const facts = (change: Partial<Facts> = {}): Facts => ({
  versions: { git: '2.54.0', gh: '2.93.0' },
  inspection: { ok: true, status: complete(sampleStatus()) },
  scope: sampleScope(),
  account: sampleAccountScope(),
  profiles: [sampleProfile()],
  clone: { last: null, pending: null },
  check: null,
  ...change,
})
const find = (id: string, change?: Partial<Facts>) =>
  diagnose(facts(change)).find((c) => c.id === id)
const project = (change: Partial<Status>) => ({
  inspection: { ok: true as const, status: statusWith(change) },
})

test('a healthy project: nothing to fix, and what was not checked is not called right', () => {
  const checks = diagnose(facts())
  expect(checks.filter((c) => c.level === 'error' || c.level === 'warning')).toEqual([])
  expect(checks.map((c) => c.id)).toEqual([
    'git',
    'gh',
    'repository',
    'author',
    'push',
    'method',
    'authentication',
    'ghAccount',
    'switching',
    'consistency',
    'profiles',
    'recovery',
  ])
  expect(find('authentication')).toMatchObject({ level: 'unverified', fix: 'check' })
})

test('different accounts on purpose are information, not an error', () => {
  expect(find('consistency')).toMatchObject({ level: 'info', code: 'PREFERENCES_DIFFER' })
})

test('outside a project only the computer is checked', () => {
  const checks = diagnose(facts({ inspection: { ok: false, error: 'NOT_A_REPOSITORY' } }))
  expect(checks.map((c) => c.id)).toEqual(['git', 'gh', 'repository', 'profiles'])
  expect(checks[2]).toMatchObject({ level: 'info' })
})

test('tools', () => {
  const missing = { inspection: { ok: false as const, error: 'GIT_MISSING' as const } }
  expect(find('git', missing)).toMatchObject({ level: 'error', code: 'GIT_MISSING' })
  expect(find('git', { versions: { git: '2.30.9', gh: null } })).toMatchObject({ code: 'GIT_OLD' })
  expect(find('gh', { versions: { git: '2.54.0', gh: null } })).toMatchObject({ level: 'info' })
})

describe('the push account', () => {
  const push = sampleStatus().push
  test('a preferred user that gh will not serve is found', () => {
    const ignored = project({ push: { ...push, credentialHelper: 'gh' } })
    expect(find('method', ignored)).toMatchObject({
      level: 'warning',
      code: 'PREFERENCE_IGNORED',
      fix: 'use',
    })
  })
  test.each([
    ['alex-home', 'ok', 'OK'],
    ['ALEX-HOME', 'ok', 'OK'],
    ['alex-work', 'warning', 'AUTH_OTHER'],
    [null, 'warning', 'AUTH_FAILED'],
  ])('checked as %s: %s', (login, level, code) => {
    const check = { status: 'done', accounts: [], partial: false, branch: null, git: { login } }
    expect(find('authentication', { check: check as Facts['check'] })).toMatchObject({
      level,
      code,
    })
  })
  test.each([
    ['CUSTOM_HELPER', { account: sampleAccountScope({ chain: ['other'] }) }],
    ['WORKTREES', { scope: sampleScope({ worktrees: 2 }) }],
  ])('says why it cannot change: %s', (code, change) => {
    expect(find('switching', change)).toMatchObject({ level: 'info', code })
  })
  test('embedded credentials are an error; SSH is not', () => {
    const embedded = project({ push: { ...push, embeddedCredentials: true } })
    expect(find('push', embedded)).toMatchObject({ level: 'error' })
    const ssh = project({ push: { ...push, transport: 'ssh', preferredUser: null } })
    expect(find('push', ssh)).toMatchObject({ level: 'info', code: 'PUSH_SSH' })
    expect(find('authentication', ssh)).toBeUndefined()
  })
})

test('profiles and records', () => {
  const last = {
    kind: 'apply' as const,
    profileId: sampleProfile().id,
    date: '2026-01-01T00:00:00.000Z',
    changes: [],
    account: null,
  }
  expect(find('profiles', { profiles: [] })).toMatchObject({ level: 'info', fix: 'add' })
  expect(find('profiles', { profiles: null })).toMatchObject({ level: 'error', fix: 'library' })
  expect(find('recovery', { clone: { last: null, pending: last } })).toMatchObject({
    level: 'error',
    code: 'PENDING',
    fix: 'recover',
  })
  expect(find('recovery', { clone: null })).toMatchObject({ code: 'HISTORY' })
  // The account of the profile is in place, but its author is not.
  expect(find('consistency', { clone: { last, pending: null } })).toMatchObject({
    level: 'info',
    code: 'PROFILE_PARTIAL',
  })
})
