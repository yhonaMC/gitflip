import { describe, expect, test, vi } from 'vitest'
import type { Services } from '../../src/ui/session.js'
import { samplePlan, sampleProfile, sampleServices, sampleStatus } from '../fixtures.js'
import { open, openWith, verified } from './harness.js'

const personal = sampleProfile()
const work = sampleProfile({
  id: 'work',
  name: 'Trabajo',
  email: 'alex@work.example',
  github: null,
  color: 'blue',
})
const base = sampleServices()
const inPlace = (): Services['changes'] => ({
  ...base.changes,
  read: () =>
    Promise.resolve({
      ok: true,
      last: {
        kind: 'apply',
        profileId: work.id,
        date: '2026-01-01T00:00:00.000Z',
        changes: [],
        account: null,
      },
      pending: null,
    }),
})

describe('first use', () => {
  test('offers a first profile without hiding what already worked', async () => {
    const app = open()
    await app.sees('› Crear mi primer perfil')
    expect(app.frame()).toContain('Comprobar acceso de mis cuentas')
    expect(app.frame()).toContain('Ver detalles')
    expect(app.frame()).not.toContain('Cambiar perfil')
    expect(app.frame()).not.toContain('Deshacer')
  })

  test('from a GitHub account: suggests, never assumes the email', async () => {
    const { profiles } = sampleServices()
    const save = vi.fn(profiles.save)
    const app = open({ profiles: { ...profiles, save } })
    await app.sees('› Crear mi primer perfil')
    await app.press('enter')
    await app.sees('› Usar una cuenta de GitHub')
    await app.press('enter')
    await app.sees('› alex-work')
    await app.choose('alex-home')
    await app.sees('Nombre del perfil')
    expect(app.frame()).toContain('Paso 2 de 4')
    await app.type('Personal')
    await app.press('enter')
    // The email in Git is offered, never taken for the one of the account.
    await app.sees('correo actual de Git')
    await app.choose('Escribir otro')
    await app.press('enter')
    await app.sees('Escribe un valor')
    await app.type('alex@home.example')
    await app.press('enter')
    await app.sees('› Guardar perfil')
    expect(app.frame()).toContain('Alex Rivera')
    await app.choose('Color')
    await app.choose('Rosa')
    await app.sees('Rosa')
    expect(app.frame()).toMatch(/Cuenta de GitHub +alex-home/)
    expect(save).not.toHaveBeenCalled()
    await app.choose('Guardar')
    await app.sees('Perfil guardado')
    expect(save).toHaveBeenCalledWith(
      {
        name: 'Personal',
        authorName: 'Alex Rivera',
        email: 'alex@home.example',
        github: 'alex-home',
        color: 'rose',
      },
      undefined,
    )
    expect(app.focused()).toContain('Aplicar')
  })

  test('importing from Git asks only for what is missing', async () => {
    const app = open()
    await app.sees('› Crear mi primer perfil')
    await app.press('enter')
    await app.choose('Importar')
    await app.sees('Paso 1 de 3')
    await app.type('Trabajo')
    await app.press('enter')
    await app.sees('opcional')
    await app.press('enter')
    await app.sees('› Guardar perfil')
    expect(app.frame()).toContain('alex@work.example')
  })

  test('going back keeps what was typed, and cancelling saves nothing', async () => {
    const { profiles } = sampleServices()
    const save = vi.fn(profiles.save)
    const app = open({ profiles: { ...profiles, save } })
    await app.sees('› Crear mi primer perfil')
    await app.press('enter')
    await app.choose('Escribir')
    await app.type('Personal')
    await app.press('enter')
    await app.sees('Autor de los commits')
    await app.type('Zoë')
    await app.press('esc')
    await app.sees('Personal')
    await app.press('enter')
    await app.sees('Zoë')
    for (let i = 0; i < 3; i++) await app.press('esc')
    await app.sees('› Crear mi primer perfil')
    expect(save).not.toHaveBeenCalled()
  })

  test('without GitHub accounts it can continue by hand', async () => {
    const app = open({ accounts: () => Promise.resolve({ logins: [], complete: true }) })
    await app.sees('› Crear mi primer perfil')
    await app.press('enter')
    await app.press('enter')
    await app.sees('gh no tiene')
    await app.choose('Escribir')
    await app.sees('Nombre del perfil')
  })
})

