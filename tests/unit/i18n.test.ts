import { describe, expect, test } from 'vitest'
import { resolveLang, translator } from '../../src/i18n/index.js'
import en from '../../src/i18n/en.json' with { type: 'json' }
import es from '../../src/i18n/es.json' with { type: 'json' }

const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

test('catalogs share keys and parameters', () => {
  expect(Object.keys(es)).toEqual(Object.keys(en))
  for (const key of Object.keys(en) as (keyof typeof en)[])
    expect(params(es[key]), key).toEqual(params(en[key]))
})

test('interpolates literally, without $ patterns', () => {
  expect(translator('en')('home.repo', { repo: '$&x', branch: 'main' })).toContain('$&x')
})

describe('resolveLang', () => {
  test.each([
    [{ LANG: 'es_ES.UTF-8' }, 'es'],
    [{ LC_ALL: 'en_US', LANG: 'es_ES' }, 'en'],
    [{ LC_ALL: '', LC_MESSAGES: 'es_MX', LANG: 'en_US' }, 'es'],
    [{ LANG: 'fr_FR' }, 'en'],
    [{ LANG: 'C' }, 'en'],
  ])('%j → %s', (env, lang) => {
    expect(resolveLang(undefined, env, 'es-ES')).toBe(lang)
  })
  test('option wins and system locale is the fallback', () => {
    expect(resolveLang('en', { LANG: 'es' }, 'es')).toBe('en')
    expect(resolveLang(undefined, {}, 'es-419')).toBe('es')
  })
})
