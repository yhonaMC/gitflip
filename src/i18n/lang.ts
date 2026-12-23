export type Lang = 'en' | 'es'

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
