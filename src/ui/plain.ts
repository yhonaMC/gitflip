import { createInterface } from 'node:readline'
import { clean } from '../core/identity.js'
import type { Session } from './session.js'
import { PLAIN_THEME } from './theme.js'
import { layout, lineText, pageLines, type MenuItem, type View } from './view.js'

export const viewText = (view: View, width: number) =>
  pageLines(view, width, PLAIN_THEME).map(lineText).join('\n') + '\n'

interface PlainProps {
  session: Session
  version: string
  width: number
  input: NodeJS.ReadableStream
  output: NodeJS.WritableStream
}

const option = ({ label, value, hint, detail }: MenuItem, i: number) =>
  `${i + 1}. ${label}${value === undefined ? '' : `: ${value}`}${hint ? ` (${hint})` : ''}` +
  (detail ? `, ${detail}` : '')

/** Sequential numbered menu for screen readers, dumb terminals and very narrow windows. */
export async function runPlain({ session, version, width, input, output }: PlainProps) {
  const readline = createInterface({ input, output, terminal: false })
  const fit = (...texts: string[]) =>
    layout(
      texts.map((text) => ({ text })),
      width,
      PLAIN_THEME,
    )
      .map(lineText)
      .join('\n')
  const state: { exit: number | null; interrupted: boolean } = { exit: null, interrupted: false }
  const interrupt = () => {
    state.interrupted = true
    readline.close()
  }
  process.once('SIGINT', interrupt)
  // A write in progress is taken back, and the loop below waits for it.
  readline.once('close', session.dispose)
  // One iterator for the whole session, so lines typed early are not lost.
  const answers = readline[Symbol.asyncIterator]()
  const ask = async (prompt: string) => {
    output.write(fit(prompt + ' _').slice(0, -1))
    const answer = await answers.next()
    return answer.done ? null : answer.value
  }
  const closed = () => (state.interrupted ? 130 : (state.exit ?? 0))

  try {
    output.write(`${session.t()('app.name')} ${version}\n`)
    await session.start((code) => {
      state.exit = code
    })
    for (;;) {
      const view = session.view()
      if (!view || state.interrupted || state.exit !== null) return closed()
      const t = session.t()
      const notice = session.notice()
      output.write(
        `\n${notice ? viewText({ ...view, title: '', blocks: [notice] }, width).trimStart() + '\n' : ''}`,
      )
      output.write(`${viewText(view, width)}\n`)

      const { field, actions } = view
      if (field) {
        if (field.error) output.write(fit(field.error) + '\n')
        if (field.value) output.write(fit(t('plain.current', { value: clean(field.value) })) + '\n')
        if (field.suggestion) output.write(fit(t('plain.suggestion')) + '\n')
        if (field.optional && field.value) output.write(fit(t('plain.clear')) + '\n')
        const answer = await ask(t('plain.field'))
        if (answer === null) return closed()
        const text = answer.trim()
        if (text === '<') session.back()
        else if (text === '=' && field.suggestion) session.submit(field.suggestion)
        else if (text === '-' && field.optional) session.submit('')
        else session.submit(text || field.value)
        continue
      }

      output.write(`${fit(...actions.map(option))}\n\n`)
      let action: string | undefined
      while (!action) {
        const answer = await ask(t('plain.prompt'))
        if (answer === null) return closed()
        action = actions[Number(answer.trim()) - 1]?.id
        if (!action) output.write(fit(t('plain.invalid', { max: String(actions.length) })) + '\n')
      }
      const done = session.act(action)
      const now = session.view()
      if (now?.busy)
        output.write(fit(...now.blocks.flatMap((b) => ('text' in b ? b.text : []))) + '\n')
      await done
    }
  } finally {
    process.off('SIGINT', interrupt)
    readline.close()
  }
}
