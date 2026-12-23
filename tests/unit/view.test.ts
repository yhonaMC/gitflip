import stringWidth from 'string-width'
import { describe, expect, test } from 'vitest'
import {
  complete,
  type AccountAccess,
  type GithubCheck,
  type Status,
} from '../../src/core/identity.js'
import { translator } from '../../src/i18n/index.js'
import { createTheme } from '../../src/ui/theme.js'
import {
  layout,
  lineText,
  pageLines,
  viewOf,
  type BasicPage as Page,
  type ViewData,
} from '../../src/ui/view.js'
import { sampleStatus } from '../fixtures.js'

const es = translator('es')
const theme = createTheme({ depth: 1, unicode: true })

const data = (
  change: (s: Status) => void = () => undefined,
  check: GithubCheck | null = null,
): ViewData => {
  const status = sampleStatus()
  change(status)
  return { inspection: { ok: true, status: complete(status) }, check }
}
const text = (page: Page, d: ViewData, width = 72, t = es) =>
  pageLines(viewOf(page, d, t), width, theme)
    .map(lineText)
    .join('\n')
const flat = (page: Page, d: ViewData, t = es) => text(page, d, 72, t).replace(/\s+/g, ' ')
const ids = (page: Page, d: ViewData) => viewOf(page, d, es).actions.map((a) => a.id)

const access = (
  login: string | null,
  state: AccountAccess['state'],
  more: Partial<AccountAccess> = {},
): AccountAccess => ({ login, state, active: false, reason: null, ...more })
const checked = (accounts: AccountAccess[], more: Partial<GithubCheck> = {}): GithubCheck => ({
  status: 'done',
  accounts,
  partial: false,
  branch: 'open',
  ...more,
})
const noAccount = (s: Status) => {
  s.push.preferredUser = null
}

describe('home', () => {
  test('answers who commits, who pushes and what is known', () => {
    const out = text('home', data())
    expect(out).toContain('demo-shop  /  main')
    expect(out).toContain('Próximo commit   Alex Rivera <alex@work.example>')
    expect(out).toContain('Cuenta de envío  alex-home  según tu configuración')
    expect(out).toContain('GitHub CLI       alex-work  sin comprobar')
    expect(out).toContain('Acceso           sin comprobar')
    expect(out).toContain('• gh usa alex-work')
  })
  test('an unknown push account is stated, with the next step', () => {
    const out = flat('home', data(noAccount))
    expect(out).toContain('Cuenta de envío sin identificar')
    expect(out).toContain('aplica un perfil con cuenta')
  })
  test('shows one recommendation only', () => {
    const d = data((s) => {
      s.gh = { ...s.gh, status: 'env_token', user: null }
      s.push.fetchDiffers = true
    })
    expect(flat('home', d)).toContain('credencial propia')
    expect(flat('home', d)).not.toContain('descarga')
  })
  test('after checking, it shows the state of the push account', () => {
    const check = checked([
      access('alex-work', 'unconfirmed', { active: true }),
      access('alex-home', 'write'),
    ])
    const out = text('home', data(undefined, check))
    expect(out).toContain('GitHub CLI       alex-work  ✓ comprobada')
    expect(out).toContain('Acceso           ✓ escritura disponible')
    expect(ids('home', data(undefined, check))[0]).toBe('check')
  })
  test('offers the check only when gh exists', () => {
    expect(ids('home', data())).toEqual(['check', 'details', 'exit'])
    const noGh = data((s) => (s.gh = { ...s.gh, status: 'missing', user: null }))
    expect(ids('home', noGh)).toEqual(['details', 'exit'])
  })
  test('outside a project it explains how to continue', () => {
    const d: ViewData = { inspection: { ok: false, error: 'NOT_A_REPOSITORY' }, check: null }
    expect(flat('home', d)).toContain('Esta carpeta no contiene un proyecto Git')
    expect(ids('home', d)).toEqual(['refresh', 'exit'])
  })
})

describe('details', () => {
  test('uses plain words for the credential manager and its place', () => {
    const out = text(
      'details',
      data((s) => {
        noAccount(s)
        s.push = { ...s.push, credentialHelper: 'other', helperSource: 'local', helperPerUrl: true }
        s.author.included = true
      }),
    )
    expect(out).toContain('sin identificar')
    expect(out).toContain('gestor personalizado')
    expect(out).toContain('este proyecto, solo para github.com')
    expect(out).toContain('este proyecto, mediante un archivo incluido')
    expect(out.replace(/\s+/g, ' ')).toContain('GitFlip no lo ejecuta')
  })
  test('lists every finding', () => {
    const out = flat(
      'details',
      data((s) => {
        s.gh = { ...s.gh, status: 'env_token', user: null }
        s.push.fetchDiffers = true
      }),
    )
    expect(out).toContain('credencial propia')
    expect(out).toContain('descarga de una dirección')
  })
})

