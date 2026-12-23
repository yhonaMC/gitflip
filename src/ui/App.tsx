import { Box, render, useInput, usePaste, useWindowSize } from 'ink'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { fieldLines, headerLine, Lines, menuLines, menuWindow } from './components.js'
import type { Session, Step } from './session.js'
import type { Theme } from './theme.js'
import {
  COMPACT_BELOW,
  layout,
  lineText,
  MAX_WIDTH,
  pageLines,
  viewOf,
  type Line,
  type MenuItem,
  type Page,
} from './view.js'

export interface AppProps {
  session: Session
  theme: Theme
  version: string
  /** `summary` is what should stay in the terminal after leaving. */
  onExit: (code: number, summary?: string) => void
}

const MARGIN = 2
/** Rows of content kept in sight when a menu does not fit. */
const MIN_BODY = 3

/** Pages whose text stays in the terminal after leaving from them. */
const LASTING: Page[] = ['termResult', 'termRemoved']

const segmenter = new Intl.Segmenter()
/** End of the character before `at`, counting an accent or an emoji as one character. */
const previous = (text: string, at: number) =>
  at - ([...segmenter.segment(text.slice(0, at))].at(-1)?.segment.length ?? 0)
const following = (text: string, at: number) =>
  at + ([...segmenter.segment(text.slice(at))][0]?.segment.length ?? 0)

