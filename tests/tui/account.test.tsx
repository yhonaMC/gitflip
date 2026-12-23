import { describe, expect, test, vi } from 'vitest'
import type { Services } from '../../src/ui/session.js'
import {
  jointPlan,
  sampleAccountScope,
  sampleProfile,
  sampleServices,
  sampleStatus,
} from '../fixtures.js'
import { open, openWith, verified } from './harness.js'

const work = sampleProfile({
  id: 'work',
  name: 'Trabajo',
  email: 'alex@office.example',
  github: { username: 'alex-work', host: 'github.com' },
  color: 'blue',
})
const base = sampleServices()
/** Text as it reads, wherever the lines break. */
const flat = (app: { frame: () => string }) => app.frame().replace(/\s+/g, ' ')
const outside: Services['inspect'] = () => Promise.resolve({ ok: false, error: 'NOT_A_REPOSITORY' })

describe('choosing what changes', () => {
  const choose = async (changes: Partial<Services['changes']> = {}, profile = work) => {
    const app = openWith({
      profiles: [profile],
      services: { changes: { ...base.changes, ...changes } },
    })
    await app.sees('› Elegir un perfil existente')
    await app.press('enter')
    await app.sees('› ● Trabajo')
    await app.press('enter')
    return app
  }
  test('offers both, only the author or only the account, and cancelling', async () => {
    const prepare = vi.fn(base.changes.prepare)
    const app = await choose({ prepare })
    await app.sees('› Autor y cuenta de GitHub')
    for (const text of ['Solo autor', 'Solo cuenta de GitHub', 'Cancelar'])
      expect(app.frame()).toContain(text)
    await app.choose('Solo cuenta')
    await app.sees('› Cancelar')
    expect(prepare).toHaveBeenCalledWith(work, 'account')
  })
  test.each([
    ['author', 'account', 'Cambiar cuenta de GitHub', 'El autor de los commits ya es'],
    ['account', 'author', 'Cambiar autor de los commits', 'La cuenta de envío ya es alex-work'],
  ] as const)(
    'with the %s in place, the option names only what changes',
    async (done, left, label, why) => {
      const prepare = vi.fn(base.changes.prepare)
      const app = await choose({
        prepare,
        options: async (p) => ({
          ...(await base.changes.options(p)),
          [done]: { status: 'same' },
          [left]: { status: 'ready', plan: jointPlan(p) },
        }),
      })
      await app.sees(`› ${label}`)
      expect(app.frame()).toContain(why)
      expect(app.frame()).not.toContain('Autor y cuenta')
      expect(app.frame()).not.toContain('Solo')
      await app.press('enter')
      // The record still says the whole profile is in place.
      await vi.waitFor(() => {
        expect(prepare).toHaveBeenCalledWith(work, 'both')
      })
    },
  )
  test('a profile without an account goes straight to its author', async () => {
    const prepare = vi.fn(base.changes.prepare)
    const app = await choose({ prepare }, { ...work, github: null })
    await app.sees('› Cancelar')
    expect(prepare).toHaveBeenCalledWith({ ...work, github: null }, 'author')
    expect(app.frame()).toContain('Aplicar cambios')
  })
  test.each([
    ['NO_REMOTE', 'destino'],
    ['SSH', 'SSH'],
    ['CUSTOM_HELPER', 'gestor'],
    ['NOT_SIGNED_IN', 'gh auth login'],
  ] as const)('explains why the account cannot change: %s', async (block, text) => {
    const blocked = { status: 'blocked', block } as const
    const app = await choose({
      options: async (p) => ({
        ...(await base.changes.options(p)),
        account: blocked,
        both: blocked,
      }),
    })
    await app.sees('› Solo autor')
    expect(flat(app)).toContain(text)
    expect(app.frame()).not.toContain('Autor y cuenta')
  })
  test('nothing to choose when everything is already in place', async () => {
    const same = { status: 'same' } as const
    const app = await choose({
      options: () => Promise.resolve({ author: same, account: same, both: same }),
    })
    await app.sees('ya usa')
    expect(app.frame()).not.toContain('Solo')
  })
})

