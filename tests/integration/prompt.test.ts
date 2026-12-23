import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { storePaths } from '../../src/adapters/paths.js'
import { PROTOCOL, type Indicator } from '../../src/core/indicator.js'
import type { Status } from '../../src/core/identity.js'
import { sampleProfile } from '../fixtures.js'
import { sandbox, type Sandbox } from './sandbox.js'

const CLI = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))
const node = (cwd: string, env: Record<string, string>, ...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, args, {
    cwd,
    env,
    encoding: 'utf8',
    input: '',
  })
  return { status, stdout, stderr }
}
const prompt = (cwd: string, box: Sandbox, ...args: string[]) =>
  node(cwd, box.env, CLI, 'prompt', ...args)
const answer = (cwd: string, box: Sandbox) =>
  JSON.parse(prompt(cwd, box, '--json').stdout) as Indicator & { text: string }

const remote = 'https://github.com/demo/shop.git'
const withRemote = (box: Sandbox, name?: string) => {
  const dir = box.repo(name)
  box.git(dir, 'remote', 'add', 'origin', remote)
  return dir
}
const saveProfiles = (box: Sandbox, ...profiles: ReturnType<typeof sampleProfile>[]) => {
  const { config } = storePaths(box.env)
  mkdirSync(config, { recursive: true })
  writeFileSync(
    join(config, 'profiles.json'),
    JSON.stringify({ version: 1, language: 'en', profiles }),
  )
}
const work = sampleProfile({ name: 'Work', email: 'alex@work.example' })

test('outside a project prints nothing and does not fail', () => {
  const box = sandbox()
  expect(prompt(box.home, box)).toEqual({ status: 0, stdout: '', stderr: '' })
})

test('one line without colors in a pipe, also with FORCE_COLOR', () => {
  const box = sandbox()
  saveProfiles(box, work)
  const dir = withRemote(box)
  box.git(dir, 'config', 'credential.username', 'alex-home')
  box.env['FORCE_COLOR'] = '1'
  expect(prompt(dir, box, '--plain').stdout).toBe('[Work - alex-home]')
  expect(prompt(dir, box, '--plain', '--style', 'detailed').stdout).toContain('HTTPS')
  expect(prompt(box.home, box, '--plain', '--path', dir).stdout).toBe('[Work - alex-home]')
  expect(answer(dir, box)).toMatchObject({
    version: 1,
    state: 'profile',
    account: { login: 'alex-home', basis: 'preference' },
  })
})

test('a wrong option exits 2; an unreadable project only shows a doubt', () => {
  const box = sandbox()
  expect(prompt(box.home, box, '--style', 'nope').status).toBe(2)
  const dir = box.repo()
  writeFileSync(join(dir, '.git', 'config'), '[broken')
  const result = prompt(dir, box, '--plain')
  expect(result).toMatchObject({ status: 0, stderr: '' })
  expect(result.stdout).not.toMatch(/Alex|Work|\n/)
})

test('without Git there is no output and no trace', () => {
  const box = sandbox()
  const dir = box.repo()
  const rest = Object.entries(box.env).filter(([k]) => !/^path$/i.test(k))
  const env = { ...Object.fromEntries(rest), PATH: box.home }
  expect(node(dir, env, CLI, 'prompt')).toEqual({ status: 0, stdout: '', stderr: '' })
})

describe('says the same account as the full reading', () => {
  test.each<[string, (box: Sandbox, dir: string) => string | undefined]>([
    ['no manager', () => undefined],
    ['credential.username', (b, d) => b.git(d, 'config', 'credential.username', 'alex-home')],
    [
      'account for one address',
      (b, d) => b.git(d, 'config', 'credential.https://github.com.username', 'alex-home'),
    ],
    [
      'account of another host',
      (b, d) => b.git(d, 'config', 'credential.https://gitlab.com.username', 'alex-home'),
    ],
    [
      'user in the address',
      (b, d) => b.git(d, 'remote', 'set-url', 'origin', 'https://sam@github.com/a/b'),
    ],
    ['SSH', (b, d) => b.git(d, 'remote', 'set-url', 'origin', 'git@github.com:demo/shop.git')],
    [
      'push to another address',
      (b, d) => b.git(d, 'remote', 'set-url', '--push', 'origin', 'https://eve@github.com/a/b'),
    ],
    [
      'insteadOf',
      (b, d) => {
        b.git(d, 'config', 'url.https://kim@github.com/.insteadOf', 'gh:')
        return b.git(d, 'remote', 'set-url', 'origin', 'gh:demo/shop')
      },
    ],
    [
      'pushRemote of the branch',
      (b, d) => {
        b.git(d, 'remote', 'add', 'fork', 'https://fork@github.com/f/shop')
        return b.git(d, 'config', 'branch.main.pushRemote', 'fork')
      },
    ],
    [
      'includeIf',
      (b, d) => {
        writeFileSync(
          join(b.home, 'extra'),
          '[credential]\n\tusername = included\n[user]\n\tname = Inc\n',
        )
        return b.git(
          d,
          'config',
          '--global',
          `includeIf.gitdir:${d.replaceAll('\\', '/')}/.path`,
          'extra',
        )
      },
    ],
    [
      'environment',
      (b) => {
        b.env['GIT_CONFIG_COUNT'] = '1'
        b.env['GIT_CONFIG_KEY_0'] = 'credential.username'
        b.env['GIT_CONFIG_VALUE_0'] = 'from-env'
        return undefined
      },
    ],
  ])('%s', (_, change) => {
    const box = sandbox()
    const dir = withRemote(box)
    change(box, dir)
    const { push } = JSON.parse(node(dir, box.env, CLI, 'status', '--json').stdout) as Status
    const shown = answer(dir, box)
    expect(shown.account).toEqual(push.account)
    expect(shown.transport).toBe(push.transport)
  })
})

