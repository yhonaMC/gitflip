import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { storePaths } from '../../src/adapters/store.js'
import { sampleProfile } from '../fixtures.js'
import { sandbox } from './sandbox.js'

// Runs the compiled program: `npm run test:integration` builds first.
const CLI = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b/

function gitflip(cwd: string, env: Record<string, string>, ...args: string[]) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    env,
    input: '',
    encoding: 'utf8',
  })
  return { status, stdout, stderr }
}

test('help and version work outside Git, in both languages', () => {
  const { home, env } = sandbox()
  expect(gitflip(home, env, '--help')).toMatchObject({ status: 0, stderr: '' })
  expect(gitflip(home, env, '--help', '--lang', 'es').stdout).toContain('Códigos de salida')
  expect(gitflip(home, env, '--version').stdout).toMatch(/^\d+\.\d+\.\d+(-[\w.]+)?\n$/)
})

test('case 21: piped JSON is a single document, without ANSI or prompts', () => {
  const box = sandbox()
  const dir = box.repo()
  const { status, stdout, stderr } = gitflip(
    dir,
    { ...box.env, FORCE_COLOR: '1' },
    'status',
    '--json',
  )
  expect(status).toBe(0)
  expect(stderr).toBe('')
  expect(stdout).not.toMatch(ANSI)
  expect(JSON.parse(stdout)).toMatchObject({ version: 1, repository: 'demo-shop' })
})

test('every JSON answer is one document without colors, in and out of a project', () => {
  const box = sandbox()
  const env = { ...box.env, FORCE_COLOR: '3' }
  const commands = [['status'], ['doctor'], ['prompt'], ['shell', 'status'], ['shell', 'doctor']]
  for (const dir of [box.repo(), box.home])
    for (const command of commands) {
      const { stdout, stderr } = gitflip(dir, env, ...command, '--json')
      expect(stderr, command.join(' ')).toBe('')
      expect(stdout).not.toMatch(ANSI)
      expect(JSON.parse(stdout), command.join(' ')).toHaveProperty('version', 1)
    }
})

test('a reader that leaves early is not an error', async () => {
  const { home, env } = sandbox()
  for (const args of [['--help'], ['shell', 'init', '--shell', 'bash']]) {
    const child = spawn(process.execPath, [CLI, ...args], { cwd: home, env })
    let errors = ''
    child.stderr.setEncoding('utf8').on('data', (text: string) => (errors += text))
    child.stdout.destroy()
    expect(await new Promise((resolve) => child.on('close', resolve))).toBe(0)
    expect(errors).toBe('')
  }
})

test('prompt has the same help as the rest', () => {
  const { home, env } = sandbox()
  const help = gitflip(home, env, '--help')
  expect(gitflip(home, env, 'prompt', '--help')).toEqual(help)
  expect(gitflip(home, env, 'prompt', '--nope')).toMatchObject({ status: 2, stdout: '' })
})

test('without a terminal, the bare command prints the summary and ends', () => {
  const box = sandbox()
  const dir = box.repo()
  const bare = gitflip(dir, box.env)
  expect(bare).toMatchObject({ status: 0, stderr: '' })
  expect(bare.stdout).toContain('alex@work.example')
  expect(bare.stdout).not.toMatch(ANSI)
  expect(gitflip(dir, box.env, 'status').stdout).toBe(bare.stdout)
})

test('outside a project: exit 3, with a stable code in JSON', () => {
  const { home, env } = sandbox()
  const text = gitflip(home, env, 'status')
  expect(text).toMatchObject({ status: 3, stdout: '' })
  expect(text.stderr).toContain('does not contain a Git project')
  const json = gitflip(home, env, 'status', '--json')
  expect(json).toMatchObject({ status: 3, stderr: '' })
  expect(JSON.parse(json.stdout)).toMatchObject({ version: 1, error: { code: 'NOT_A_REPOSITORY' } })
})

test('case 2: without Git: exit 1 and installation help', () => {
  const box = sandbox()
  // Windows puts the parent PATH back when it is absent, so point it at an empty place.
  const rest = Object.entries(box.env).filter(([k]) => !/^path$/i.test(k))
  const env = { ...Object.fromEntries(rest), PATH: box.home }
  const result = gitflip(box.root, env, 'status')
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('git-scm.com')
})