export function App({ session, theme, version, onExit }: AppProps) {
  const { columns, rows } = useWindowSize()
  useSyncExternalStore(session.subscribe, session.version)
  const cursor = useRef<{ step: Step; at: number } | null>(null)

  const margin = columns >= COMPACT_BELOW + MARGIN * 2 ? MARGIN : 0
  const width = Math.max(1, Math.min(columns - 1 - margin, MAX_WIDTH))
  const leave = useRef<(code: number) => void>(() => undefined)
  useEffect(() => {
    leave.current = (code) => {
      const data = session.data()
      if (code === 130 || !data) {
        onExit(code)
        return
      }
      // The result of an installation says more than the project does.
      const last = LASTING.includes(session.step().page) ? session.view() : null
      const lines = pageLines(last ?? viewOf('home', data, session.t()), width, theme)
      onExit(code, lines.map(lineText).join('\n') + '\n')
    }
  })
  useEffect(() => {
    void session.start((code) => {
      leave.current(code)
    })
    return session.dispose
  }, [session])

  const t = session.t()
  const step = session.step()
  const view = session.view()
  const field = view?.field
  const at = cursor.current?.step === step ? cursor.current.at : (field?.value.length ?? 0)

  const notice = session.notice()
  const title = view ? layout([{ heading: view.title }], width, theme) : []
  // Non-breaking spaces keep each key next to its meaning when the hints wrap.
  const hints = view ? theme.text(t(view.keys)).replace(/(?<! ) (?! )/g, '\u00a0') : ''
  const keys = view ? layout([{ text: hints, muted: true }], width, theme) : []
  const blocks = view
    ? [...(notice ? [notice, ...(view.blocks.length ? [{ text: '' }] : [])] : []), ...view.blocks]
    : []
  const body = layout(blocks, width, theme)
  const input = field ? fieldLines(field, at, width, theme) : []

  // Header, blank separators, and one row so the terminal never scrolls the top away.
  const room = rows - title.length - keys.length - input.length - 4 - (body.length ? 1 : 0)
  const all = view?.actions ?? []
  const whole = menuLines(all, 0, width, theme).flat().length
  // The content gives way first, down to a few rows. Then the menu shows only a part.
  const menuRoom = Math.max(2, Math.min(whole, room - Math.min(body.length, MIN_BODY)))
  const bodyRoom = room - menuRoom
  const paged = body.length > bodyRoom
  // Paging adds an option to the menu, which takes one row of the content.
  const size = Math.max(1, paged ? bodyRoom - 1 : bodyRoom)
  const parts = Math.ceil(body.length / size)
  const part = paged ? (step.part ?? 0) % parts : 0
  const visible = paged ? body.slice(part * size, (part + 1) * size) : body
  const more: MenuItem[] = paged ? [{ id: 'more', label: t('action.more') }] : []
  const actions = [...more, ...all]
  const wanted = step.focus ?? (paged ? null : view?.focus)
  const index = Math.max(
    0,
    actions.findIndex((a) => a.id === wanted),
  )
  const menu = menuWindow(
    menuLines(actions, index, width, theme),
    index,
    menuRoom + (paged ? 1 : 0),
  )

  const write = (text: string, position: number) => {
    cursor.current = { step, at: position }
    session.edit(text)
  }
  /** The session is read here, not from the last render: keys may arrive faster. */
  const typed = () => {
    const value = step.text ?? ''
    return { value, at: cursor.current?.step === step ? cursor.current.at : value.length }
  }
  const insert = (text: string) => {
    const { value, at } = typed()
    write(value.slice(0, at) + text + value.slice(at), at + text.length)
  }

  usePaste(
    (text) => {
      session.clearNotice()
      insert(text.trim().replace(/[\r\n]+/g, ' '))
    },
    { isActive: field !== undefined },
  )

  useInput((input, key) => {
    if (key.ctrl && input === 'c') {
      session.interrupt()
      return
    }
    session.clearNotice()
    if (key.escape) session.back()
    else if (field) {
      const { value, at } = typed()
      if (key.return) session.submit(value)
      else if (key.tab) {
        if (field.suggestion) write(field.suggestion, field.suggestion.length)
      } else if (key.leftArrow) write(value, previous(value, at))
      else if (key.rightArrow) write(value, following(value, at))
      else if (key.home) write(value, 0)
      else if (key.end) write(value, value.length)
      else if (key.backspace) {
        const start = previous(value, at)
        write(value.slice(0, start) + value.slice(at), start)
      } else if (key.delete) write(value.slice(0, at) + value.slice(following(value, at)), at)
      else if (input && !key.ctrl && !key.meta && !key.upArrow && !key.downArrow)
        // Without bracketed paste, pasted text arrives here with its line ends.
        insert(input.replace(/[\r\n]+/g, ' '))
    } else if (key.upArrow || key.downArrow) {
      const next = actions[(index + (key.upArrow ? -1 : 1) + actions.length) % actions.length]
      if (next) session.place({ focus: next.id })
    } else if (key.return) {
      const action = actions[index]?.id
      if (action === 'more') session.place({ focus: 'more', part: part + 1 })
      else if (action) void session.act(action)
    } else if (input === '?') session.help()
  })

  if (!view)
    return (
      <Lines
        lines={
          session.slow() ? layout([{ text: t('loading.local'), symbol: 'info' }], width, theme) : []
        }
        theme={theme}
      />
    )
  const blank: Line = []
  const screen: Line[] = [
    headerLine(t('app.name'), version),
    ...title,
    blank,
    ...(visible.length ? [...visible, blank] : []),
    ...input,
    ...menu,
    blank,
    ...keys,
  ]
  // Only when there is a spare row besides the one that prevents scrolling.
  const top = margin && screen.length + 2 <= rows ? 1 : 0
  return (
    <Box marginLeft={margin} marginTop={top}>
      <Lines lines={screen} theme={theme} />
    </Box>
  )
}

/**
 * Uses the alternate screen: a normal one re-wraps old rows when the window gets narrower and
 * leaves pieces behind. On exit the terminal shows what it had before, plus a short summary.
 */
export async function openApp(props: Omit<AppProps, 'onExit'>): Promise<number> {
  let result = { code: 0, summary: '' }
  const app = render(
    <App
      {...props}
      onExit={(code, summary = '') => {
        result = { code, summary }
        app.unmount()
      }}
    />,
    { exitOnCtrlC: false, interactive: true, alternateScreen: true },
  )
  await app.waitUntilExit()
  process.stdout.write(result.summary)
  return result.code
}
