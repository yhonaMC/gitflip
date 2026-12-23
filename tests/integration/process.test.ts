import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { expect, test } from 'vitest'
import { createRunner, directGit, findExecutable } from '../../src/adapters/process.js'
import { sandbox } from './sandbox.js'

const nodeDir = dirname(process.execPath)
const node = (code: string, options = {}) => {
  const box = sandbox()
  return createRunner({ cwd: box.root, env: { ...box.env, PATH: nodeDir } })(
    'node',
    ['-e', code],
    options,
  )
}

test('ignores relative PATH entries, so a project cannot supply its own git', () => {
  const box = sandbox()
  const name = process.platform === 'win32' ? 'fake.exe' : 'fake'
  mkdirSync(join(box.root, 'bin'))
  const file = join(box.root, 'bin', name)
  writeFileSync(file, '')
  chmodSync(file, 0o755)
  expect(findExecutable('fake', { PATH: ['.', '', 'bin'].join(delimiter) })).toBeNull()
  expect(findExecutable('fake', { Path: join(box.root, 'bin') })).toBe(file)
})

test('a binary in the working folder is not run', async () => {
  const box = sandbox()
  copyFileSync(process.execPath, join(box.root, process.platform === 'win32' ? 'gh.exe' : 'gh'))
  const run = createRunner({ cwd: box.root, env: { PATH: '' } })
  expect(await run('gh', ['--version'])).toMatchObject({ ok: false, reason: 'missing' })
})

test('passes arguments literally, without a shell', async () => {
  const box = sandbox()
  const run = createRunner({ cwd: box.root, env: { ...box.env, PATH: nodeDir } })
  const args = ['a b', '$(echo x)', '"; exit 1', '%PATH%', 'ñ']
  const result = await run('node', [
    '-e',
    'console.log(JSON.stringify(process.argv.slice(1)))',
    ...args,
  ])
  expect(JSON.parse(result.stdout)).toEqual(args)
})

test('stops at the time limit', async () => {
  expect(await node('setInterval(()=>{},1000)', { timeoutMs: 300 })).toMatchObject({
    ok: false,
    reason: 'timeout',
  })
})

test('can be cancelled', async () => {
  const signal = AbortSignal.timeout(200)
  expect(await node('setInterval(()=>{},1000)', { signal })).toMatchObject({
    ok: false,
    reason: 'cancelled',
  })
})

test('reports the exit code, and limits output', async () => {
  expect(await node('process.exit(3)')).toMatchObject({ ok: false, reason: 'failed', code: 3 })
  expect(await node("process.stdout.write('x'.repeat(3e6))")).toMatchObject({ ok: false })
})

test('per-call variables reach only that call', async () => {
  const box = sandbox()
  const run = createRunner({ cwd: box.root, env: { ...box.env, PATH: nodeDir } })
  const show = ['-e', 'process.stdout.write(process.env.GH_TOKEN ?? "none")']
  expect((await run('node', show, { env: { GH_TOKEN: 'fake' } })).stdout).toBe('fake')
  expect((await run('node', show)).stdout).toBe('none')
})

test('children cannot prompt, trace or send telemetry', async () => {
  const box = sandbox()
  const env = { ...box.env, PATH: nodeDir, GH_FORCE_TTY: '1', GH_DEBUG: 'api', LC_ALL: 'es_ES' }
  const run = createRunner({ cwd: box.root, env })
  const seen = JSON.parse(
    (await run('node', ['-e', 'console.log(JSON.stringify(process.env))'])).stdout,
  ) as Record<string, string>
  expect(seen).toMatchObject({
    LC_ALL: 'C',
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GH_PROMPT_DISABLED: '1',
    GH_TELEMETRY: 'false',
  })
  expect(seen).not.toHaveProperty('GH_FORCE_TTY')
  expect(seen).not.toHaveProperty('GH_DEBUG')
})

test.skipIf(process.platform !== 'win32')(
  'the Git behind the launcher of Windows reads the same settings',
  () => {
    const box = sandbox()
    const dir = box.repo()
    // Without the variables of the test, so that the files of the installation count too.
    const hidden = ['HOME', 'GIT_CONFIG_NOSYSTEM', 'GIT_CONFIG_GLOBAL']
    const env = Object.fromEntries(Object.entries(box.env).filter(([k]) => !hidden.includes(k)))
    const read = (git: string) =>
      execFileSync(git, ['config', '--list', '--show-origin', '--show-scope', '-z'], {
        cwd: dir,
        env,
        encoding: 'utf8',
      })
    expect(read(directGit(env))).toBe(read('git'))
    expect(directGit({ PATH: '' })).toBe('git')
  },
)
