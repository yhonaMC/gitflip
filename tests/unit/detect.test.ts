import { expect, test } from 'vitest'
import type { Env, Run } from '../../src/adapters/process.js'
import { detect, type Detected } from '../../src/adapters/shell/detect.js'

/** `tasklist` on Windows and `ps` elsewhere, for a process that does not exist. */
const from = (program: string, env: Env = {}) => {
  const run: Run = (tool) =>
    Promise.resolve({
      ok: true,
      stdout:
        tool === 'tasklist' ? `"${program}.exe","1","Console","1","9 K"\r\n` : `-${program}\n`,
    })
  return detect(run, { PATH: '', ...env }, 2 ** 30)
}
const loaded = (value: string) => ({ GITFLIP_SESSION: value })

test.each<[string, string, Env, Partial<Detected>]>([
  ['a known shell', 'pwsh', {}, { shell: 'pwsh', unsupported: null, session: 'none' }],
  ['loaded here', 'pwsh', loaded('pwsh:installed'), { session: 'installed' }],
  ['loaded for one session', 'bash', loaded('bash:temporary'), { session: 'temporary' }],
  ['inherited from another shell', 'bash', loaded('pwsh:installed'), { session: 'none' }],
  [
    'PowerShell 7 opened as powershell, which on Windows is another program',
    'powershell',
    loaded('pwsh:installed'),
    { shell: 'powershell', session: process.platform === 'win32' ? 'none' : 'installed' },
  ],
  ['powershell is not Bash', 'powershell', loaded('bash:installed'), { session: 'none' }],
  ['not a known value', 'bash', loaded('bash:$(id)'), { session: 'none' }],
  ['unknown program', 'node', loaded('bash:installed'), { shell: null, session: 'unknown' }],
  ['a shell without integration', 'cmd', {}, { shell: null, unsupported: 'CMD' }],
  ['npx, which uses CMD for everyone', 'cmd', { npm_execpath: 'x' }, { unsupported: null }],
  ['Warp', 'zsh', { TERM_PROGRAM: 'WarpTerminal' }, { terminal: 'Warp' }],
  ['an engine', 'zsh', { STARSHIP_SHELL: 'zsh' }, { engine: 'starship', terminal: null }],
])('%s', async (_, program, env, expected) => {
  expect(await from(program, env)).toMatchObject(expected)
})

test('without an answer nothing is guessed', async () => {
  const run: Run = () =>
    Promise.resolve({ ok: false, reason: 'missing', code: null, stdout: '', stderr: '' })
  expect(await detect(run, { PATH: '' }, 2 ** 30)).toMatchObject({ shell: null, unsupported: null })
})
