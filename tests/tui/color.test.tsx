import { cleanup, render } from 'ink-testing-library'
import { afterEach, expect, test, vi } from 'vitest'

// Ink's color library reads this once, when it loads.
vi.hoisted(() => {
  process.env['FORCE_COLOR'] = '3'
})
const { App } = await import('../../src/ui/App.js')
const { createTheme } = await import('../../src/ui/theme.js')
const { translator } = await import('../../src/i18n/index.js')
const { createSession } = await import('../../src/ui/session.js')
const { sampleServices } = await import('../fixtures.js')

afterEach(cleanup)

const frame = async (depth: number) => {
  const app = render(
    <App
      session={createSession(sampleServices(), { translate: () => translator('en') })}
      version="1.2.3"
      theme={createTheme({ depth, unicode: true })}
      onExit={() => undefined}
    />,
  )
  await vi.waitFor(() => {
    expect(app.lastFrame()).toContain('Next commit')
  })
  return app.lastFrame() ?? ''
}

test('NO_COLOR themes emit no escape codes even on a color terminal', async () => {
  // eslint-disable-next-line no-control-regex
  expect(await frame(1)).not.toMatch(/\x1b/)
})

test('the palette reaches the terminal, with basic colors as fallback', async () => {
  expect(await frame(24)).toContain('\x1b[38;2;167;139;250m')
  const basic = await frame(4)
  expect(basic).toContain('\x1b[35m')
  expect(basic).not.toContain('38;2')
})
