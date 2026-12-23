import { describe, expect, test } from 'vitest'
import { createTheme, supportsUnicode } from '../../src/ui/theme.js'

describe('colors degrade with the terminal', () => {
  test.each([
    [24, '#A78BFA', true],
    [8, '#A78BFA', true],
    [4, 'magenta', true],
    [1, undefined, false],
  ])('%i bits', (depth, primary, bold) => {
    const theme = createTheme({ depth, unicode: true })
    expect(theme.color('primary')).toBe(primary)
    expect(theme.bold).toBe(bold)
    expect(theme.color(undefined)).toBeUndefined()
  })
})

test('symbols and typography have an ASCII version', () => {
  const { symbols, text } = createTheme({ depth: 1, unicode: false })
  // eslint-disable-next-line no-control-regex
  expect(Object.values(symbols).join('') + text('↑ ↓ Mover… «ñ»')).toMatch(/^[\x00-\x7fñ«»]+$/)
  expect(new Set(Object.values(symbols)).size).toBe(8)
})

test.each([
  ['win32', { WT_SESSION: 'x' }, true],
  ['win32', { TERM_PROGRAM: 'WarpTerminal' }, true],
  ['win32', {}, false],
  ['linux', { LANG: 'es_ES.UTF-8' }, true],
  ['linux', { LANG: 'es_ES.UTF-8', LC_ALL: 'C' }, false],
  ['linux', { LANG: 'es_ES.UTF-8', TERM: 'linux' }, false],
  ['darwin', {}, true],
] as const)('unicode support on %s with %j', (platform, env, expected) => {
  expect(supportsUnicode(env, platform)).toBe(expected)
})
