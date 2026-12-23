import { describe, expect, test } from 'vitest'
import {
  addBlock,
  BEGIN,
  decode,
  encode,
  END,
  findBlock,
  removeBlock,
} from '../../src/core/block.js'

const LINE = "if (Test-Path 'C:/ñ/gitflip.ps1') { . 'C:/ñ/gitflip.ps1' }"
const utf16be = (text: string) => Buffer.from('\ufeff' + text, 'utf16le').swap16()

const FILES: [string, Buffer][] = [
  ['empty', Buffer.alloc(0)],
  ['LF', Buffer.from('a\nb\n')],
  ['CRLF', Buffer.from('a\r\nb\r\n')],
  ['without a final line end', Buffer.from('a\nb')],
  ['CRLF without a final line end', Buffer.from('a\r\nb')],
  ['mixed line ends', Buffer.from('a\r\nb\nc\r\n')],
  ['blank lines at the end', Buffer.from('a\n\n\n')],
  ['UTF-8 with accents', Buffer.from('# configuración ñ 😀\n')],
  ['UTF-8 with mark', Buffer.from('\ufeffa\r\n')],
  ['only a mark', Buffer.from('\ufeff')],
  ['Latin-1', Buffer.from([0x23, 0xe1, 0xf1, 0x0a])],
  ['UTF-16 LE', Buffer.from('\ufeffañ\r\nb\r\n', 'utf16le')],
  ['UTF-16 LE without a final line end', Buffer.from('\ufeffañ\r\nb', 'utf16le')],
  ['UTF-16 BE', utf16be('añ\r\nb\r\n')],
]

describe.each(FILES)('a file: %s', (_, before) => {
  const added = encode(addBlock(decode(before), LINE, '\r\n'))
  test('gets the block once, and gives back the same bytes without it', () => {
    expect(added.equals(before)).toBe(false)
    expect(added.subarray(0, before.length).equals(before)).toBe(true)
    expect(findBlock(decode(added), LINE).state).toBe('ok')
    const clean = removeBlock(decode(added), LINE)
    expect(clean && encode(clean).equals(before)).toBe(true)
  })
})

test('the block uses the line ends and the encoding of the file', () => {
  const crlf = encode(addBlock(decode(Buffer.from('a\r\n')), LINE, '\n')).toString('utf8')
  expect(crlf).toBe(`a\r\n${BEGIN}\r\n${LINE}\r\n${END}\r\n`)
  const wide = encode(addBlock(decode(Buffer.from('\ufeffa\n', 'utf16le')), LINE, '\n'))
  expect(wide.toString('utf16le')).toBe(`\ufeffa\n${BEGIN}\n${LINE}\n${END}\n`)
})

const file = (text: string) => decode(Buffer.from(text))
const block = `${BEGIN}\n${LINE}\n${END}\n`

test('what was written after the block stays', () => {
  const clean = removeBlock(file(`a\n${block}b\n`), LINE)
  expect(clean?.text).toBe('a\nb\n')
})

test('lines of the person inside the block stay when it is removed', () => {
  const altered = file(`a\n${BEGIN}\n${LINE}\nmine\n${END}\nb`)
  expect(findBlock(altered, LINE).state).toBe('altered')
  expect(removeBlock(altered, LINE)?.text).toBe('a\nmine\nb')
})

test.each([
  ['the end is missing', `a\n${BEGIN}\n${LINE}\n`],
  ['the beginning is missing', `a\n${END}\n`],
  ['it is repeated', block + block],
  ['the order is wrong', `${END}\n${BEGIN}\n`],
])('broken marks are never guessed: %s', (_, text) => {
  expect(findBlock(file(text), LINE).state).toBe('broken')
  expect(removeBlock(file(text), LINE)).toBeNull()
})

test('a mark inside another line is not a mark', () => {
  expect(findBlock(file(`echo "${BEGIN}"\n`), LINE).state).toBe('missing')
})
