import { chmod, mkdir, readdir, readFile, stat, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { createStore, storePaths } from '../../src/adapters/store.js'
import { createProfiles } from '../../src/app/profiles.js'
import { sampleProfile } from '../fixtures.js'
import { sandbox } from './sandbox.js'

function setup() {
  const box = sandbox()
  const paths = { config: join(box.root, 'config ñ'), state: join(box.root, 'state') }
  const store = createStore(paths)
  return {
    ...box,
    paths,
    store,
    profiles: createProfiles(store),
    file: join(paths.config, 'profiles.json'),
  }
}
const draft = (name: string) => ({
  name,
  authorName: 'Alex Rivera',
  email: 'alex@home.example',
  github: '',
  color: 'violet' as const,
})

describe('storePaths', () => {
  const home = process.platform === 'win32' ? 'C:\\u\\alex' : '/u/alex'
  test('uses the folders of each system', () => {
    expect(storePaths({ HOME: home }, 'linux')).toEqual({
      config: join(home, '.config', 'gitflip'),
      state: join(home, '.local', 'state', 'gitflip'),
    })
    expect(storePaths({ HOME: home }, 'darwin').config).toBe(
      join(home, 'Library', 'Preferences', 'gitflip'),
    )
    expect(storePaths({ USERPROFILE: home }, 'win32').config).toBe(
      join(home, 'AppData', 'Roaming', 'GitFlip'),
    )
  })
  test('honours absolute overrides and ignores relative ones', () => {
    const xdg = join(home, 'xdg')
    expect(storePaths({ HOME: home, XDG_CONFIG_HOME: xdg }, 'linux').config).toBe(
      join(xdg, 'gitflip'),
    )
    expect(storePaths({ HOME: home, XDG_CONFIG_HOME: 'xdg' }, 'linux').config).toBe(
      join(home, '.config', 'gitflip'),
    )
  })
})

describe('profiles', () => {
  test('reading creates nothing', async () => {
    const { profiles, root } = setup()
    expect(await profiles.load()).toEqual({ ok: true, profiles: [], language: null })
    expect(await readdir(root)).toEqual(['home'])
  })
  test('create, edit and delete keep a stable id', async () => {
    const { profiles, file } = setup()
    const made = await profiles.save({ ...draft('Personal'), github: 'alex-home' })
    if (!made.ok) throw new Error(made.error)
    expect(made.profile.github).toEqual({ username: 'alex-home', host: 'github.com' })
    const edited = await profiles.save({ ...draft('Casa ñ'), color: 'rose' }, made.profile)
    if (!edited.ok) throw new Error(edited.error)
    expect(edited.profile).toMatchObject({ id: made.profile.id, name: 'Casa ñ', github: null })
    expect(edited.profile.createdAt).toBe(made.profile.createdAt)
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ version: 1 })
    expect(await profiles.remove(made.profile.id)).toEqual({ ok: true })
    expect(await profiles.load()).toMatchObject({ profiles: [] })
  })
  test('validates again when saving', async () => {
    const { profiles } = setup()
    await profiles.save(draft('Personal'))
    expect(await profiles.save(draft('PERSONAL'))).toEqual({ ok: false, error: 'INVALID' })
    expect(await profiles.save({ ...draft('X'), email: 'nope' })).toEqual({
      ok: false,
      error: 'INVALID',
    })
  })
  test('an edit based on old data does not overwrite newer data', async () => {
    const { profiles } = setup()
    const made = await profiles.save(draft('Personal'))
    if (!made.ok) throw new Error(made.error)
    const old = { ...made.profile, updatedAt: '2020-01-01T00:00:00.000Z' }
    expect(await profiles.save(draft('Other'), old)).toEqual({ ok: false, error: 'CONFLICT' })
  })
  test('concurrent saves are all kept', async () => {
    const { paths, profiles } = setup()
    const names = Array.from({ length: 8 }, (_, i) => `P${i}`)
    const results = await Promise.all(
      names.map((n) => createProfiles(createStore(paths)).save(draft(n))),
    )
    expect(results.filter((r) => !r.ok)).toEqual([])
    const all = await profiles.load()
    expect(all.ok && all.profiles.map((p) => p.name).sort()).toEqual(names)
    expect((await readdir(paths.config)).sort()).toEqual(['profiles.json'])
  })
  test('remembers the language next to the profiles', async () => {
    const { profiles } = setup()
    await profiles.save(draft('Personal'))
    await profiles.setLanguage('en')
    expect(await profiles.load()).toMatchObject({
      language: 'en',
      profiles: [{ name: 'Personal' }],
    })
  })
  test.skipIf(process.platform === 'win32')('files are private', async () => {
    const { profiles, file } = setup()
    await profiles.save(draft('Personal'))
    expect((await stat(file)).mode & 0o077).toBe(0)
  })
})

