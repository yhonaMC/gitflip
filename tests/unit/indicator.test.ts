import stringWidth from 'string-width'
import { describe, expect, test } from 'vitest'
import { hookScript, quote, SHELLS } from '../../src/adapters/shell/hooks.js'
import {
  draw,
  indicate,
  OUTSIDE,
  STYLES,
  UNDETERMINED,
  type Facts,
  type Indicator,
  type Look,
} from '../../src/core/indicator.js'
import { promptWords } from '../../src/i18n/prompt.js'
import { sampleProfile, sampleStatus } from '../fixtures.js'

const personal = sampleProfile()
const facts = (change: Partial<Facts> = {}): Facts => ({
  author: { name: 'Alex Rivera', email: 'alex@home.example' },
  push: sampleStatus().push,
  profiles: [personal],
  applied: null,
  pending: false,
  ...change,
})
const push = (change: Partial<Facts['push']>) => ({ ...sampleStatus().push, ...change })
const other = push({ account: { login: 'someone-else', basis: 'preference' } })

describe('which identity is shown', () => {
  const applied = { profileId: personal.id, author: true, account: true }
  test.each<[string, Partial<Facts>, Partial<Indicator>]>([
    ['author and account match', {}, { state: 'profile' }],
    ['the applied profile is complete', { applied }, { state: 'profile' }],
    ['the account is another one', { push: other }, { state: 'author' }],
    ['no profile matches', { profiles: [] }, { state: 'none', profile: null }],
    [
      'only the email matches',
      { author: { name: 'Robin', email: 'alex@home.example' } },
      { state: 'none', profile: null },
    ],
    [
      'two profiles share everything',
      { profiles: [personal, sampleProfile({ id: 'b', name: 'Otro' })] },
      { state: 'several', profile: null },
    ],
    [
      'two profiles share the author and the account tells them apart',
      {
        profiles: [
          sampleProfile({ id: 'b', github: { username: 'b', host: 'github.com' } }),
          personal,
        ],
      },
      { state: 'profile', profile: { name: 'Personal', color: 'violet' } },
    ],
    [
      'only the author was applied',
      { applied: { ...applied, account: false }, push: other },
      { state: 'author' },
    ],
    ['something changed after applying', { applied, push: other }, { alert: 'DIFFERS' }],
    ['a change was interrupted', { applied, pending: true }, { alert: 'PENDING' }],
    ['the author is incomplete', { author: { name: 'A', email: null } }, { alert: 'AUTHOR' }],
    [
      'the address has a password',
      { push: push({ embeddedCredentials: true }) },
      { alert: 'EMBEDDED' },
    ],
  ])('%s', (_, change, expected) => {
    expect(indicate(facts(change))).toMatchObject(expected)
  })
})

const look = (change: Partial<Look> = {}): Look => ({
  style: 'compact',
  symbols: 'unicode',
  unicode: true,
  words: promptWords.es,
  measure: stringWidth,
  ...change,
})
const here = indicate(facts())

test.each([
  ['compact', '● Personal · alex-home'],
  ['minimal', '● Personal'],
  ['username', '● alex-home'],
  ['detailed', '● Personal · alex-home · HTTPS'],
  ['alerts', ''],
] as const)('style %s', (style, text) => {
  expect(draw(here, look({ style })).text).toBe(text)
})

test('symbols: ASCII only, or none', () => {
  const ascii = draw(here, look({ symbols: 'ascii', unicode: false })).text
  expect(ascii).toBe('[Personal - alex-home]')
  expect(draw(here, look({ symbols: 'none' })).text).toBe('Personal · alex-home')
})

test('every style shows an alert, and none shows anything outside a project', () => {
  const alert = indicate(facts({ pending: true }))
  for (const style of STYLES) {
    expect(draw(alert, look({ style }))).toMatchObject({ tone: 'warning' })
    expect(draw(alert, look({ style })).text).toMatch(/^! /)
    expect(draw(OUTSIDE, look({ style })).text).toBe('')
  }
  // Not a question mark, which looks like a character the terminal could not draw.
  expect(draw(UNDETERMINED, look()).text).toMatch(/^○ /)
  expect(draw(UNDETERMINED, look({ symbols: 'ascii', unicode: false })).text).toMatch(/^\[\? /)
})

test('SSH without a known account does not invent one', () => {
  const ssh = indicate(facts({ push: push({ transport: 'ssh', account: null }) }))
  expect(draw(ssh, look({ style: 'username' })).text).toMatch(/^○ /)
  expect(draw(ssh, look()).text).toContain('SSH')
})

describe('names are only text', () => {
  const named = (name: string) =>
    draw({ ...here, profile: { name, color: 'violet' } }, look({ style: 'minimal' })).text
  test('long names are cut by whole characters', () => {
    expect(named('a'.repeat(60))).toBe('● ' + 'a'.repeat(23) + '…')
    const family = '👨‍👩‍👧'
    const cut = named(family.repeat(20))
    expect(stringWidth(cut)).toBeLessThanOrEqual(26)
    expect(cut.replaceAll(family, '')).toBe('● …')
    expect(named('n\u0303'.repeat(40)).normalize('NFD')).not.toMatch(/n…/)
  })
  test('control sequences and shell syntax do not survive', () => {
    const text = named('a\x1b[31m$(id)`id`%F{red}\\w\r\n\u202eb')
    // eslint-disable-next-line no-control-regex
    expect(text).not.toMatch(/[\x00-\x1f\x7f\u202e$`%\\{}]/)
  })
})

describe('scripts', () => {
  const program = { node: "/opt/o'node", cli: '/x/$(id)/`id`/cli.js', marks: '/m @CLI@' }
  test.each(SHELLS)('%s: paths are literals and no marker is left', (shell) => {
    const script = hookScript(shell, program)
    expect(script).toContain('/x/$(id)/`id`/cli.js')
    expect(script).not.toMatch(/@(NODE|ENV|FIND|ALWAYS|MODE|PROTOCOL|MAX_AGE|NARROW)@/)
    expect(script).not.toMatch(/\b(Invoke-Expression|iex|eval)\b/)
  })
  test.each(['powershell', 'pwsh'] as const)('%s: only ASCII, whatever the paths', (shell) => {
    const script = hookScript(shell, { ...program, cli: 'C:\\José 中\\cli.js' }, true)
    expect(script).not.toMatch(/[^ -~\s]/)
  })
  test('quotes', () => {
    expect(quote.ps1("a'b")).toBe("'a''b'")
    // Windows PowerShell damages other characters on their way through a pipe.
    expect(quote.ps1('a’ñ')).toBe("('a'+[char]8217+''+[char]241+'')")
    expect(quote.bash("a'b")).toBe(`'a'\\''b'`)
    expect(quote.fish("a'b\\")).toBe("'a\\'b\\\\'")
  })
})
