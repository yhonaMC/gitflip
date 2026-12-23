import stringWidth from 'string-width'
import { expect, test, vi } from 'vitest'
import type { Installed } from '../../src/app/terminal.js'
import { DEFAULT_PREFERENCES } from '../../src/core/indicator.js'
import type { TerminalState } from '../../src/ui/terminal-views.js'
import { sampleTerminal } from '../fixtures.js'
import { open, openWith } from './harness.js'

const settings = async (app: ReturnType<typeof open>) => {
  await app.sees('› ')
  await app.choose('Ajustes')
  await app.choose('Integración con la terminal')
  await app.sees('Motor de prompt')
}

test('from Settings to an installed integration, and back to nothing', async () => {
  const terminal = sampleTerminal()
  const install = vi.spyOn(terminal, 'install')
  const app = open({ terminal })
  await settings(app)
  expect(app.frame()).toContain('Windows Terminal')
  expect(app.frame()).toContain('Sin instalar')

  await app.choose('Activar integración')
  await app.sees('› PowerShell 7')
  expect(app.frame()).toContain('la que usas ahora')
  expect(app.frame()).toMatch(/Zsh +experimental/)
  await app.press('enter')

  await app.sees('Elige un estilo')
  expect(app.frame()).toContain('Perfil y cuenta de GitHub.')
  // The preview follows the selection before anything is saved.
  await app.focus('Detallado')
  expect(app.frame()).toMatch(/ejemplo\s+● Personal · alex-home · HTTPS/)
  await app.press('enter')

  await app.sees('Revisa antes de activar')
  expect(app.frame()).toContain('# >>> gitflip managed integration >>>')
  expect(app.frame()).toContain('se añaden tres líneas al final')
  // Nothing is written by pressing Enter without reading.
  expect(app.focused()).toBe('Cancelar')
  expect(install).not.toHaveBeenCalled()
  await app.choose('Activar integración')
  await app.sees('Abre una terminal nueva')
  expect(install).toHaveBeenCalledWith(expect.anything(), {
    style: 'detailed',
    placement: 'prompt',
  })

  await app.choose('Integración con la terminal')
  await app.sees('Comprobar integración')
  expect(app.frame()).toMatch(/Estado +Instalada y activa/)
  await app.choose('Desactivar integración')
  await app.sees('Indicador oculto')
  await app.choose('Volver a mostrar')
  await app.sees('El indicador se muestra otra vez')
  await app.choose('Comprobar integración')
  await app.sees('9 ms')
  await app.press('esc')
  await app.choose('Desinstalar integración')
  expect(app.focused()).toBe('Cancelar')
  await app.choose('Desinstalar de PowerShell 7')
  await app.sees('Integración desinstalada correctamente.')
  expect(app.frame()).toContain('Quitamos las líneas de GitFlip')
  expect(app.frame()).toMatch(/Se conserva[^]*Tus perfiles/)
  expect(app.frame()).toContain('Abre una nueva')
  await app.choose('Integración con la terminal')
  await app.sees('Motor de prompt')
  expect(app.frame()).toMatch(/Estado +Sin instalar/)
  // The style chosen before is still there.
  expect(app.frame()).toMatch(/Estilo +Detallado/)
})

const install = { shell: 'pwsh', file: '/x', state: 'ok' } as const
test.each<[string, Partial<TerminalState['detected']>, Installed[], boolean, string, string]>([
  ['nothing', {}, [], false, 'Sin instalar', 'Sin indicador'],
  [
    'on here',
    { session: 'installed' },
    [install],
    true,
    'Instalada y activa',
    'Muestra el indicador',
  ],
  ['files only', {}, [install], true, 'Instalada y activa', 'Todavía no'],
  ['off', { session: 'installed' }, [install], false, 'Instalada y desactivada', 'pero oculto'],
  ['one session', { session: 'temporary' }, [], false, 'Activación temporal', 'Solo hasta'],
  ['damaged', {}, [{ ...install, state: 'stale' }], true, 'Configuración incompleta', 'Todavía no'],
  ['other shell', { shell: null, unsupported: 'CMD' }, [], false, 'no compatible', 'Sin indicador'],
  [
    'unknown',
    { shell: null, session: 'unknown' },
    [install],
    true,
    'Instalada y activa',
    'No se puede saber',
  ],
  [
    'removed, still loaded',
    { session: 'installed' },
    [],
    false,
    'Sin instalar',
    'hasta que la cierres',
  ],
])('state: %s', async (_, detected, installed, enabled, state, session) => {
  const sample = sampleTerminal()
  const terminal = sampleTerminal({
    detect: async () => ({ ...(await sample.detect()), ...detected }),
    installed: () => Promise.resolve(installed),
    load: () =>
      Promise.resolve({ ok: true, terminal: { ...DEFAULT_PREFERENCES, enabled, installs: [] } }),
  })
  const app = openWith({ services: { terminal }, start: { page: 'terminal' } })
  await app.sees('Motor de prompt')
  expect(app.frame()).toMatch(new RegExp(`Estado +.*${state}`))
  expect(app.frame()).toMatch(new RegExp(`Esta terminal +.*${session}`))
})