describe('text fields', () => {
  async function field() {
    const app = openWith({ profiles: [personal], start: { page: 'method' } })
    await app.sees('Escribir')
    await app.choose('Escribir')
    await app.sees('Nombre del perfil')
    return app
  }
  test('edits in the middle, by whole characters', async () => {
    const app = await field()
    await app.type('Cas👨‍👩‍👧a')
    await app.press('left')
    await app.press('backspace')
    await app.type('?')
    await app.sees('Cas?▏a')
  })
  test('pastes text on one line and explains what is wrong', async () => {
    const app = await field()
    await app.type('\x1b[200~PERSONAL\n\x1b[201~')
    await app.sees('PERSONAL')
    await app.press('enter')
    await app.sees('Ya tienes un perfil con ese nombre')
    await app.type('2')
    await app.sees('PERSONAL2')
    expect(app.frame()).not.toContain('Ya tienes un perfil')
  })
  test('never sends pasted controls to the terminal', async () => {
    const app = await field()
    await app.type('\x1b[200~a\x07\x1b]0;x\x07b\x1b[201~')
    // eslint-disable-next-line no-control-regex
    expect(app.frame()).not.toMatch(/[\x07\x1b]/)
    await app.press('enter')
    await app.sees('caracteres no permitidos')
  })
  test('Tab takes the suggestion', async () => {
    const app = await field()
    await app.type('X')
    await app.press('enter')
    await app.sees('Autor de los commits')
    await app.press('tab')
    await app.press('enter')
    await app.sees('Correo de los commits')
  })
})

describe('managing', () => {
  test('lists color, account, email and state', async () => {
    const app = openWith({ profiles: [personal, work], services: { changes: inPlace() } })
    await app.sees('Cambiar perfil')
    expect(app.frame()).toMatch(/Perfil +● Trabajo +en uso/)
    await app.choose('Administrar perfiles')
    await app.sees('› ● Personal')
    expect(app.frame()).toContain('alex@home.example')
    expect(app.frame()).toContain('alex-home')
    expect(app.frame()).toMatch(/Trabajo +en uso/)
    expect(app.frame()).toContain('solo autor')
  })
  test('says when the author is another one, and when it only coincides', async () => {
    const other = openWith({
      profiles: [{ ...work, authorName: 'Someone' }],
      services: { changes: inPlace() },
    })
    await other.sees('el autor actual es otro')
    const same = openWith({ profiles: [work] })
    await same.sees('mismo autor')
    expect(same.frame()).not.toContain('en uso')
  })
  test('edits one value and keeps the rest', async () => {
    const save = vi.fn(base.profiles.save)
    const services = sampleServices({}, [personal])
    const app = openWith({
      services: { profiles: { ...services.profiles, save } },
      start: { page: 'profiles' },
    })
    await app.sees('› ● Personal')
    await app.press('enter')
    await app.choose('Editar')
    await app.choose('Correo')
    await app.sees('alex@home.example')
    await app.type('.org')
    await app.press('enter')
    await app.sees('alex@home.example.org')
    await app.choose('Guardar')
    await app.sees('Perfil actualizado')
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Personal', email: 'alex@home.example.org' }),
      personal,
    )
  })
  test('deleting explains the consequences and starts on Cancel', async () => {
    const app = openWith({ profiles: [personal], start: { page: 'profiles' } })
    await app.sees('› ● Personal')
    await app.press('enter')
    await app.choose('Eliminar')
    await app.sees('› Cancelar')
    for (const text of ['sesiones', 'credenciales', 'commits']) expect(app.frame()).toContain(text)
    await app.press('enter')
    await app.sees('Editar')
    await app.choose('Eliminar')
    await app.sees('› Cancelar')
    await app.choose('Eliminar')
    await app.sees('Perfil eliminado')
    expect(app.frame()).not.toContain('Personal')
  })
  test('marks an account gh no longer has', async () => {
    const lost = sampleProfile({ github: { username: 'alex-old', host: 'github.com' } })
    const app = openWith({ profiles: [lost] })
    await app.sees('Comprobar acceso')
    await app.choose('Comprobar acceso')
    await app.sees('✓ alex-home')
    await app.press('esc')
    await app.choose('Administrar perfiles')
    await app.sees('alex-old no está en gh')
  })
  test('explains a storage error and keeps the draft', async () => {
    const services = sampleServices({}, [personal])
    const app = openWith({
      services: {
        profiles: {
          ...services.profiles,
          save: () => Promise.resolve({ ok: false, error: 'PERMISSION' }),
        },
      },
      start: { page: 'profiles' },
    })
    await app.sees('› ● Personal')
    await app.press('enter')
    await app.choose('Editar')
    await app.press('enter')
    await app.sees('No hay permiso')
    expect(app.frame()).toContain('alex@home.example')
  })
  test('many profiles stay reachable on a short window', async () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      sampleProfile({ id: `p${i}`, name: `Perfil ${i}`, email: `p${i}@work.example` }),
    )
    const app = openWith({ profiles: many, start: { page: 'use' } }, { columns: 40, rows: 16 })
    await app.sees('› ● Perfil 0')
    for (let i = 0; i < 29; i++) await app.press('down')
    await app.sees('› ● Perfil 29')
    expect(app.frame().split('\n').length).toBeLessThan(16)
  })
})