test('worktrees with their own settings, submodules and folders with spaces', () => {
  const box = sandbox()
  saveProfiles(
    box,
    work,
    sampleProfile({ id: 'b', name: 'Other', github: null, email: 'o@o.example' }),
  )
  const dir = withRemote(box, 'main repo ñ')
  box.git(dir, 'config', 'credential.username', 'alex-home')
  box.git(dir, 'commit', '-q', '--allow-empty', '-m', 'x')
  const tree = join(box.root, 'tree 😀')
  box.git(dir, 'worktree', 'add', '-q', '--detach', tree)
  box.git(dir, 'config', 'extensions.worktreeConfig', 'true')
  box.git(tree, 'config', '--worktree', 'user.email', 'o@o.example')
  expect(answer(dir, box).profile?.name).toBe('Work')
  expect(answer(tree, box).profile?.name).toBe('Other')
  const watched = prompt(tree, box, '--hook', '--always').stdout
  expect(watched).toContain('config.worktree')

  box.git(dir, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', dir, 'sub mod')
  box.git(join(dir, 'sub mod'), 'config', 'user.name', 'Alex Rivera')
  box.git(join(dir, 'sub mod'), 'config', 'user.email', 'o@o.example')
  expect(answer(join(dir, 'sub mod'), box).profile?.name).toBe('Other')
})

test('nothing of the project runs, nothing is written and no secret is shown', () => {
  const box = sandbox()
  const dir = withRemote(box)
  const trap = join(box.root, 'ran').replaceAll('\\', '/')
  box.git(dir, 'config', 'credential.helper', `!touch '${trap}'; echo password=SECRET`)
  box.git(dir, 'config', 'core.fsmonitor', `touch '${trap}'`)
  box.git(dir, 'config', 'alias.config', `!touch '${trap}'`)
  box.git(dir, 'remote', 'set-url', 'origin', 'https://eve:SECRET@github.com/a/b')
  box.env['GH_TOKEN'] = 'SECRET-TOKEN'
  const files = () =>
    (readdirSync(box.root, { recursive: true }) as string[])
      .map((f) => `${f} ${statSync(join(box.root, f)).mtimeMs}`)
      .sort()
  const before = files()
  const out = ['--json', '--hook', '--plain'].map((o) =>
    prompt(dir, box, o, ...(o === '--hook' ? ['--always'] : [])),
  )
  expect(files()).toEqual(before)
  expect(existsSync(trap)).toBe(false)
  for (const { stdout, stderr } of out) expect(stdout + stderr).not.toContain('SECRET')
  expect(out[0]?.stdout).toContain('EMBEDDED')
})

test('the hook answer is off until it is turned on, and names what to watch', () => {
  const box = sandbox()
  const dir = withRemote(box)
  const off = prompt(dir, box, '--hook').stdout.split('\n')
  expect(off.slice(0, 6)).toEqual([PROTOCOL, 'prompt', '', '', '', ''])
  expect(off[6]).toContain('terminal.json')
  const on = prompt(dir, box, '--hook', '--always').stdout.split('\n')
  expect(on[2]).not.toBe('')
  expect(on[5]).toMatch(/^[│|]$/)
  for (const name of ['HEAD', 'config', 'profiles.json', 'gitconfig'])
    expect(on.slice(6).some((f) => f.endsWith(name))).toBe(true)
})

test('damaged files of GitFlip never break it', () => {
  const box = sandbox()
  const dir = withRemote(box)
  const { config } = storePaths(box.env)
  mkdirSync(config, { recursive: true })
  for (const text of [
    '{',
    '[]',
    '{"version":99,"profiles":[1]}',
    '{"version":1,"profiles":{"a":1}}',
  ]) {
    writeFileSync(join(config, 'profiles.json'), text)
    writeFileSync(join(config, 'terminal.json'), text)
    expect(answer(dir, box).state).toBe('none')
    expect(readFileSync(join(config, 'terminal.json'), 'utf8')).toBe(text)
  }
})

test('starts without the interface, the validator or the catalogs', () => {
  const box = sandbox()
  const dir = withRemote(box)
  const spy = `import{registerHooks}from'node:module';registerHooks({load(u,c,n){console.error(u);return n(u,c)}})`
  const args = [
    '--import',
    `data:text/javascript,${encodeURIComponent(spy)}`,
    CLI,
    'prompt',
    '--plain',
  ]
  const { stdout, stderr } = node(dir, box.env, ...args)
  expect(stdout).not.toBe('')
  expect(stderr).toContain('prompt.js')
  expect(stderr).not.toMatch(/node_modules|main\.js|store\.js|\.json|App\.js|session\.js/)
})
