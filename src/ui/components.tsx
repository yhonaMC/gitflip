import { Box, Text } from 'ink'
import stringWidth from 'string-width'
import wrapAnsi from 'wrap-ansi'
import { clean } from '../core/identity.js'
import type { Theme } from './theme.js'
import { COMPACT_BELOW, lineText, wrap, type Line, type MenuItem, type View } from './view.js'

// Lines arrive already wrapped by `layout`, so that paging and resizing can count rows.
// Rows, account lists, messages and empty states are blocks in view.ts, shared with text mode.

export function Lines({ lines, theme }: { lines: Line[]; theme: Theme }) {
  return (
    <Box flexDirection="column">
      {lines.map((line, i) => (
        <Text key={i}>
          {lineText(line) === ''
            ? ' '
            : line.map((span, j) => {
                const color = theme.color(span.tone)
                return (
                  <Text key={j} bold={theme.bold && span.bold === true} {...(color && { color })}>
                    {span.text}
                  </Text>
                )
              })}
        </Text>
      ))}
    </Box>
  )
}

export const headerLine = (name: string, version: string): Line => [
  { text: name, tone: 'primary', bold: true },
  { text: `  v${version}`, tone: 'muted' },
]

/** Lines of each option, so that a long menu can be cut between options. */
export function menuLines(
  actions: MenuItem[],
  selected: number,
  width: number,
  theme: Theme,
): Line[][] {
  // One column for the marks when some option has one, so the names stay aligned.
  const marked = actions.some((a) => a.badge && a.value === undefined)
  const labels = actions.map((a) => (a.value === undefined ? 0 : stringWidth(a.label)))
  const column = Math.max(...labels, 0) + 2
  return actions.map(({ label, hint, value, detail, badge }, i): Line[] => {
    const style = i === selected ? ({ tone: 'primary', bold: true } as const) : {}
    const pointer: Line = [
      { text: (i === selected ? theme.symbols.selected : ' ') + ' ', ...style },
    ]
    const dot: Line = badge ? [{ text: theme.symbols.badge + ' ', tone: badge }] : []
    const muted = (text: string, indent: number) =>
      wrap(text, width - indent).map((part): Line => [
        { text: ' '.repeat(indent) },
        { text: part, tone: 'muted' },
      ])

    if (value !== undefined) {
      const fits = width >= COMPACT_BELOW
      const room = width - 2 - (fits ? column : 2) - dot.length * 2
      const [first = '', ...rest] = wrap(value, room)
      const indent = ' '.repeat(2 + (fits ? column : 2))
      const name = { text: fits ? label.padEnd(column) : label, ...style }
      return [
        ...(fits
          ? [[...pointer, name, ...dot, { text: first }]]
          : [
              [...pointer, name],
              [{ text: indent }, ...dot, { text: first }],
            ]),
        ...rest.map((text): Line => [{ text: indent + text }]),
      ]
    }

    const indent = marked ? 4 : 2
    const lead: Line = badge ? [...pointer, ...dot] : pointer
    const [first = '', ...rest] = wrap(label, width - (badge ? 4 : 2))
    const line: Line = [...lead, { text: first, ...style }]
    const note = { text: `  ${hint ?? ''}`, tone: 'muted' as const }
    const beside = hint && !rest.length && stringWidth(lineText([...line, note])) <= width
    return [
      beside ? [...line, note] : line,
      ...rest.map((text): Line => [{ text: ' '.repeat(badge ? 4 : 2) + text, ...style }]),
      ...(hint && !beside ? muted(hint, indent) : []),
      ...(detail ? muted(detail, indent) : []),
    ]
  })
}

/** Options that fit in `room` rows around the selected one. */
export function menuWindow(items: Line[][], selected: number, room: number): Line[] {
  let [from, to] = [selected, selected + 1]
  let used = items[selected]?.length ?? 0
  for (;;) {
    const before = items[from - 1]
    const after = items[to]
    if (after && used + after.length <= room) {
      used += after.length
      to++
    } else if (before && used + before.length <= room) {
      used += before.length
      from--
    } else break
  }
  return items.slice(from, to).flat()
}

/** The text being typed. The cursor is a visible character, so it needs no color. */
export function fieldLines(
  { value, error }: NonNullable<View['field']>,
  cursor: number,
  width: number,
  theme: Theme,
): Line[] {
  const text = `${clean(value.slice(0, cursor))}${theme.symbols.cursor}${clean(value.slice(cursor))}`
  return [
    ...wrapAnsi(text, Math.max(1, width - 2), { hard: true, trim: false, wordWrap: false })
      .split('\n')
      .map((part, i): Line => [
        { text: i ? '  ' : theme.symbols.selected + ' ', tone: 'primary', bold: true },
        { text: part },
      ]),
    ...(error
      ? wrap(error, width - 2).map((part, i): Line => [
          { text: i ? '  ' : theme.symbols.error + ' ', tone: 'error' },
          { text: part },
        ])
      : []),
  ]
}
