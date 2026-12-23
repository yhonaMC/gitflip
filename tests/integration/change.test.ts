import { appendFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import type { Run } from '../../src/adapters/process.js'
import { createStore } from '../../src/adapters/store.js'
import { createChanges, type Changes } from '../../src/app/change.js'
import { sampleProfile } from '../fixtures.js'
import { fail, runner, sandbox, type Sandbox } from './sandbox.js'

const personal = sampleProfile()

function setup(options?: { identity?: boolean }) {
  const box = sandbox()
  const paths = { config: join(box.root, 'config'), state: join(box.root, 'state') }
  const dir = box.repo('demo shop ñ', options)
  const at = (cwd: string, wrap: (run: Run) => Run = (r) => r, env = box.env) =>
    createChanges(wrap(runner({ ...box, env }, cwd)), env, createStore(paths))
  return { box, dir, paths, at, changes: at(dir) }
}
const config = (dir: string) => readFile(join(dir, '.git', 'config'), 'utf8')
const local = (box: Sandbox, dir: string, key: string) => {
  try {
    return box.git(dir, 'config', '--local', '--get-all', key).trim()
  } catch {
    return null
  }
}
async function ready(prepared: ReturnType<Changes['prepare']>) {
  const result = await prepared
  if (result.status !== 'ready') throw new Error(JSON.stringify(result))
  return result.plan
}
const use = async (changes: Changes, profile = personal) =>
  changes.commit(await ready(changes.prepare(profile, 'author')))
const undo = async (changes: Changes) => changes.commit(await ready(changes.prepareUndo()))

/** Makes the nth write to Git fail, or runs something right after it. */
const onWrite =
  (nth: number, act: (go: () => ReturnType<Run>) => ReturnType<Run>) =>
  (run: Run): Run => {
    let count = 0
    return (tool, args, options) =>
      args[0] === 'config' && args[1] === '--local' && args.includes('--') && ++count === nth
        ? act(() => run(tool, args, options))
        : run(tool, args, options)
  }

test('preparing shows the exact changes and writes nothing', async () => {
  const { dir, changes, box } = setup()
  const before = await config(dir)
  const plan = await ready(changes.prepare(personal, 'author'))
  // The name already matches, so only the email changes.
  expect(plan.changes).toEqual([
    { key: 'user.email', before: ['alex@work.example'], after: ['alex@home.example'] },
  ])
  expect(plan.from).toEqual({ name: 'Alex Rivera', email: 'alex@work.example' })
  expect(await config(dir)).toBe(before)
  expect((await readdir(box.root)).includes('state')).toBe(false)
})

test('case 11 (author): applies to one clone and nothing else', async () => {
  const { box, dir, changes } = setup()
  const other = box.repo('other')
  const [otherBefore, globalBefore] = [
    await config(other),
    await readFile(box.globalConfig, 'utf8'),
  ]
  expect(await use(changes)).toEqual({ status: 'done' })
  box.git(dir, 'commit', '--allow-empty', '-qm', 'x')
  expect(box.git(dir, 'log', '-1', '--format=%an <%ae>').trim()).toBe(
    'Alex Rivera <alex@home.example>',
  )
  expect(await config(other)).toBe(otherBefore)
  expect(await readFile(box.globalConfig, 'utf8')).toBe(globalBefore)
})

test('credential settings and remotes survive byte by byte', async () => {
  const { box, dir, changes } = setup()
  box.git(dir, 'remote', 'add', 'origin', 'https://github.com/demo/demo-shop.git')
  box.git(
    dir,
    'config',
    'credential.https://github.com.helper',
    '!f() { echo username=alex-home; }; f',
  )
  const rest = (text: string) => text.replace(/^\s*email = .*$/m, '')
  const before = await config(dir)
  await use(changes)
  expect(rest(await config(dir))).toBe(rest(before))
  await undo(changes)
  expect(await config(dir)).toBe(before)
})

test('case 14: undo recovers the inherited author by removing the keys', async () => {
  const { box, dir, changes } = setup({ identity: false })
  await writeFile(box.globalConfig, '[user]\n\tname = Global\n\temail = global@work.example\n')
  const before = await config(dir)
  await use(changes)
  expect(local(box, dir, 'user.name')).toBe('Alex Rivera')
  const plan = await ready(changes.prepareUndo())
  expect(plan.to).toEqual({ name: 'Global', email: 'global@work.example' })
  expect(await changes.commit(plan)).toEqual({ status: 'done' })
  expect(await config(dir)).toBe(before)
  expect(await changes.prepareUndo()).toEqual({ status: 'none' })
})

test('an empty value is not the same as no value', async () => {
  const { box, dir, changes } = setup({ identity: false })
  await writeFile(box.globalConfig, '[user]\n\tname = Alex Rivera\n\temail = global@work.example\n')
  box.git(dir, 'config', 'user.email', '')
  await use(changes)
  await undo(changes)
  expect(local(box, dir, 'user.email')).toBe('')
})

test('case 29: an author already in place writes nothing and keeps the history', async () => {
  const { dir, changes, paths } = setup()
  await use(changes)
  const [file = ''] = await readdir(join(paths.state, 'clones'))
  const before = [await config(dir), await readFile(join(paths.state, 'clones', file), 'utf8')]
  expect(await changes.prepare(personal, 'author')).toEqual({ status: 'same' })
  expect([await config(dir), await readFile(join(paths.state, 'clones', file), 'utf8')]).toEqual(
    before,
  )
})

test('the history holds no paths and names the profile in use', async () => {
  const { box, changes, paths } = setup()
  await use(changes)
  const [file = ''] = await readdir(join(paths.state, 'clones'))
  const text = await readFile(join(paths.state, 'clones', file), 'utf8')
  expect(text).not.toContain('demo shop')
  expect(text).not.toContain(box.root.slice(-6))
  expect(await changes.read()).toMatchObject({
    ok: true,
    pending: null,
    last: { profileId: personal.id },
  })
})

test('each repository has its own history', async () => {
  const { box, changes, at } = setup()
  const other = at(box.repo('other'))
  await use(changes)
  expect(await other.read()).toEqual({ ok: true, last: null, pending: null })
  await use(other)
  await undo(changes)
  expect(await other.read()).toMatchObject({ last: { profileId: personal.id } })
})

test('works from a subfolder and with values that look like options', async () => {
  const { box, dir, at } = setup()
  await mkdir(join(dir, 'src'))
  const changes = at(join(dir, 'src'))
  expect(await use(changes, sampleProfile({ authorName: '--unset ñ' }))).toEqual({ status: 'done' })
  expect(local(box, dir, 'user.name')).toBe('--unset ñ')
})

describe('refuses to write', () => {
  const blocked = (block: string) => ({ status: 'blocked', block })
  test('case 16: with linked worktrees', async () => {
    const { box, dir, changes } = setup()
    box.git(dir, 'commit', '--allow-empty', '-qm', 'x')
    box.git(dir, 'worktree', 'add', '-q', join(box.root, 'linked'))
    expect(await changes.prepare(personal, 'author')).toEqual(blocked('WORKTREES'))
  })
  test('with configuration per worktree', async () => {
    const { box, dir, changes } = setup()
    box.git(dir, 'config', 'extensions.worktreeConfig', 'true')
    box.git(dir, 'config', '--worktree', 'user.email', 'folder@work.example')
    expect(await changes.prepare(personal, 'author')).toEqual(blocked('WORKTREE_CONFIG'))
  })
  test('case 27: with repeated values', async () => {
    const { box, dir, changes } = setup()
    box.git(dir, 'config', '--add', 'user.email', 'second@work.example')
    expect(await changes.prepare(personal, 'author')).toEqual(blocked('DUPLICATED'))
  })
  test('case 27: with an author that comes from an included file', async () => {
    const { box, dir, changes } = setup({ identity: false })
    await writeFile(join(box.root, 'extra'), '[user]\n\tname = X\n\temail = x@work.example\n')
    box.git(dir, 'config', 'include.path', join(box.root, 'extra').replaceAll('\\', '/'))
    expect(await changes.prepare(personal, 'author')).toEqual(blocked('INCLUDED'))
  })
  test.each([
    { GIT_AUTHOR_EMAIL: 'env@work.example' },
    {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'user.email',
      GIT_CONFIG_VALUE_0: 'env@work.example',
    },
  ])('case 6: with an author set by the terminal %#', async (extra) => {
    const { box, dir, at } = setup()
    expect(await at(dir, undefined, { ...box.env, ...extra }).prepare(personal, 'author')).toEqual(
      blocked('ENVIRONMENT'),
    )
  })
  test('with author.email, which wins over user.email', async () => {
    const { box, dir, changes } = setup()
    box.git(dir, 'config', 'author.email', 'x@work.example')
    expect(await changes.prepare(personal, 'author')).toEqual(blocked('AUTHOR_KEYS'))
  })
  test('in a bare repository', async () => {
    const { box, at } = setup()
    const bare = join(box.root, 'bare.git')
    box.git(box.root, 'init', '-q', '--bare', bare)
    expect(await at(bare).prepare(personal, 'author')).toEqual(blocked('BARE'))
  })
  test('outside a repository', async () => {
    const { box, at } = setup()
    expect(await at(box.home).prepare(personal, 'author')).toEqual({
      status: 'failed',
      error: 'NOT_A_REPOSITORY',
    })
  })
})

describe('failures', () => {
  const both = sampleProfile({ authorName: 'Alex Home' })
  test('case 12: the first value goes back when the second fails', async () => {
    const { dir, at } = setup()
    const before = await config(dir)
    const changes = at(
      dir,
      onWrite(2, () => Promise.resolve(fail(1, 'disk full'))),
    )
    expect(await use(changes, both)).toEqual({ status: 'reverted' })
    expect(await config(dir)).toBe(before)
    expect(await changes.read()).toEqual({ ok: true, last: null, pending: null })
  })
  test('a failed change keeps the previous undo', async () => {
    const { dir, at, changes } = setup()
    await use(changes)
    const broken = at(
      dir,
      onWrite(1, () => Promise.resolve(fail(1))),
    )
    expect(await use(broken, both)).toEqual({ status: 'reverted' })
    expect(await undo(changes)).toEqual({ status: 'done' })
  })
  test('cancelling halfway goes back', async () => {
    const { dir, at } = setup()
    const before = await config(dir)
    const stop = new AbortController()
    const changes = at(
      dir,
      onWrite(1, async (go) => {
        const result = await go()
        stop.abort()
        return result
      }),
    )
    const plan = await ready(changes.prepare(both, 'author'))
    expect(await changes.commit(plan, stop.signal)).toEqual({ status: 'cancelled' })
    expect(await config(dir)).toBe(before)
  })
  test('going back respects what another program wrote meanwhile', async () => {
    const { box, dir, at } = setup()
    const changes = at(
      dir,
      onWrite(2, () => {
        box.git(dir, 'config', 'user.name', 'Someone Else')
        return Promise.resolve(fail(1))
      }),
    )
    expect(await use(changes, both)).toEqual({ status: 'incomplete' })
    expect(local(box, dir, 'user.name')).toBe('Someone Else')
    expect(await changes.read()).toMatchObject({ pending: { kind: 'apply' } })
  })
  test('a real Git lock stops the change without damage', async () => {
    const { dir, changes } = setup()
    const before = await config(dir)
    await writeFile(join(dir, '.git', 'config.lock'), '')
    expect(await use(changes)).toEqual({ status: 'reverted' })
    expect(await config(dir)).toBe(before)
  })
  test('nothing is written when the history cannot be saved', async () => {
    const { dir, paths, changes } = setup()
    const before = await config(dir)
    const plan = await ready(changes.prepare(personal, 'author'))
    await writeFile(paths.state, 'a file where the folder should be')
    expect(await changes.commit(plan)).toMatchObject({ status: 'failed' })
    expect(await config(dir)).toBe(before)
  })
  test('case 25: two changes at once never mix', async () => {
    const { box, dir, at } = setup()
    const [a, b] = [at(dir), at(dir)]
    const plans = await Promise.all([
      ready(a.prepare(both, 'author')),
      ready(b.prepare(personal, 'author')),
    ])
    const results = await Promise.all([a.commit(plans[0]), b.commit(plans[1])])
    expect(results.map((r) => r.status).sort()).toEqual(['conflict', 'done'])
    expect(local(box, dir, 'user.name')).toBe(
      results[0].status === 'done' ? 'Alex Home' : 'Alex Rivera',
    )
  })
})

test('a change made after the review stops it', async () => {
  const { box, dir, changes } = setup()
  const plan = await ready(changes.prepare(personal, 'author'))
  box.git(dir, 'config', 'user.email', 'new@work.example')
  expect(await changes.commit(plan)).toEqual({ status: 'conflict' })
  expect(local(box, dir, 'user.email')).toBe('new@work.example')
})

test('case 15: undo does not overwrite an external change', async () => {
  const { box, dir, changes } = setup()
  await use(changes)
  box.git(dir, 'config', 'user.email', 'new@work.example')
  expect(await changes.prepareUndo()).toEqual({ status: 'conflict' })
  expect(local(box, dir, 'user.email')).toBe('new@work.example')
  expect(await changes.forget()).toEqual({ ok: true })
  expect(await changes.read()).toEqual({ ok: true, last: null, pending: null })
})

describe('case 26: interrupted between two writes', () => {
  async function interrupted() {
    const s = setup()
    const before = await config(s.dir)
    // The promise never settles: the same as closing the terminal at that moment.
    const dead = s.at(
      s.dir,
      onWrite(2, () => new Promise(() => undefined)),
    )
    const plan = await ready(dead.prepare(sampleProfile({ authorName: 'Alex Home' }), 'author'))
    void dead.commit(plan)
    await expect.poll(() => local(s.box, s.dir, 'user.name'), { timeout: 5000 }).toBe('Alex Home')
    // The lock names this live test process, so replace it with one that ended.
    const locks = join(s.paths.state, 'clones')
    const lock = (await readdir(locks)).find((f) => f.endsWith('.lock')) ?? ''
    await writeFile(join(locks, lock), JSON.stringify({ pid: 2 ** 30, token: 'x' }))
    return { ...s, before }
  }
  test('blocks new changes and can be restored', async () => {
    const { dir, changes, before } = await interrupted()
    expect(await changes.read()).toMatchObject({ pending: { kind: 'apply' } })
    expect(await changes.prepare(personal, 'author')).toEqual({
      status: 'blocked',
      block: 'PENDING',
    })
    expect(await changes.recover()).toEqual({ status: 'done' })
    expect(await config(dir)).toBe(before)
    expect(await changes.read()).toEqual({ ok: true, last: null, pending: null })
  })
  test('or left as it is', async () => {
    const { box, dir, changes } = await interrupted()
    expect(await changes.dismiss()).toEqual({ ok: true })
    expect(local(box, dir, 'user.name')).toBe('Alex Home')
    expect(await changes.read()).toEqual({ ok: true, last: null, pending: null })
  })
  test('never restores over an external change', async () => {
    const { box, dir, changes } = await interrupted()
    box.git(dir, 'config', 'user.name', 'Someone Else')
    expect(await changes.recover()).toEqual({ status: 'incomplete' })
    expect(local(box, dir, 'user.name')).toBe('Someone Else')
  })
})

test('a damaged history blocks changes and can be set aside', async () => {
  const { paths, changes } = setup()
  await use(changes)
  const folder = join(paths.state, 'clones')
  const [file = ''] = await readdir(folder)
  await appendFile(join(folder, file), '}')
  expect(await changes.read()).toEqual({ ok: false, error: 'DAMAGED' })
  expect(await changes.prepare(sampleProfile({ authorName: 'Z' }), 'author')).toEqual({
    status: 'failed',
    error: 'DAMAGED',
  })
  expect(await changes.setAside()).toEqual({ ok: true })
  expect((await readdir(folder)).length).toBe(1)
  expect(await changes.read()).toEqual({ ok: true, last: null, pending: null })
})
