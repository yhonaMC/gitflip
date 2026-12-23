import { describe, expect, test, vi } from 'vitest'
import type { GithubCheck } from '../../src/core/identity.js'
import type { Services } from '../../src/ui/session.js'
import { sampleStatus } from '../fixtures.js'
import { open, openWith, verified } from './harness.js'

test('opens Home, shows Details and returns to the same option', async () => {
  const app = open()
  await app.sees('Comprobar acceso')
  await app.choose('Ver detalles')
  await app.sees('Origen del correo')
  await app.press('esc')
  await app.sees('› Ver detalles')
  expect(app.onExit).not.toHaveBeenCalled()
  expect(app.check).not.toHaveBeenCalled()
})

test('Esc on Home exits with 0 and Ctrl+C with 130', async () => {
  const app = open()
  await app.sees('Comprobar acceso')
  await app.press('esc')
  // What stays in the terminal after leaving: the overview, without the menu.
  const [code, summary] = app.onExit.mock.lastCall ?? []
  expect(code).toBe(0)
  expect(summary).toContain('alex@work.example')
  expect(summary).not.toContain('Salir')
  await app.press('ctrlC')
  expect(app.onExit).toHaveBeenLastCalledWith(130)
})

test('selection wraps and Exit works', async () => {
  const app = open()
  await app.sees('Comprobar acceso')
  await app.press('up')
  await app.sees('› Salir')
  await app.press('enter')
  expect(app.onExit).toHaveBeenCalledWith(0, expect.any(String))
})

describe('GitHub check', () => {
  test('runs only on request and updates Home', async () => {
    const app = open()
    await app.sees('sin comprobar')
    expect(app.check).not.toHaveBeenCalled()
    await app.choose('Comprobar acceso')
    await app.sees('✓ alex-home')
    expect(app.check).toHaveBeenCalledOnce()
    await app.press('esc')
    await app.sees('alex-work  ✓ comprobada')
    await app.sees('› Ver acceso')
  })
  test('the result is kept, and repeated only when asked', async () => {
    const app = open()
    await app.sees('Comprobar acceso')
    await app.choose('Comprobar acceso')
    await app.sees('✓ alex-home')
    await app.press('esc')
    await app.press('enter')
    await app.sees('✓ alex-home')
    expect(app.check).toHaveBeenCalledOnce()
    await app.sees('› Volver\n')
    await app.press('down')
    await app.press('enter')
    await vi.waitFor(() => {
      expect(app.check).toHaveBeenCalledTimes(2)
    })
    await app.press('esc')
    await app.sees('Próximo commit')
  })
  test('a failure offers to try again first', async () => {
    const check = vi
      .fn<Services['check']>()
      .mockRejectedValueOnce(new Error('private detail'))
      .mockResolvedValue(verified)
    const app = open({ check })
    await app.sees('Comprobar acceso')
    await app.choose('Comprobar acceso')
    await app.sees('› Volver a comprobar')
    expect(app.frame()).not.toContain('private detail')
    await app.press('enter')
    await app.sees('✓ alex-home')
  })
  test('Esc cancels a slow query and ignores its late answer', async () => {
    let finish: (c: GithubCheck) => void = () => undefined
    let signal: AbortSignal | undefined
    const app = open({
      check: (_status, s) => {
        signal = s
        return new Promise((resolve) => (finish = resolve))
      },
    })
    await app.sees('Comprobar acceso')
    await app.choose('Comprobar acceso')
    await app.sees('Consultando GitHub…')
    await app.press('esc')
    await app.sees('Comprobar acceso')
    expect(signal?.aborted).toBe(true)
    finish(verified)
    await app.press('up')
    expect(app.frame()).toContain('sin comprobar')
  })
})

test('case 22: at 40 columns without color, focus stays visible and nothing overflows', async () => {
  const app = open({}, { columns: 40, rows: 30 })
  await app.sees('Comprobar acceso')
  // eslint-disable-next-line no-control-regex
  expect(app.frame()).not.toMatch(/\x1b/)
  for (const line of app.frame().split('\n')) expect(line.length).toBeLessThanOrEqual(40)
})

test('key hints never separate a key from its meaning', async () => {
  const app = openWith({ lang: 'en' }, { columns: 40, rows: 30 })
  await app.sees('Help')
  expect(app.frame()).toMatch(/^\? Help/m)
})

test('case 23: resizing keeps the selected option', async () => {
  const app = open()
  await app.sees('Comprobar acceso')
  await app.focus('Ver detalles')
  app.resize(40, 14)
  await app.sees('› Ver detalles')
  app.resize(100, 40)
  await app.sees('› Ver detalles')
})

test('short terminals page the content instead of losing it', async () => {
  const app = open({}, { columns: 40, rows: 17 })
  await app.sees('› Ver más')
  const seen = new Set<string>()
  for (let i = 0; i < 8; i++) {
    expect(app.frame().split('\n').length).toBeLessThan(17)
    for (const line of app.frame().split('\n')) seen.add(line.trim())
    await app.press('enter')
  }
  const all = [...seen].join(' ')
  for (const part of ['Próximo commit', 'Cuenta de envío', 'GitHub CLI', 'Acceso', 'quieres.'])
    expect(all).toContain(part)
})

test('menu labels wrap and are counted on very narrow windows', async () => {
  const app = open({}, { columns: 26, rows: 24 })
  await app.sees('Ver más')
  const lines = app.frame().split('\n')
  expect(lines.length).toBeLessThan(24)
  for (const line of lines) expect(line.length).toBeLessThan(26)
  expect(app.frame()).toMatch(/Comprobar acceso de mis\n {2}cuentas/)
})

test('reading errors can be retried', async () => {
  const inspect = vi
    .fn<Services['inspect']>()
    .mockRejectedValueOnce(new Error('private detail'))
    .mockResolvedValue({ ok: true, status: sampleStatus() })
  const app = open({ inspect })
  await app.sees('Algo inesperado falló')
  expect(app.frame()).not.toContain('private detail')
  await app.press('enter')
  await app.sees('Comprobar acceso')
})

test('reading again confirms it and keeps the place', async () => {
  const app = open()
  await app.sees('Comprobar acceso')
  await app.choose('Ver detalles')
  await app.sees('› Volver a leer')
  await app.press('enter')
  await app.sees('✓ Lectura actualizada')
  expect(app.inspect).toHaveBeenCalledTimes(2)
  await app.press('down')
  await app.sees('› Volver\n')
  expect(app.frame()).not.toContain('Lectura actualizada')
})

test('shows the tool name and version', async () => {
  const app = open()
  await app.sees('GitFlip  v1.2.3')
})

test('works in English', async () => {
  const app = openWith({ lang: 'en' })
  await app.sees('Check access of my accounts')
  await app.choose('Check access')
  await app.sees('Write access')
})

test('announces a slow read after a moment', async () => {
  const app = open({ inspect: () => new Promise(() => undefined) })
  expect(app.frame()).not.toContain('Leyendo')
  await app.sees('Leyendo configuración…')
})

test('? explains the terms', async () => {
  const app = open()
  await app.sees('Comprobar acceso')
  await app.press('?')
  await app.sees('Es una deducción, no una')
  await app.press('?')
  await app.press('esc')
  await app.sees('Comprobar acceso')
})
