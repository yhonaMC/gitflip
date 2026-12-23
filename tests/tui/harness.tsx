import { cleanup, render } from 'ink-testing-library'
import { afterEach, expect, vi } from 'vitest'
import type { GithubCheck } from '../../src/core/identity.js'
import type { Profile } from '../../src/core/profile.js'
import { translator } from '../../src/i18n/index.js'
import { App, type AppProps } from '../../src/ui/App.js'
import { createSession, type Services, type SessionOptions } from '../../src/ui/session.js'
import { createTheme } from '../../src/ui/theme.js'
import { sampleServices, sampleStatus } from '../fixtures.js'

afterEach(cleanup)

export const verified: GithubCheck = {
  status: 'done',
  accounts: [
    { login: 'alex-work', active: true, state: 'unconfirmed', reason: 'not_found' },
    { login: 'alex-home', active: false, state: 'write', reason: null },
  ],
  partial: false,
  branch: 'open',
}
const keys = {
  up: '\x1b[A',
  down: '\x1b[B',
  left: '\x1b[D',
  enter: '\r',
  esc: '\x1b',
  ctrlC: '\x03',
  tab: '\t',
  backspace: '\x7f',
}

export function open(change: Partial<Services> = {}, size?: { columns: number; rows: number }) {
  return openWith({ services: change }, size)
}

export function openWith(
  {
    services: change = {},
    lang = 'es',
    profiles = [],
    start,
  }: {
    services?: Partial<Services>
    lang?: 'es' | 'en'
    profiles?: Profile[]
    start?: SessionOptions['start']
  },
  size?: { columns: number; rows: number },
) {
  const onExit = vi.fn<AppProps['onExit']>()
  const inspect = vi.fn<Services['inspect']>(() =>
    Promise.resolve({ ok: true, status: sampleStatus() }),
  )
  const check = vi.fn<Services['check']>(() => Promise.resolve(verified))
  const services = sampleServices({ inspect, check, ...change }, profiles)
  const session = createSession(services, {
    translate: (saved) => translator(saved ?? lang),
    ...(start && { start }),
  })
  const app = render(
    <App
      session={session}
      theme={createTheme({ depth: 1, unicode: true })}
      version="1.2.3"
      onExit={onExit}
    />,
  )
  const resize = (columns: number, rows: number) => {
    Object.defineProperty(app.stdout, 'columns', { value: columns, configurable: true })
    Object.defineProperty(app.stdout, 'rows', { value: rows, configurable: true })
    app.stdout.emit('resize')
  }
  const { columns, rows } = size ?? { columns: 80, rows: 40 }
  resize(columns, rows)
  const frame = () => (app.lastFrame() ?? '').replaceAll('\u00a0', ' ')
  const sees = (text: string) =>
    vi.waitFor(() => {
      expect(frame()).toContain(text)
    })
  const press = async (key: keyof typeof keys | '?') => {
    app.stdin.write(key === '?' ? '?' : keys[key])
    // Ink holds a lone Esc briefly to tell it apart from an arrow sequence.
    await new Promise((resolve) => setTimeout(resolve, key === 'esc' ? 60 : 15))
  }
  const type = async (text: string) => {
    app.stdin.write(text)
    await new Promise((resolve) => setTimeout(resolve, 15))
  }
  /** Moves the focus to the option that starts with this text. */
  const focus = async (label: string) => {
    for (let i = 0; i < 20 && !focused().startsWith(label); i++) await press('down')
    expect(focused()).toContain(label)
  }
  const choose = async (label: string) => {
    await focus(label)
    await press('enter')
  }
  const focused = () => /^ *› (?:● )?(.*)$/m.exec(frame())?.[1] ?? ''
  return {
    ...app,
    session,
    services,
    frame,
    sees,
    press,
    type,
    focus,
    choose,
    focused,
    resize,
    onExit,
    inspect,
    check,
  }
}