describe('case 17: a damaged file', () => {
  const two = [
    sampleProfile(),
    sampleProfile({ id: '00000000-0000-4000-8000-000000000002', name: 'PERSONAL' }),
  ]
  test.each([
    ['cut', '{"version":1,"prof', 'DAMAGED'],
    ['empty', '', 'DAMAGED'],
    ['wrong shape', '{"version":1,"profiles":[{"name":3}]}', 'DAMAGED'],
    ['repeated names', JSON.stringify({ version: 1, language: null, profiles: two }), 'DAMAGED'],
    ['newer', '{"version":2}', 'NEWER'],
  ])('%s: is reported and never overwritten', async (_name, text, error) => {
    const { paths, profiles, file } = setup()
    await mkdir(paths.config)
    await writeFile(file, text)
    expect(await profiles.load()).toEqual({ ok: false, error })
    expect(await profiles.save(draft('Personal'))).toEqual({ ok: false, error })
    expect(await profiles.remove('x')).toEqual({ ok: false, error })
    expect(await readFile(file, 'utf8')).toBe(text)
  })
  test('can be set aside without losing it', async () => {
    const { paths, profiles, file } = setup()
    await mkdir(paths.config)
    await writeFile(file, 'broken')
    expect(await profiles.setAside()).toEqual({ ok: true })
    const [copy = ''] = await readdir(paths.config)
    expect(copy).toMatch(/^profiles\.damaged-.+\.json$/)
    expect(await readFile(join(paths.config, copy), 'utf8')).toBe('broken')
    expect(await profiles.load()).toMatchObject({ ok: true, profiles: [] })
  })
  test('a healthy file is never set aside', async () => {
    const { profiles } = setup()
    await profiles.save(draft('Personal'))
    expect(await profiles.setAside()).toEqual({ ok: true })
    expect(await profiles.load()).toMatchObject({ profiles: [{ name: 'Personal' }] })
  })
})

test('missing permission is explained and keeps the old file', async () => {
  const { paths, profiles, file } = setup()
  await profiles.save(draft('Personal'))
  const before = await readFile(file, 'utf8')
  // Windows ignores folder modes, POSIX lets a rename replace a read-only file.
  const target = process.platform === 'win32' ? file : paths.config
  await chmod(target, process.platform === 'win32' ? 0o444 : 0o500)
  const result = await profiles.save(draft('Work'))
  await chmod(target, 0o700)
  expect(result).toEqual({ ok: false, error: 'PERMISSION' })
  expect(await readFile(file, 'utf8')).toBe(before)
  expect((await readdir(paths.config)).sort()).toEqual(['profiles.json'])
})

test('an unusable folder is a write failure, not a crash', async () => {
  const { paths, profiles } = setup()
  await writeFile(paths.config, 'a file where the folder should be')
  expect(await profiles.save(draft('Personal'))).toMatchObject({ ok: false })
})

describe('locks', () => {
  test('case 25: another live process is reported as busy', async () => {
    const { paths, store, profiles } = setup()
    await profiles.save(draft('Personal'))
    await writeFile(
      join(paths.config, 'profiles.lock'),
      JSON.stringify({ pid: process.ppid, token: 'x' }),
    )
    expect(await profiles.save(draft('Work'))).toEqual({ ok: false, error: 'BUSY' })
    await expect(store.lockClone('c1', () => Promise.resolve(1))).resolves.toBe(1)
  })
  test('a lock left by a process that ended does not block', async () => {
    const { paths, profiles } = setup()
    await mkdir(paths.config)
    await writeFile(
      join(paths.config, 'profiles.lock'),
      JSON.stringify({ pid: 2 ** 30, token: 'x' }),
    )
    expect(await profiles.save(draft('Personal'))).toMatchObject({ ok: true })
  })
  test('nor does a very old one', async () => {
    const { paths, profiles } = setup()
    const lock = join(paths.config, 'profiles.lock')
    await mkdir(paths.config)
    await writeFile(lock, '')
    await utimes(lock, new Date(0), new Date(0))
    expect(await profiles.save(draft('Personal'))).toMatchObject({ ok: true })
  })
})
