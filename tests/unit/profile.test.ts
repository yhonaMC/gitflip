import { describe, expect, test } from 'vitest'
import {
  checkField,
  findProfile,
  profileState,
  sameIdent,
  type Profile,
} from '../../src/core/profile.js'
import { sampleProfile } from '../fixtures.js'

const value = (field: Parameters<typeof checkField>[0], raw: string, all: Profile[] = []) =>
  checkField(field, raw, all)

describe('checkField', () => {
  test('trims and accepts Unicode names', () => {
    expect(value('name', '  Trabajo ñ 日本 ')).toEqual({ ok: true, value: 'Trabajo ñ 日本' })
    expect(value('authorName', 'Zoë Ōkami')).toEqual({ ok: true, value: 'Zoë Ōkami' })
  })
  test.each(['name', 'authorName', 'email'] as const)('%s is required', (field) => {
    expect(value(field, '   ')).toEqual({ ok: false, error: 'REQUIRED' })
  })
  test.each(['a\nb', 'a\u001b[31mb', 'a\u202eb'])('rejects control characters: %j', (raw) => {
    for (const field of ['name', 'authorName', 'email', 'github'] as const)
      expect(value(field, raw)).toEqual({ ok: false, error: 'CONTROL' })
  })
  test('names are unique without looking at case or accents encoding', () => {
    const all = [sampleProfile({ name: 'Peña' })]
    expect(value('name', 'PEÑA', all)).toEqual({ ok: false, error: 'DUPLICATE' })
    expect(value('name', 'pen\u0303a', all)).toEqual({ ok: false, error: 'DUPLICATE' })
    expect(checkField('name', 'peña', all, all[0]?.id)).toEqual({ ok: true, value: 'peña' })
  })
  test.each([
    'alex@example.com',
    '123+alex-home@users.noreply.github.com',
    '41898282+helper[bot]@users.noreply.github.com',
    'josé@correo.example',
  ])('accepts %s', (email) => {
    expect(value('email', email)).toEqual({ ok: true, value: email })
  })
  test.each([
    'alex',
    'alex@',
    '@example.com',
    'alex@host',
    'a b@example.com',
    'A <a@b.example>',
    'a@b@c.example',
    'a@example..com',
  ])('rejects %s', (email) => {
    expect(value('email', email)).toEqual({ ok: false, error: 'EMAIL' })
  })
  test('an author name Git would reduce to nothing is rejected', () => {
    for (const name of ['<alex>', '.,;', 'a > b'])
      expect(value('authorName', name)).toEqual({ ok: false, error: 'AUTHOR' })
  })
  test('the account is optional and never looks like a token', () => {
    expect(value('github', '')).toEqual({ ok: true, value: '' })
    expect(value('github', '@alex-home')).toEqual({ ok: true, value: 'alex-home' })
    expect(value('github', 'ghp_abcdefghijkl')).toEqual({ ok: false, error: 'LOGIN' })
    expect(value('github', 'not a user')).toEqual({ ok: false, error: 'LOGIN' })
  })
  test('limits the length', () => {
    expect(value('name', 'x'.repeat(41))).toEqual({ ok: false, error: 'TOO_LONG' })
  })
})

test('compares authors the way Git writes them', () => {
  const a = { name: 'Alex Jr.', email: 'a@b.example' }
  expect(sameIdent(a, { name: 'Alex Jr', email: 'a@b.example' })).toBe(true)
  expect(sameIdent(a, { name: 'Alex', email: 'a@b.example' })).toBe(false)
  expect(sameIdent(a, { name: 'Alex Jr.', email: null })).toBe(false)
})

test('a matching email alone never counts as the profile being in use', () => {
  const profile = sampleProfile()
  const author = { name: profile.authorName, email: profile.email }
  expect(profileState(profile, author, profile.id, 'Alex-Home')).toBe('selected')
  expect(profileState(profile, author, profile.id, 'alex-work')).toBe('authorOnly')
  expect(profileState(profile, author, profile.id, null)).toBe('authorOnly')
  expect(profileState({ ...profile, github: null }, author, profile.id, 'x')).toBe('selected')
  const other = { ...author, name: 'Other' }
  expect(profileState(profile, other, profile.id, 'alex-home')).toBe('accountOnly')
  expect(profileState(profile, other, profile.id, 'alex-work')).toBe('differs')
  expect(profileState(profile, author, null, 'alex-home')).toBe('matches')
  expect(profileState(profile, other, null, 'alex-home')).toBeNull()
})

test('profiles are found by name without looking at case', () => {
  const all = [sampleProfile()]
  expect(findProfile(all, ' PERSONAL ')).toBe(all[0])
  expect(findProfile(all, 'other')).toBeUndefined()
})