describe('reviewing and applying', () => {
  const review = async (
    commit = base.changes.commit,
    plan = jointPlan(work),
    status = sampleStatus(),
  ) => {
    const app = openWith({
      profiles: [work],
      services: {
        inspect: () => Promise.resolve({ ok: true, status }),
        changes: {
          ...base.changes,
          commit,
          prepare: () => Promise.resolve({ status: 'ready', plan }),
        },
      },
      start: { page: 'review', profileId: 'work', parts: 'both' },
    })
    await app.sees('› Cancelar')
    return app
  }
  test('shows both changes, the method, the scope and what stays', async () => {
    const app = await review()
    expect(app.frame()).toContain('alex@work.example → alex@office.example')
    expect(app.frame()).toMatch(/Cuenta de envío +alex-home → alex-work/)
    expect(app.frame()).toContain('Git Credential Manager')
    expect(app.frame()).toMatch(/Sin cambios[\s\S]*Git global[\s\S]*GitHub CLI +alex-work/)
    expect(flat(app)).toContain('Solo cambia este proyecto')
  })
  test('the title promises only the half that changes', async () => {
    const plan = jointPlan(work)
    const half = (keep: (key: string) => boolean, account = plan.account) =>
      review(undefined, { ...plan, account, changes: plan.changes.filter((c) => keep(c.key)) })
    expect((await review()).frame()).toContain('Aplicar el perfil Trabajo')
    const account = await half((key) => !key.startsWith('user.'))
    expect(account.frame()).toContain('Aplicar solo la cuenta de Trabajo')
    const author = await half((key) => key.startsWith('user.'), null)
    expect(author.frame()).toContain('Aplicar solo el autor de Trabajo')
  })
  test('technical details name the settings, without commands', async () => {
    const plan = jointPlan(work)
    const app = await review(undefined, {
      ...plan,
      changes: [
        ...plan.changes.slice(0, 1),
        {
          key: 'credential.https://github.com.helper',
          before: ['', '!f() { gh auth token; }; f'],
          after: ['', '!f() { gh auth token; }; f'],
        },
      ],
    })
    await app.choose('Ver detalles técnicos')
    await app.sees('credential.https://github.com.helper')
    expect(app.frame()).toContain('user.email')
    expect(app.frame()).not.toContain('f()')
  })
  test('a replaced manager and other remotes are announced', async () => {
    const plan = jointPlan(work)
    const account = {
      from: 'alex-home',
      to: 'alex-work',
      method: 'gh_account' as const,
      replaces: true,
      otherRemotes: ['upstream'],
    }
    const status = sampleStatus()
    status.push.account = { login: 'alex-home', basis: 'helper' }
    const app = await review(undefined, { ...plan, account }, status)
    expect(flat(app)).toContain('upstream')
    expect(flat(app)).toContain('un gestor que fija alex-home')
  })
  test('the result separates what was set from what was not checked', async () => {
    const app = await review()
    await app.choose('Aplicar')
    await app.sees('Listo')
    expect(app.frame()).toMatch(/Cuenta de envío/)
    expect(app.frame()).toContain('sin comprobar')
    expect(app.check).not.toHaveBeenCalled()
    await app.choose('Comprobar acceso')
    await app.sees('✓ alex-home')
  })
  test('a partial change is never called a profile in place', async () => {
    const plan = { ...jointPlan(work), parts: 'account' as const }
    const app = await review(undefined, plan)
    await app.choose('Aplicar')
    await app.sees('Listo')
    expect(app.frame()).not.toContain('perfil aplicado')
  })
  test('Home says when only one half is in place', async () => {
    const last = {
      kind: 'apply' as const,
      profileId: 'work',
      date: '2026-01-01T00:00:00.000Z',
      changes: [],
      account: null,
    }
    const app = openWith({
      profiles: [{ ...work, email: 'alex@work.example' }],
      services: {
        changes: {
          ...base.changes,
          read: () => Promise.resolve({ ok: true, last, pending: null }),
        },
      },
    })
    await app.sees('solo el autor')
    expect(app.frame()).not.toContain('en uso')
  })
})

