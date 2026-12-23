import { resolveLang, type Lang } from './lang.js'
import en from './en.json' with { type: 'json' }
import es from './es.json' with { type: 'json' }

export type Key = keyof typeof en
export const isKey = (key: string): key is Key => key in en
export { resolveLang, type Lang }
export type Translate = (key: Key, params?: Record<string, string>) => string

const catalogs: Record<Lang, Record<Key, string>> = { en, es }

export const translator =
  (lang: Lang): Translate =>
  (key, params = {}) =>
    catalogs[lang][key].replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? '')
