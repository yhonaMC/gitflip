import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { SHELLS, type Shell } from '../../src/adapters/shell/hooks.js'
import { createStore, storePaths } from '../../src/adapters/store.js'
import { createTerminal } from '../../src/app/terminal.js'
import { BEGIN, END } from '../../src/core/block.js'
import { ok, runner, sandbox, type Sandbox } from './sandbox.js'

const CLI = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))

function setup(box: Sandbox = sandbox()) {
  const paths = storePaths(box.env)
  const real = runner(box, box.home)
  const store = createStore(paths)
  let policy = 'RemoteSigned'
  const file = join(box.root, 'Documentos ñ', 'profile.ps1')
  const service = createTerminal({
    // PowerShell would name the real profile of this computer, so its answer is a double.
    run: (tool, args, options) =>
      tool === 'powershell' || tool === 'pwsh'
        ? Promise.resolve(ok(Buffer.from(`${file}\n${policy}`).toString('base64')))
        : real(tool, args, options),
    env: box.env,
    cwd: box.home,
    paths,
    store,
    program: { node: process.execPath, cli: CLI },
  })
  const plan = async (shell: Shell, chosen: string) => {
    const result = await service.plan(shell, chosen)
    if (!result.ok) throw new Error(result.error)
    return result.plan
  }
  const install = async (shell: Shell, chosen: string) =>
    service.install(await plan(shell, chosen), { style: 'compact' })
  return { box, paths, store, service, file, plan, install, setPolicy: (p: string) => (policy = p) }
}
const write = (box: Sandbox, name: string, data: string | Buffer) => {
  const file = join(box.root, name)
  writeFileSync(file, data)
  return file
}

describe.each(SHELLS)('%s', (shell) => {
  test('installs once, keeps everything and leaves the same bytes', async () => {
    const { box, paths, service, install } = setup()
    const before = Buffer.from('\ufeff# mío\r\nset x 1\r\nlast', 'utf8')
    const file = write(box, 'rc file', before)
    expect(await install(shell, file)).toEqual({ ok: true })
    const once = readFileSync(file)
    expect(once.subarray(0, before.length).equals(before)).toBe(true)
    expect(await install(shell, file)).toEqual({ ok: true })
    expect(readFileSync(file).equals(once)).toBe(true)
    expect(await service.installed()).toEqual([{ shell, file, state: 'ok' }])
    const checks = await service.check()
    expect(checks.filter((c) => c.level !== 'ok')).toEqual([])
    // The name of the person is not written in a file that is often shared.
    expect(once.toString()).not.toContain(box.home)

    expect(await service.uninstall(shell)).toEqual({
      ok: true,
      removed: [{ file, deleted: false }],
    })
    expect(readFileSync(file).equals(before)).toBe(true)
    expect(existsSync(join(paths.config, 'shell'))).toBe(false)
    // The style survives, for the next installation.
    expect(await service.load()).toMatchObject({
      terminal: { enabled: false, style: 'compact', installs: [] },
    })
    expect(await service.uninstall('bash')).toEqual({ ok: false, error: 'NOT_INSTALLED' })
  })
})

test.each(['powershell', 'pwsh'] as const)('%s finds the script from a variable', async (shell) => {
  const { box, plan } = setup()
  const { lines } = await plan(shell, join(box.root, 'profile.ps1'))
  const path =
    process.platform === 'win32'
      ? String.raw`"$env:APPDATA\GitFlip\shell\gitflip.ps1"`
      : process.platform === 'darwin'
        ? "($env:HOME + '/Library/Preferences/gitflip/shell/gitflip.ps1')"
        : "($env:HOME + '/gitflip/shell/gitflip.ps1')"
  expect(lines[1]).toBe(`if (Test-Path -LiteralPath ${path}) { . ${path} }`)
})

test('a file GitFlip created goes away only while it has nothing else', async () => {
  const { box, service, install } = setup()
  const file = join(box.root, 'new', 'profile')
  await install('zsh', file)
  expect(await service.uninstall('zsh')).toEqual({ ok: true, removed: [{ file, deleted: true }] })
  expect(existsSync(file)).toBe(false)
  await install('zsh', file)
  writeFileSync(file, readFileSync(file, 'utf8') + 'alias x=y\n')
  await service.uninstall('zsh')
  expect(readFileSync(file, 'utf8')).toBe('alias x=y\n')
})

test('PowerShell says where its file is, and its policy is respected', async () => {
  const { service, file, setPolicy } = setup()
  expect(await service.plan('pwsh')).toMatchObject({ ok: true, plan: { file, before: null } })
  setPolicy('Restricted')
  expect(await service.plan('pwsh')).toEqual({ ok: false, error: 'POLICY' })
  expect(existsSync(file)).toBe(false)
})

test('nothing is written when the file changed after the review', async () => {
  const { box, store, service, plan } = setup()
  const file = write(box, 'rc', 'a\n')
  const reviewed = await plan('bash', file)
  writeFileSync(file, 'a\nb\n')
  expect(await service.install(reviewed, {})).toEqual({ ok: false, error: 'CHANGED' })
  expect(readFileSync(file, 'utf8')).toBe('a\nb\n')
  expect(await store.readTerminal()).toMatchObject({ enabled: false, installs: [] })
})