test.each([[['use']], [['status', 'extra']], [['--json']], [['--lang', 'fr']], [['--nope']]])(
  'usage errors exit 2: %j',
  (args) => {
    const { home, env } = sandbox()
    expect(gitflip(home, env, ...args).status).toBe(2)
  },
)

test('usage errors with --json are still JSON', () => {
  const { home, env } = sandbox()
  const result = gitflip(home, env, 'status', '--json', '--nope')
  expect(result).toMatchObject({ status: 2, stderr: '' })
  expect(JSON.parse(result.stdout)).toMatchObject({ error: { code: 'USAGE' } })
})

test('writing commands need an interactive terminal and change nothing', () => {
  const box = sandbox()
  const dir = box.repo()
  const before = readFileSync(join(dir, '.git', 'config'), 'utf8')
  for (const args of [['add'], ['use'], ['use', 'personal'], ['undo']]) {
    const result = gitflip(dir, box.env, ...args)
    expect(result).toMatchObject({ status: 2, stdout: '' })
    expect(result.stderr).toContain('interactive terminal')
  }
  expect(readFileSync(join(dir, '.git', 'config'), 'utf8')).toBe(before)
})

test('profiles are printed in a pipe, and status names the one that matches', () => {
  const box = sandbox()
  const dir = box.repo()
  const { config } = storePaths(box.env)
  mkdirSync(config, { recursive: true })
  const profile = sampleProfile({ name: 'Trabajo', email: 'alex@work.example' })
  const file = join(config, 'profiles.json')
  writeFileSync(file, JSON.stringify({ version: 1, language: 'es', profiles: [profile] }))
  expect(gitflip(box.home, box.env, 'profiles').stdout).toBe(
    'Trabajo\talex@work.example\talex-home\n',
  )
  // The saved language applies, and an option wins over it.
  expect(gitflip(dir, box.env, 'status').stdout).toMatch(/Perfil +\* Trabajo +mismo autor/)
  expect(gitflip(dir, box.env, 'status', '--lang', 'en').stdout).toContain('same author')

  writeFileSync(file, 'broken')
  expect(gitflip(dir, box.env, 'profiles').status).toBe(1)
  expect(gitflip(dir, box.env, 'status')).toMatchObject({ status: 0, stderr: '' })
  expect(readFileSync(file, 'utf8')).toBe('broken')
})

test('doctor prints a versioned document without personal data or commands', () => {
  const box = sandbox()
  const dir = box.repo()
  box.git(dir, 'remote', 'add', 'origin', 'https://github.com/demo/shop.git')
  box.git(dir, 'config', 'credential.helper', '!echo password=SECRET')
  const { status, stdout, stderr } = gitflip(dir, box.env, 'doctor', '--json')
  expect({ status, stderr }).toEqual({ status: 0, stderr: '' })
  const report = JSON.parse(stdout) as { checks: { id: string; status: string; code: string }[] }
  expect(report).toMatchObject({ version: 1, summary: { error: 0 } })
  expect(report.checks.find((c) => c.id === 'switching')).toMatchObject({
    status: 'info',
    code: 'LOCAL_HELPER',
  })
  for (const text of ['SECRET', 'alex@work.example', 'Alex Rivera', box.root])
    expect(stdout).not.toContain(text)
  expect(gitflip(dir, box.env, 'doctor').stdout).toContain('Not verified')
})

test('doctor works outside a project, and exits 1 only when something is wrong', () => {
  const box = sandbox()
  expect(gitflip(box.home, box.env, 'doctor')).toMatchObject({ status: 0, stderr: '' })
  const dir = box.repo('bad', { identity: false })
  box.git(dir, 'config', 'user.useConfigOnly', 'true')
  const bad = gitflip(dir, box.env, 'doctor', '--json')
  expect(bad.status).toBe(1)
  expect(bad.stdout).toContain('AUTHOR_INCOMPLETE')
})