describe('changing the author', () => {
  const start = async (changes: Partial<Services['changes']> = {}) => {
    const app = openWith({
      profiles: [personal, work],
      services: { changes: { ...base.changes, ...changes } },
    })
    await app.sees('› Cambiar perfil')
    await app.press('enter')
    await app.sees('› ● Personal')
    await app.press('enter')
    await app.choose('Solo autor')
    return app
  }
  test('case 13: shows what changes and what does not; cancelling writes nothing', async () => {
    const commit = vi.fn(base.changes.commit)
    const app = await start({ commit })
    await app.sees('› Cancelar')
    expect(app.frame()).toContain('alex@work.example → alex@home.example')
    expect(app.frame()).toMatch(/Sin cambios[\s\S]*GitHub CLI +alex-work/)
    expect(app.frame()).toContain('próximos commits')
    await app.press('enter')
    await app.sees('› Solo autor')
    expect(commit).not.toHaveBeenCalled()
  })
  test('applies only when chosen, then reads again', async () => {
    const commit = vi.fn(base.changes.commit)
    const app = await start({ commit })
    await app.sees('› Cancelar')
    await app.choose('Aplicar')
    await app.sees('Listo')
    expect(commit).toHaveBeenCalledWith(samplePlan(personal), expect.any(AbortSignal))
    expect(app.inspect).toHaveBeenCalledTimes(2)
    await app.press('esc')
    await app.sees('› Cambiar perfil')
  })
  test('a profile already in place offers nothing to apply', async () => {
    const app = await start({ prepare: () => Promise.resolve({ status: 'same' }) })
    await app.sees('ya usa')
    expect(app.frame()).not.toContain('Aplicar cambios')
  })
  test.each([
    ['WORKTREES', 'carpetas vinculadas'],
    ['ENVIRONMENT', 'Esta terminal'],
    ['PENDING', 'interrumpido'],
  ] as const)('explains the block %s', async (block, text) => {
    const app = await start({ prepare: () => Promise.resolve({ status: 'blocked', block }) })
    await app.sees(text)
    expect(app.frame()).not.toContain('Aplicar cambios')
  })
  test.each([
    ['conflict', 'cambió'],
    ['reverted', 'como estaba'],
    ['incomplete', 'recuperar'],
  ] as const)('explains the result %s', async (status, text) => {
    const app = await start({ commit: () => Promise.resolve({ status }) })
    await app.sees('› Cancelar')
    await app.choose('Aplicar')
    await app.sees(text)
    expect(app.frame()).not.toContain('Listo')
  })
  test('Ctrl+C while writing waits for a clean ending', async () => {
    let finish: () => void = () => undefined
    let signal: AbortSignal | undefined
    const app = await start({
      commit: (_plan, s) => {
        signal = s
        return new Promise((resolve) => {
          finish = () => {
            resolve({ status: 'cancelled' })
          }
        })
      },
    })
    await app.sees('› Cancelar')
    await app.choose('Aplicar')
    await app.press('ctrlC')
    expect(signal?.aborted).toBe(true)
    expect(app.onExit).not.toHaveBeenCalled()
    finish()
    await vi.waitFor(() => {
      expect(app.onExit).toHaveBeenCalledWith(130)
    })
  })
})

