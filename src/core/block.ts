/**
 * The lines GitFlip manages inside a file of the person. No I/O.
 *
 * Files are handled as text with one character per byte, or as UTF-16 when they start with its
 * mark. Everything outside the block goes back exactly as it was, whatever its encoding is.
 */

export const BEGIN = '# >>> gitflip managed integration >>>'
export const END = '# <<< gitflip managed integration <<<'

export interface FileText {
  text: string
  encoding: 'bytes' | 'utf16le' | 'utf16be'
}

export function decode(data: Buffer): FileText {
  if (data[0] === 0xff && data[1] === 0xfe)
    return { text: data.toString('utf16le'), encoding: 'utf16le' }
  if (data[0] === 0xfe && data[1] === 0xff && data.length % 2 === 0)
    return { text: Buffer.from(data).swap16().toString('utf16le'), encoding: 'utf16be' }
  return { text: data.toString('latin1'), encoding: 'bytes' }
}

export function encode({ text, encoding }: FileText): Buffer {
  if (encoding === 'bytes') return Buffer.from(text, 'latin1')
  const data = Buffer.from(text, 'utf16le')
  return encoding === 'utf16be' ? data.swap16() : data
}

/** Our line may hold a path with accents: in a file of bytes those are written as UTF-8. */
const asIn = ({ encoding }: FileText, line: string) =>
  encoding === 'bytes' ? Buffer.from(line, 'utf8').toString('latin1') : line

const eolOf = (text: string, fallback: string) => {
  const crlf = text.split('\r\n').length - 1
  const lf = text.split('\n').length - 1 - crlf
  return crlf + lf === 0 ? fallback : crlf > lf ? '\r\n' : '\n'
}

export type BlockState =
  | 'missing'
  | 'ok'
  /** The marks are fine but someone changed what is between them. */
  | 'altered'
  /** A mark is missing, repeated or out of order, so its limits cannot be trusted. */
  | 'broken'

interface Found {
  state: BlockState
  /** Including the line end that follows. */
  from: number
  to: number
  inside: string[]
}

export function findBlock(file: FileText, line: string): Found {
  const { text } = file
  const at = (mark: string) =>
    [...text.matchAll(new RegExp(`^${mark}[ \\t]*(?=\\r?$)`, 'gm'))].map((m) => m.index)
  const [begin, ...begins] = at(BEGIN)
  const [end, ...ends] = at(END)
  const none = { from: 0, to: 0, inside: [] }
  if (begin === undefined && end === undefined) return { ...none, state: 'missing' }
  if (begin === undefined || end === undefined || begins.length || ends.length || end < begin)
    return { ...none, state: 'broken' }
  const inside = text.slice(begin, end).split(/\r?\n/).slice(1, -1)
  const rest = /^[^\n]*\n?/.exec(text.slice(end))?.[0].length ?? 0
  const same = inside.length === 1 && inside[0] === asIn(file, line)
  return { state: same ? 'ok' : 'altered', from: begin, to: end + rest, inside }
}

/** At the end, because it wraps the prompt chosen by what comes before. */
export function addBlock(file: FileText, line: string, eol: string): FileText {
  const { text } = file
  const end = eolOf(text, eol)
  const bare = /^\ufeff?$/.test(text) || text.endsWith('\n')
  const block = [BEGIN, asIn(file, line), END].join(end)
  // Without a final line end the block has none either: that is how removing it knows.
  return { ...file, text: text + (bare ? block + end : end + block) }
}

/** Lines someone added inside the block belong to them, so they stay. null: limits unknown. */
export function removeBlock(file: FileText, line: string): FileText | null {
  const { state, from, to, inside } = findBlock(file, line)
  if (state === 'missing' || state === 'broken') return null
  const { text } = file
  const end = eolOf(text, '\n')
  const theirs = inside.filter((l) => l !== asIn(file, line) && !l.includes('gitflip'))
  let before = text.slice(0, from)
  const kept = theirs.map((l) => l + end).join('')
  if (!theirs.length && to === text.length && !text.endsWith('\n'))
    before = before.replace(/\r?\n$/, '')
  return { ...file, text: before + kept + text.slice(to) }
}
