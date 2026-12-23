import { PassThrough } from 'node:stream'
import { expect, test, vi } from 'vitest'
import { translator } from '../../src/i18n/index.js'
import { runPlain } from '../../src/ui/plain.js'
import { createSession, type Services, type SessionOptions } from '../../src/ui/session.js'
import { sampleProfile, sampleServices } from '../fixtures.js'

function session(
  change: Partial<Services> = {},
  start?: SessionOptions['start'],
  profiles = [sampleProfile()],
) {
  const input = new PassThrough()
  const output = new PassThrough()
  let text = ''
  output.on('data', (d: Buffer) => (text += d.toString()))
  const code = runPlain({
    session: createSession(
      sampleServices({ check: () => Promise.reject(new Error('offline')), ...change }, profiles),
      { translate: (lang) => translator(lang ?? 'en'), ...(start && { start }) },
    ),
    width: 30,
    version: '1.2.3',
    input,
    output,
  })
  const answer = async (line: string, expected: string) => {
    text = ''
    input.write(line + '\n')
    await vi.waitFor(() => {
      expect(text).toContain(expected)
    })
  }
  return { input, code, answer, text: () => text }
}

test('numbered text menu goes through details, a failed check and exit', async () => {
  const s = session()
  await vi.waitFor(() => {
    expect(s.text()).toContain('1. Choose an existing profile')
    expect(s.text()).toContain('3. Check access of my')
  })
  for (const line of s.text().split('\n')) expect(line.length).toBeLessThanOrEqual(30)
  expect(s.text()).toMatch(/^[\x20-\x7e\n]+$/)
  await s.answer('9', 'Choose a number from 1 to 7.')
  await s.answer('4', 'Email comes from')
  await s.answer('2', '7. Exit')
  await s.answer('3', '1. Check again')
  await s.answer('2', '7. Exit')
  s.input.write('7\n')
  expect(await s.code).toBe(0)
})

test('a profile can be created and applied without cursor movement', async () => {
  const s = session({}, { page: 'method' }, [])
  await s.answer('3', 'Profile name')
  await s.answer('', 'Enter a value')
  await s.answer('Personal', 'Commit author')
  await s.answer('<', 'Personal')
  await s.answer('', 'Commit author')
  await s.answer('=', 'Commit email')
  await s.answer('alex@home.example', 'optional')
  await s.answer('', 'Profile color')
  await s.answer('1', '1. Save profile')
  await s.answer('1', 'Profile saved')
  await s.answer('1', '1. Cancel')
  expect(s.text()).toContain('->')
  await s.answer('2', 'Done')
  s.input.end()
  expect(await s.code).toBe(0)
})

test('end of input exits cleanly', async () => {
  const s = session()
  s.input.end()
  expect(await s.code).toBe(0)
})