describe('undo and recovery', () => {
  const undoPlan = { ...samplePlan(personal), kind: 'undo' as const }
  test('undo appears only when there is something to undo, and asks first', async () => {
    const commit = vi.fn(base.changes.commit)
    const app = openWith({
      profiles: [work],
      services: {
        changes: {
          ...inPlace(),
          commit,
          prepareUndo: () => Promise.resolve({ status: 'ready', plan: undoPlan }),
        },
      },
    })
    await app.sees('Deshacer último cambio')
    await app.choose('Deshacer')
    await app.sees('› Cancelar')
    expect(commit).not.toHaveBeenCalled()
    await app.choose('Deshacer')
    await app.sees('Listo')
  })
  test('an external change is respected and the record can be dropped', async () => {
    const forget = vi.fn(base.changes.forget)
    const app = openWith({
      services: {
        changes: {
          ...inPlace(),
          forget,
          prepareUndo: () => Promise.resolve({ status: 'conflict' }),
        },
      },
      start: { page: 'undo' },
    })
    await app.sees('sobrescribimos.')
    await app.choose('Olvidar')
    expect(forget).toHaveBeenCalledOnce()
  })
  test('case 26: an interrupted change is the first thing offered', async () => {
    const recover = vi.fn(base.changes.recover)
    const pending = {
      kind: 'apply' as const,
      profileId: work.id,
      date: '2026-01-01T00:00:00.000Z',
      changes: [{ key: 'user.email' as const, before: [], after: ['x@work.example'] }],
      account: null,
    }
    const app = openWith({
      profiles: [work],
      services: {
        changes: {
          ...base.changes,
          recover,
          read: () => Promise.resolve({ ok: true, last: null, pending }),
        },
      },
    })
    await app.sees('› Revisar cambio interrumpido')
    await app.press('enter')
    await app.choose('Restaurar')
    await app.sees('Listo')
    expect(recover).toHaveBeenCalledOnce()
  })
  test('case 17: a damaged profile file keeps the rest usable', async () => {
    const setAside = vi.fn(base.profiles.setAside)
    const app = open({
      profiles: {
        ...base.profiles,
        setAside,
        load: () => Promise.resolve({ ok: false, error: 'DAMAGED' }),
      },
    })
    await app.sees('Próximo commit')
    expect(app.frame()).toContain('Ver detalles')
    await app.choose('Revisar archivo')
    await app.sees('~/config/gitflip')
    expect(setAside).not.toHaveBeenCalled()
    await app.choose('Apartar')
    expect(setAside).toHaveBeenCalledOnce()
  })
})

describe('outside a repository', () => {
  const inspect: Services['inspect'] = () =>
    Promise.resolve({ ok: false, error: 'NOT_A_REPOSITORY' })
  test('profiles and accounts remain available', async () => {
    const check = vi.fn<Services['check']>(() =>
      Promise.resolve({
        ...verified,
        accounts: verified.accounts.map((a) => ({ ...a, state: 'session' as const, reason: null })),
        branch: null,
      }),
    )
    const app = openWith({ profiles: [personal], services: { inspect, check } })
    await app.sees('› Administrar perfiles')
    expect(app.frame()).not.toContain('Cambiar perfil')
    await app.choose('Comprobar mis cuentas')
    await app.sees('Sesión válida')
    expect(check).toHaveBeenCalledWith(null, expect.any(AbortSignal))
    await app.press('esc')
    await app.choose('Administrar perfiles')
    await app.press('enter')
    await app.sees('Editar')
    expect(app.frame()).not.toContain('Usar en este proyecto')
  })
})