describe('checking which credential Git uses', () => {
  const checked = async (login: string | null) => {
    const app = open({ check: () => Promise.resolve({ ...verified, git: { login } }) })
    await app.sees('Comprobar acceso')
    await app.choose('Comprobar acceso')
    await app.sees('✓ alex-home')
    return app
  }
  test('confirmed by GitHub', async () => {
    const app = await checked('alex-home')
    expect(app.frame()).toMatch(/Git se autentica como alex-home/)
    await app.press('esc')
    await app.sees('alex-home  comprobada')
  })
  test('another account than expected is a warning', async () => {
    const app = await checked('alex-work')
    expect(app.frame()).toMatch(/! .*alex-work.*no como alex-home/)
  })
  test('unknown', async () => {
    const app = await checked(null)
    expect(app.frame()).toContain('no obtuvo ninguna credencial')
  })
})

describe('doctor', () => {
  test('lists results with words, and goes to the solution', async () => {
    const app = openWith({ profiles: [], start: { page: 'home' } })
    await app.sees('Diagnosticar proyecto')
    await app.choose('Diagnosticar')
    await app.sees('Diagnóstico')
    for (const text of ['Correcto', 'Sin verificar', 'Información'])
      expect(app.frame()).toContain(text)
    await app.choose('Crear mi primer perfil')
    await app.sees('¿Cómo quieres crear')
  })
  test('says what stops the account from changing', async () => {
    const app = openWith({
      profiles: [work],
      services: {
        diagnose: async () => ({
          ...(await base.diagnose()),
          account: sampleAccountScope({ chain: ['other'] }),
        }),
      },
      start: { page: 'doctor' },
    })
    await app.sees('gestor personalizado')
    expect(app.frame()).not.toContain('Aplicar')
  })
})

describe('first run', () => {
  test('outside a project it welcomes, and is not an error', async () => {
    const app = openWith({ services: { inspect: outside } })
    await app.sees('Bienvenido a GitFlip')
    expect(app.frame()).not.toContain('no contiene')
    const options = app.frame().match(/^ {2}(›| ) \S.*$/gm)
    expect(options?.map((o) => o.slice(4).trim().split('  ')[0])).toEqual([
      'Crear mi primer perfil',
      'Comprobar mis cuentas de GitHub',
      'Ajustes',
      'Salir',
    ])
  })
})

describe('quick creation', () => {
  const start = async (change: Partial<Services> = {}) => {
    const app = openWith({ profiles: [work], services: change, start: { page: 'method' } })
    await app.sees('› Usar una cuenta')
    await app.press('enter')
    await app.sees('› alex-work')
    return app
  }
  const toEmail = async (app: Awaited<ReturnType<typeof start>>) => {
    await app.choose('alex-home')
    await app.sees('Nombre del perfil')
    await app.type('Personal')
    await app.press('enter')
    await app.sees('Correo de los commits')
  }
  test('accounts show the active one and their profiles', async () => {
    const app = await start()
    expect(app.frame()).toMatch(/alex-work +activa en gh, perfil Trabajo/)
  })
  test('addresses are read only when asked, and only the chosen one is kept', async () => {
    const emails = vi.fn<Services['emails']>(() =>
      Promise.resolve({
        status: 'done',
        emails: [
          { email: 'alex@home.example', kind: 'primary' },
          { email: '1+alex-home@users.noreply.github.com', kind: 'private' },
        ],
      }),
    )
    const services = sampleServices({}, [work])
    const save = vi.fn(services.profiles.save)
    const app = await start({ emails, profiles: { ...services.profiles, save } })
    await toEmail(app)
    expect(emails).not.toHaveBeenCalled()
    expect(app.frame()).toMatch(/alex@work.example +correo actual de Git/)
    await app.choose('Buscar los correos')
    await app.sees('correo privado')
    expect(emails).toHaveBeenCalledWith('alex-home', expect.any(AbortSignal))
    await app.choose('1+alex-home')
    // Author and color have a sensible value and can be changed here.
    await app.sees('› Guardar perfil')
    expect(app.frame()).toMatch(/Autor de los commits +Alex Rivera/)
    await app.press('enter')
    await app.sees('Perfil guardado')
    expect(save).toHaveBeenCalledWith(
      {
        name: 'Personal',
        authorName: 'Alex Rivera',
        email: '1+alex-home@users.noreply.github.com',
        github: 'alex-home',
        color: 'violet',
      },
      undefined,
    )
    expect(JSON.stringify(app.session.data())).not.toContain('alex@home.example')
  })
  test('without permission it continues by hand', async () => {
    const app = await start({
      emails: () => Promise.resolve({ status: 'forbidden', emails: [] }),
    })
    await toEmail(app)
    await app.choose('Buscar los correos')
    await app.sees('no permite')
    await app.choose('Escribir otro')
    await app.type('alex@home.example')
    await app.press('enter')
    await app.sees('› Guardar perfil')
  })
})

