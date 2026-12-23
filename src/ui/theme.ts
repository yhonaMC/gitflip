import type { ProfileColor } from '../core/profile.js'

/** Every visual decision that is not text or position lives here. */

type StateTone = 'primary' | 'success' | 'warning' | 'error' | 'muted'
export type Tone = StateTone | ProfileColor

/** Hex for terminals with 256 colors or more; names follow the user's own 16-color theme. */
const PALETTE: Record<Exclude<Tone, 'default'>, [rich: string, basic: string]> = {
  primary: ['#A78BFA', 'magenta'],
  success: ['#34D399', 'green'],
  warning: ['#FBBF24', 'yellow'],
  error: ['#FB7185', 'red'],
  muted: ['#94A3B8', 'gray'],
  violet: ['#A78BFA', 'magenta'],
  blue: ['#60A5FA', 'blue'],
  green: ['#34D399', 'green'],
  cyan: ['#22D3EE', 'cyan'],
  amber: ['#FBBF24', 'yellow'],
  rose: ['#FB7185', 'red'],
}

const UNICODE = {
  success: '✓',
  warning: '!',
  error: '×',
  info: '•',
  unknown: '?',
  selected: '›',
  badge: '●',
  cursor: '▏',
}
const ASCII: typeof UNICODE = {
  success: '+',
  warning: '!',
  error: 'x',
  info: '-',
  unknown: '?',
  selected: '>',
  badge: '*',
  cursor: '_',
}

export type Symbol = Exclude<keyof typeof UNICODE, 'selected' | 'badge' | 'cursor'>

export interface Theme {
  color: (tone: Tone | undefined) => string | undefined
  bold: boolean
  symbols: typeof UNICODE
  /** Replaces typography the terminal may not draw. Accents are left alone. */
  text: (value: string) => string
}

/** `depth` is what `tty.WriteStream.getColorDepth()` returns: 1, 4, 8 or 24 bits. */
export function createTheme({ depth, unicode }: { depth: number; unicode: boolean }): Theme {
  return {
    color: (tone) =>
      tone && tone !== 'default' && depth > 1 ? PALETTE[tone][depth >= 8 ? 0 : 1] : undefined,
    bold: depth > 1,
    symbols: unicode ? UNICODE : ASCII,
    text: unicode
      ? (value) => value
      : (value) => value.replaceAll('↑ ↓', 'Up/Down').replaceAll('…', '...').replaceAll('→', '->'),
  }
}

/** The same colors as parameters of an SGR sequence, for a prompt drawn by a shell. */
export function sgr(tone: Tone, depth: number, basic: boolean): string {
  if (tone === 'default' || depth <= 1) return ''
  const [rich, name] = PALETTE[tone]
  if (basic || depth < 24) return String(BASIC[name] ?? '')
  const value = parseInt(rich.slice(1), 16)
  return `38;2;${value >> 16};${(value >> 8) & 255};${value & 255}`
}
const BASIC: Record<string, number> = {
  red: 31,
  green: 32,
  yellow: 33,
  blue: 34,
  magenta: 35,
  cyan: 36,
  gray: 90,
}

/** Text mode: no color and nothing a screen reader could misread. */
export const PLAIN_THEME = createTheme({ depth: 1, unicode: false })

export function supportsUnicode(
  env: Record<string, string | undefined>,
  platform: NodeJS.Platform,
): boolean {
  if (env['TERM'] === 'linux') return false
  // The classic Windows console may lack these glyphs; terminal apps identify themselves.
  if (platform === 'win32')
    return Boolean(env['WT_SESSION'] || env['TERM_PROGRAM'] || env['ConEmuTask'] || env['TERM'])
  const locale = env['LC_ALL'] || env['LC_CTYPE'] || env['LANG']
  return locale ? /utf-?8/i.test(locale) : platform === 'darwin'
}