describe('keeping the check', () => {
  const checked = async (inspect: Services['inspect']) => {
    const app = openWith({ profiles: [personal], services: { inspect } })
    await app.sees('Comprobar acceso')
    await app.choose('Comprobar acceso')
    await app.sees('✓ alex-home')
    await app.press('esc')
    await app.sees('escritura disponible')
    return app
  }
  const refresh = async (app: Awaited<ReturnType<typeof checked>>) => {
    await app.choose('Ver detalles')
    await app.choose('Volver a leer')
    await app.sees('Lectura actualizada')
    await app.press('esc')
  }
  test('survives reading again and applying a profile', async () => {
    const app = await checked(() => Promise.resolve({ ok: true, status: sampleStatus() }))
    await refresh(app)
    await app.sees('escritura disponible')
    await app.choose('Elegir un perfil')
    await app.sees('› ● Personal')
    await app.press('enter')
    await app.choose('Solo autor')
    await app.sees('› Cancelar')
    await app.choose('Aplicar')
    await app.sees('Listo')
    await app.press('esc')
    await app.sees('escritura disponible')
    expect(app.check).toHaveBeenCalledOnce()
  })
  test.each([
    ['destination', { push: { ...sampleStatus().push, path: 'demo/other' } }],
    ['account', { push: { ...sampleStatus().push, account: null } }],
    ['gh session', { gh: { ...sampleStatus().gh, status: 'env_token' as const, user: null } }],
  ])('is dropped when the %s changes', async (_name, change) => {
    let status = sampleStatus()
    const app = await checked(() => Promise.resolve({ ok: true, status }))
    status = { ...status, ...change }
    await refresh(app)
    await app.sees('sin comprobar')
    expect(app.check).toHaveBeenCalledOnce()
  })
  test('expires after a while, without asking the network again', async () => {
    const app = await checked(() => Promise.resolve({ ok: true, status: sampleStatus() }))
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 11 * 60_000)
    await app.press('down')
    await app.sees('sin comprobar')
    vi.restoreAllMocks()
    expect(app.check).toHaveBeenCalledOnce()
  })
})

test('a profile deleted elsewhere is never reviewed as an undo', async () => {
  const prepareUndo = vi.fn(base.changes.prepareUndo)
  const app = openWith({
    services: { changes: { ...base.changes, prepareUndo } },
    start: { page: 'review', profileId: 'gone' },
  })
  await app.sees('Algo inesperado')
  expect(prepareUndo).not.toHaveBeenCalled()
})

test('the language can be changed and is remembered', async () => {
  const setLanguage = vi.fn(base.profiles.setLanguage)
  const app = open({ profiles: { ...base.profiles, setLanguage } })
  await app.sees('Ajustes')
  await app.choose('Ajustes')
  await app.sees('~/config/gitflip')
  await app.choose('English')
  await app.sees('Settings')
  expect(setLanguage).toHaveBeenCalledWith('en')
})

test('a command opens its page and leaving ends the program', async () => {
  const app = openWith({ profiles: [personal], start: { page: 'review', profileId: personal.id } })
  await app.sees('alex@work.example → alex@home.example')
  await app.press('esc')
  expect(app.onExit).toHaveBeenCalledWith(0, expect.any(String))
})

test('a command that ends in a conflict exits with 4', async () => {
  const app = openWith({
    profiles: [personal],
    services: {
      changes: { ...base.changes, commit: () => Promise.resolve({ status: 'conflict' }) },
    },
    start: { page: 'review', profileId: personal.id },
  })
  await app.sees('› Cancelar')
  await app.choose('Aplicar')
  await app.sees('cambió')
  await app.press('esc')
  expect(app.onExit).toHaveBeenCalledWith(4, expect.any(String))
})

test.each([80, 60, 40, 36])(
  'every new screen fits in %i columns, in both languages',
  async (columns) => {
    const pages = ['profiles', 'use', 'method', 'settings', 'undo', 'library', 'recover'] as const
    for (const lang of ['es', 'en'] as const)
      for (const page of [...pages, 'review', 'profile', 'delete'] as const) {
        const app = openWith(
          { lang, profiles: [personal, work], start: { page, profileId: personal.id } },
          { columns, rows: 24 },
        )
        await app.sees('›')
        const lines = app.frame().split('\n')
        expect(lines.length).toBeLessThan(24)
        for (const line of lines) expect(line.length).toBeLessThan(columns)
        app.unmount()
      }
  },
)