test('Warp: says where its prompt is chosen, and only there', async () => {
  const sample = sampleTerminal()
  const detect = async () => ({ ...(await sample.detect()), terminal: 'Warp' })
  const app = openWith({
    services: { terminal: sampleTerminal({ detect }) },
    start: { page: 'terminal' },
  })
  await app.sees('Shell (PS1)')
  const other = openWith({ start: { page: 'terminal' } })
  await other.sees('Motor de prompt')
  expect(other.frame()).not.toContain('Shell (PS1)')
})

test('with an engine, asks where to show it and gives the lines to copy', async () => {
  const detected = {
    shell: 'zsh',
    unsupported: null,
    session: 'none',
    available: ['zsh'],
    terminal: null,
    engine: 'starship',
  } as const
  const terminal = sampleTerminal({
    detect: () => Promise.resolve({ ...detected, available: [...detected.available] }),
  })
  const app = open({ terminal })
  await settings(app)
  expect(app.frame()).toMatch(/Terminal +No se puede saber/)
  await app.choose('Activar integración')
  await app.press('enter')
  await app.sees('Elige un estilo')
  await app.press('enter')
  await app.sees('Usas Starship')
  await app.choose('Dentro de Starship')
  await app.sees('Revisa antes de activar')
  await app.choose('Activar integración')
  await app.sees('[env_var.GITFLIP_PROMPT]')
})

test('customizing is tried first and saved only when asked', async () => {
  const terminal = sampleTerminal()
  const save = vi.spyOn(terminal, 'save')
  const app = open({ terminal })
  await settings(app)
  await app.choose('Personalizar indicador')
  await app.focus('Símbolos')
  await app.press('enter')
  await app.press('enter')
  await app.sees('[Personal · alex-home]')
  expect(save).not.toHaveBeenCalled()
  await app.choose('Guardar')
  await app.sees('Guardado')
  expect(save).toHaveBeenCalledWith({ symbols: 'ascii', color: 'profile' })
})

test('a plan that cannot go on explains why and offers no confirmation', async () => {
  const plan = () => Promise.resolve({ ok: false, error: 'POLICY' } as const)
  const app = openWith({
    services: { terminal: sampleTerminal({ plan }) },
    lang: 'en',
    start: { page: 'termStyle', setup: { shell: 'powershell', change: {} } },
  })
  await app.sees('Choose a style')
  await app.press('enter')
  await app.sees('execution policy')
  expect(app.frame()).toContain('Nothing')
  expect(app.frame()).not.toContain('Turn on the integration')
})

test('damaged preferences can be set aside', async () => {
  const load = () => Promise.resolve({ ok: false, error: 'DAMAGED' } as const)
  const app = open({ terminal: sampleTerminal({ load }) })
  await app.sees('› ')
  await app.choose('Ajustes')
  await app.choose('Integración con la terminal')
  await app.sees('dañado')
  expect(app.frame()).toContain('Apartar el archivo')
})

test.each([80, 60, 40, 37])('every page fits in %i columns', async (columns) => {
  for (const page of ['terminal', 'termShell', 'termStyle', 'termConfig', 'termHelp'] as const) {
    const app = openWith({ start: { page } }, { columns, rows: 60 })
    await vi.waitFor(() => {
      expect(app.frame()).not.toContain('Leyendo')
      expect(app.focused()).not.toBe('')
    })
    for (const line of app.frame().split('\n'))
      expect(stringWidth(line)).toBeLessThanOrEqual(columns)
    app.unmount()
  }
})