describe('account access', () => {
  const show = (check: GithubCheck, change?: (s: Status) => void) =>
    flat('access', data(change, check))
  test('one row per account, writers first', () => {
    const out = text(
      'access',
      data(
        noAccount,
        checked([
          access('alex-work', 'unconfirmed', { active: true, reason: 'not_found' }),
          access('alex-old', 'expired'),
          access('alex-home', 'write'),
        ]),
      ),
    )
    expect(out).toContain('Acceso a demo/demo-shop')
    const rows = out.split('\n').filter((l) => /^[✓!×•] alex/.test(l))
    expect(rows).toEqual([
      '✓ alex-home  Escritura disponible',
      '• alex-work  Sin acceso confirmado  activa en gh',
      '× alex-old   Sesión caducada',
    ])
  })
  test('a single writer is recommended', () => {
    expect(show(checked([access('a', 'write'), access('b', 'read')]), noAccount)).toContain(
      'Candidata recomendada: a.',
    )
  })
  test('several writers are listed without choosing', () => {
    const out = show(checked([access('a', 'write'), access('b', 'write')]), noAccount)
    expect(out).toContain('Pueden escribir: a, b.')
    expect(out).not.toContain('recomendada')
  })
  test('says when Git would push with another account', () => {
    expect(show(checked([access('a', 'write'), access('alex-home', 'read')]))).toContain(
      'Git enviaría como alex-home',
    )
  })
  test('confirms the expected account ignoring case', () => {
    expect(show(checked([access('Alex-Home', 'write'), access('b', 'write')]))).toContain(
      'Alex-Home, la cuenta prevista para enviar',
    )
  })
  test('with SSH it does not attribute the push to an account', () => {
    const out = show(checked([access('a', 'write')]), (s) => (s.push.transport = 'ssh'))
    expect(out).toContain('clave SSH')
    expect(out).not.toContain('recomendada')
  })
  test('repository permission is never presented as a guaranteed push', () => {
    expect(show(checked([access('a', 'write')]))).toContain('no garantiza el envío')
    expect(show(checked([access('a', 'write')], { branch: 'restricted' }))).toContain(
      'main tiene reglas',
    )
    expect(show(checked([access('a', 'write')], { branch: 'unknown' }))).toContain(
      'No pudimos leer las reglas de main',
    )
  })
  test.each([
    ['connection', null, 'Revisa tu red'],
    ['unverified', 'rate_limit', 'Espera unos minutos'],
    ['unconfirmed', 'sso', 'autorizar'],
    ['expired', null, 'gh auth login'],
    ['read', null, 'Pide permiso de escritura'],
    ['read', 'archived', 'archivado'],
    ['unconfirmed', 'not_found', 'privado'],
    ['unverified', null, 'Vuelve a comprobar'],
  ] as const)('%s (%s) tells what to do next', (state, reason, advice) => {
    const d = data(noAccount, checked([access('a', state, { reason })], { branch: null }))
    expect(flat('access', d)).toContain(advice)
    expect(ids('access', d)).toEqual(['recheck', 'back'])
  })
  test('a 404 is not reported as lack of access', () => {
    const out = show(checked([access('a', 'unconfirmed', { reason: 'not_found' })]), noAccount)
    expect(out).toContain('Sin acceso confirmado')
    expect(out).not.toMatch(/no tiene acceso|no existe/i)
  })
  test.each(['no_session', 'failed', 'missing'] as const)('%s has its own message', (status) => {
    expect(show(checked([], { status })).length).toBeGreaterThan(60)
  })
  test('explains old gh versions and unknown terminal credentials', () => {
    const out = show(checked([access(null, 'expired')], { partial: true }))
    expect(out).toContain('credencial de esta terminal')
    expect(out).toContain('Actualízala')
  })
})

describe('layout', () => {
  const long = 'a-very-long-address-that-must-stay@work.example'
  const check = checked(
    [
      access('a-login-that-uses-all-39-characters-ok1', 'unconfirmed', {
        active: true,
        reason: 'sso',
      }),
      access('b', 'write'),
    ],
    { partial: true, branch: 'restricted' },
  )
  const pages: Page[] = ['home', 'details', 'access', 'help']
  for (const lang of ['es', 'en'] as const)
    test.each([20, 29, 39, 59, 60, 72])(`nothing is cut at %i columns (${lang})`, (width) => {
      for (const page of pages) {
        const d = data((s) => (s.author.email = long), check)
        const out = text(page, d, width, translator(lang))
        for (const l of out.split('\n')) expect(stringWidth(l)).toBeLessThanOrEqual(width)
        if (page === 'home') expect(out.replace(/\s+/g, '')).toContain(long)
      }
    })
  test('narrow terminals put the value under its label', () => {
    const lines = layout([{ label: 'GitHub CLI', value: 'alex' }], 40, theme)
    expect(lines.map(lineText)).toEqual(['GitHub CLI', '  alex'])
  })
  test('wide characters are measured by columns', () => {
    for (const l of layout([{ label: '山', value: '山'.repeat(60) }], 60, theme))
      expect(stringWidth(lineText(l))).toBeLessThanOrEqual(60)
  })
  test('labels are muted and values keep the terminal color', () => {
    const [line] = layout([{ label: 'Rama', value: 'main' }], 72, theme)
    expect(line?.map((s) => s.tone)).toEqual(['muted', undefined])
  })
})