describe('mistyped addresses', () => {
  const typo = async () => {
    const app = openWith({ start: { page: 'method' } })
    await app.sees('Escribir')
    await app.choose('Escribir')
    await app.type('Personal')
    await app.press('enter')
    await app.sees('Autor de los commits')
    await app.type('Alex')
    await app.press('enter')
    await app.sees('Correo de los commits')
    await app.type('alex@gmail.co')
    await app.press('enter')
    await app.sees('¿Quisiste escribir gmail.com?')
    return app
  }
  test('can be corrected', async () => {
    const app = await typo()
    await app.choose('Usar alex@gmail.com')
    await app.sees('Cuenta de GitHub')
    await app.press('esc')
    await app.sees('alex@gmail.com')
  })
  test('or kept as they are', async () => {
    const app = await typo()
    await app.choose('Conservar alex@gmail.co')
    await app.sees('Cuenta de GitHub')
    await app.press('esc')
    await app.sees('› alex@gmail.co')
    expect(app.frame()).not.toContain('gmail.com')
  })
})

test('the check is dropped when the way Git authenticates changes', async () => {
  let status = sampleStatus()
  const app = open({ inspect: () => Promise.resolve({ ok: true, status }) })
  await app.sees('Comprobar acceso')
  await app.choose('Comprobar acceso')
  await app.sees('✓ alex-home')
  await app.press('esc')
  await app.sees('escritura disponible')
  status = { ...status, push: { ...status.push, credentialHelper: 'gh_account' } }
  await app.choose('Ver detalles')
  await app.choose('Volver a leer')
  await app.sees('Lectura actualizada')
  await app.press('esc')
  await app.sees('sin comprobar')
})

test.each([80, 60, 40, 36])('new screens fit in %i columns, in both languages', async (columns) => {
  for (const lang of ['es', 'en'] as const)
    for (const page of ['parts', 'review', 'doctor'] as const) {
      const app = openWith(
        { lang, profiles: [work], start: { page, profileId: 'work', parts: 'both' } },
        { columns, rows: 24 },
      )
      await app.sees('›')
      const lines = app.frame().split('\n')
      expect(lines.length).toBeLessThan(24)
      for (const line of lines) expect(line.length).toBeLessThan(columns)
      app.unmount()
    }
})

test('the origin of an address stays visible on a narrow window', async () => {
  const app = openWith({ profiles: [], start: { page: 'method' } }, { columns: 40, rows: 30 })
  await app.sees('› Usar una cuenta')
  expect(app.frame()).toContain('usa la red')
  await app.press('enter')
  await app.choose('alex-home')
  await app.type('Personal')
  await app.press('enter')
  await app.sees('correo actual de Git')
})