test('altered lines stop an installation, and removing keeps what was added', async () => {
  const { box, service, install } = setup()
  const file = write(box, 'rc', 'a\n')
  await install('bash', file)
  writeFileSync(file, readFileSync(file, 'utf8').replace(END, `mine\n${END}`))
  expect(await service.plan('bash', file)).toEqual({ ok: false, error: 'ALTERED' })
  expect(await service.check()).toContainEqual(expect.objectContaining({ code: 'ALTERED' }))
  await service.uninstall('bash')
  expect(readFileSync(file, 'utf8')).toBe('a\nmine\n')
})

test('an incomplete block is left alone, with an explanation', async () => {
  const { box, service, install } = setup()
  const file = write(box, 'rc', 'a\n')
  await install('bash', file)
  const broken = readFileSync(file, 'utf8').replace(END + '\n', '')
  writeFileSync(file, broken)
  expect(await service.uninstall('bash')).toEqual({ ok: false, error: 'BROKEN' })
  expect(await service.plan('bash', file)).toEqual({ ok: false, error: 'BROKEN' })
  expect(readFileSync(file, 'utf8')).toBe(broken)
})

test('an installation stopped halfway is noticed and can be finished', async () => {
  const { box, store, service, install } = setup()
  const file = write(box, 'rc', 'a\n')
  const terminal = await store.readTerminal()
  const installs = [{ shell: 'bash' as const, file, created: false }]
  await store.writeTerminal({ ...terminal, enabled: true, installs })
  expect(await service.check()).toContainEqual(expect.objectContaining({ code: 'GONE' }))
  expect(await install('bash', file)).toEqual({ ok: true })
  expect((await service.check()).every((c) => c.level === 'ok')).toBe(true)
  await service.uninstall('bash')
  expect(readFileSync(file, 'utf8')).toBe('a\n')
})

test.each([
  ['UTF-8, CRLF', '# señal ñ 中\r\nSet-Alias g git # mío\r\n'],
  ['UTF-8 with BOM', '\ufeff# señal\r\nfunction f { 1 }\r\n'],
  ['mixed line ends, none at the end', 'a\r\nb\n# c'],
  ['empty', ''],
])('five rounds of installing leave the same bytes: %s', async (_, text) => {
  const { box, service, install } = setup()
  const file = write(box, 'profile.ps1', text)
  for (let i = 0; i < 5; i++) {
    expect(await install('powershell', file)).toEqual({ ok: true })
    expect(await service.uninstall('powershell')).toMatchObject({ ok: true })
    expect(readFileSync(file, 'utf8')).toBe(text)
  }
})

test.skipIf(process.getuid?.() === 0)(
  'a read-only file is respected, and the preferences do not claim otherwise',
  async () => {
    const { box, service, plan, install } = setup()
    const file = write(box, 'rc', 'a\n')
    const reviewed = await plan('bash', file)
    chmodSync(file, 0o444)
    expect(await service.install(reviewed, {})).toEqual({ ok: false, error: 'PERMISSION' })
    expect(await service.installed()).toEqual([])
    chmodSync(file, 0o644)
    await install('bash', file)
    const installed = readFileSync(file, 'utf8')
    chmodSync(file, 0o444)
    expect(await service.uninstall('bash')).toEqual({ ok: false, error: 'PERMISSION' })
    expect(readFileSync(file, 'utf8')).toBe(installed)
    expect(await service.installed()).toHaveLength(1)
    chmodSync(file, 0o644)
  },
)

test('a missing script, or one from another Node or folder, is noticed and repaired', async () => {
  const { box, paths, store, service, install } = setup()
  const file = write(box, 'rc', 'a\n')
  await install('bash', file)
  const script = join(paths.config, 'shell', 'gitflip.bash')
  const states = async () => (await service.installed()).map((i) => i.state)
  rmSync(script)
  expect(await states()).toEqual(['stale'])
  expect(await service.check()).toContainEqual(expect.objectContaining({ code: 'STALE' }))
  expect(await install('bash', file)).toEqual({ ok: true })
  expect(await states()).toEqual(['ok'])

  // The same files, read by a GitFlip that now lives somewhere else.
  const moved = createTerminal({
    run: runner(box, box.home),
    env: box.env,
    cwd: box.home,
    paths,
    store,
    program: { node: join(box.root, 'node-26'), cli: CLI },
  })
  expect(await moved.installed()).toEqual([{ shell: 'bash', file, state: 'stale' }])
  expect(await moved.uninstall('bash')).toMatchObject({ ok: true })
  expect(readFileSync(file, 'utf8')).toBe('a\n')
})

test('a file deleted by the person does not stop uninstalling', async () => {
  const { box, service, install } = setup()
  const file = write(box, 'rc', 'a\n')
  await install('bash', file)
  rmSync(file)
  expect(await service.uninstall('bash')).toEqual({ ok: true, removed: [] })
  expect(existsSync(file)).toBe(false)
})

