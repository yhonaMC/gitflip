import en from './en.json' with { type: 'json' }
import es from './es.json' with { type: 'json' }

export type Key = keyof typeof en
export const isKey = (key: string): key is Key => key in en
export type Lang = 'en' | 'es'
export type Translate = (key: Key, params?: Record<string, string>) => string

const catalogs: Record<Lang, Record<Key, string>> = { en, es }

export const translator =
  (lang: Lang): Translate =>
  (key, params = {}) =>
    catalogs[lang][key].replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? '')

/** Option, LC_ALL, LC_MESSAGES, LANG, then the system locale. English when not covered. */
export function resolveLang(
  option: Lang | undefined,
  env: Record<string, string | undefined>,
  system: string,
): Lang {
  if (option) return option
  const locale = env['LC_ALL'] || env['LC_MESSAGES'] || env['LANG'] || system
  return /^es\b|^es_/i.test(locale) ? 'es' : 'en'
}
