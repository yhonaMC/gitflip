import { expect, test } from 'vitest'
import { suggestEmail } from '../../src/core/profile.js'

test.each([
  ['alex@gmail.co', 'alex@gmail.com'],
  ['alex@gmial.com', 'alex@gmail.com'],
  ['alex@GMAIL.CON', 'alex@gmail.com'],
  ['alex@hotmial.com', 'alex@hotmail.com'],
  ['alex@outlok.com', 'alex@outlook.com'],
  ['1+alex@users.noreply.github.co', '1+alex@users.noreply.github.com'],
])('%s looks like %s', (typed, better) => {
  expect(suggestEmail(typed)).toBe(better)
})
test.each([
  'alex@gmail.com',
  'alex@ymail.com',
  'alex@mail.com',
  'alex@hotmail.es',
  'alex@outlook.es',
  'alex@yahoo.co.uk',
  'alex@example.com',
  'alex@users.noreply.github.com',
])('%s is left alone', (email) => {
  expect(suggestEmail(email)).toBeNull()
})