test('several shells at once; removing one keeps the others and the preferences', async () => {
  const { box, service, install } = setup()
  const [one, two] = [write(box, 'one', '1\n'), write(box, 'two', '2\n')]
  await install('powershell', one)
  await install('pwsh', two)
  await service.save({ style: 'detailed', enabled: false })
  await service.uninstall('powershell')
  expect(readFileSync(one, 'utf8')).toBe('1\n')
  expect(await service.installed()).toEqual([{ shell: 'pwsh', file: two, state: 'ok' }])
  expect(await service.load()).toMatchObject({ terminal: { style: 'detailed', enabled: false } })
  expect((await service.check()).filter((c) => c.level === 'error')).toEqual([])
})

test('damaged preferences are reported, kept, and can be set aside', async () => {
  const { box, paths, service, plan } = setup()
  mkdirSync(paths.config, { recursive: true })
  writeFileSync(join(paths.config, 'terminal.json'), '{"version":1,"style":"x"}')
  const file = write(box, 'rc', 'a\n')
  expect(await service.load()).toEqual({ ok: false, error: 'DAMAGED' })
  expect(await service.install(await plan('bash', file), {})).toEqual({
    ok: false,
    error: 'DAMAGED',
  })
  expect(readFileSync(file, 'utf8')).toBe('a\n')
  expect(await service.setAside()).toEqual({ ok: true })
  expect(await service.load()).toMatchObject({ ok: true, terminal: { enabled: false } })
})

test('an engine that starts after GitFlip is pointed out', async () => {
  const { box, service, install } = setup()
  const file = write(box, 'rc', 'a\n')
  await install('bash', file)
  writeFileSync(file, readFileSync(file, 'utf8') + 'eval "$(starship init bash)"\n')
  expect(await service.check()).toContainEqual(expect.objectContaining({ code: 'ORDER' }))
})

test.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
  'keeps the permissions, and a folder without them changes nothing',
  async () => {
    const { statSync } = await import('node:fs')
    const { box, service, install, plan } = setup()
    const file = write(box, 'rc', 'a\n')
    chmodSync(file, 0o640)
    await install('bash', file)
    expect(statSync(file).mode & 0o777).toBe(0o640)
    await service.uninstall('bash')

    const locked = join(box.root, 'locked')
    mkdirSync(locked)
    writeFileSync(join(locked, 'rc'), 'a\n')
    const reviewed = await plan('bash', join(locked, 'rc'))
    chmodSync(locked, 0o500)
    expect(await service.install(reviewed, {})).toEqual({ ok: false, error: 'PERMISSION' })
    chmodSync(locked, 0o700)
    expect(readFileSync(join(locked, 'rc'), 'utf8')).toBe('a\n')
  },
)

describe('commands', () => {
  const gitflip = (box: Sandbox, ...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, 'shell', ...args], {
      cwd: box.home,
      env: box.env,
      input: '',
      encoding: 'utf8',
    })
    return { status, stdout, stderr }
  }
  test('nothing is installed without a terminal to confirm', () => {
    const { box, paths } = setup()
    for (const args of [['install'], ['install', '--shell', 'bash'], ['uninstall']])
      expect(gitflip(box, ...args)).toMatchObject({ status: 2, stdout: '' })
    expect(gitflip(box, 'enable')).toMatchObject({ status: 1, stdout: '' })
    expect(existsSync(paths.config)).toBe(false)
    expect(existsSync(join(box.home, '.bashrc'))).toBe(false)
  })
  test('off and on again, without touching the file', async () => {
    const { box, service, install } = setup()
    const file = write(box, 'rc', 'a\n')
    await install('bash', file)
    const installed = readFileSync(file, 'utf8')
    expect(installed).toContain(BEGIN)
    expect(gitflip(box, 'disable').status).toBe(0)
    expect(await service.load()).toMatchObject({ terminal: { enabled: false } })
    expect(gitflip(box, 'enable').status).toBe(0)
    expect(await service.load()).toMatchObject({ terminal: { enabled: true } })
    expect(readFileSync(file, 'utf8')).toBe(installed)
  })
  test('status and doctor are documents; init and config are only text', () => {
    const { box } = setup()
    expect(JSON.parse(gitflip(box, 'status', '--json').stdout)).toMatchObject({
      version: 1,
      preferences: { enabled: false, style: 'compact' },
      installed: [],
    })
    expect(JSON.parse(gitflip(box, 'doctor', '--json').stdout)).toMatchObject({ version: 1 })
    expect(gitflip(box, 'init', '--shell', 'fish').stdout).toContain('--always')
    expect(gitflip(box, 'config', 'starship').stdout).toContain('[env_var.GITFLIP_PROMPT]')
    expect(JSON.parse(gitflip(box, 'config', 'oh-my-posh').stdout)).toMatchObject({ type: 'text' })
    expect(gitflip(box, 'preview').stdout).toContain('alex-home')
  })
  test.each([
    [['nope']],
    [['init']],
    [['config', 'nope']],
    [['install', '--shell', 'cmd']],
    [['status', '--file', 'x']],
    [['preview', '--json']],
  ])('usage: %j', (args) => {
    expect(gitflip(sandbox(), ...args).status).toBe(2)
  })
})
