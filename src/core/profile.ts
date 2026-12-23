import { clean, safeLogin, type Ident } from './identity.js'

/** What GitFlip manages. A profile is never proof of a session, and holds no credentials. */
export interface Profile {
  /** Stable even when the name changes. */
  id: string
  name: string
  authorName: string
  email: string
  github: { username: string; host: string } | null
  color: ProfileColor
  createdAt: string
  updatedAt: string
}

export const COLORS = ['violet', 'blue', 'green', 'cyan', 'amber', 'rose', 'default'] as const
export type ProfileColor = (typeof COLORS)[number]

/** Profile values as they are typed. An empty `github` means no account. */
export interface Draft {
  name: string
  authorName: string
  email: string
  github: string
  color: ProfileColor
}
export const FIELDS = ['name', 'authorName', 'email', 'github'] as const
export type Field = (typeof FIELDS)[number]
export type FieldError =
  'REQUIRED' | 'CONTROL' | 'TOO_LONG' | 'DUPLICATE' | 'AUTHOR' | 'EMAIL' | 'LOGIN'

const MAX: Record<Field, number> = { name: 40, authorName: 100, email: 254, github: 40 }

const nameKey = (name: string) => name.trim().normalize('NFKC').toLowerCase()

export const findProfile = (profiles: Profile[], name: string) =>
  profiles.find((p) => nameKey(p.name) === nameKey(name))

// Git drops these from both ends of a name (older versions also drop a final dot).
const TRIMMED_BY_GIT = /^[\s.,:;<>"\\']+|[\s.,:;<>"\\']+$/g
const asGitWrites = (name: string | null) => (name ?? '').replace(TRIMMED_BY_GIT, '')

// Deliberately simple: one @, a domain with a dot, nothing that breaks `Name <email>`.
const EMAIL = /^[^\s@<>(),:;"\\]+@[^\s@<>(),:;"\\[\].]+(\.[^\s@<>(),:;"\\[\].]+)+$/

/** `id` is the profile being edited, which may keep its own name. */
export function checkField(
  field: Field,
  raw: string,
  profiles: Profile[],
  id?: string,
): { ok: true; value: string } | { ok: false; error: FieldError } {
  let value = raw.trim().normalize('NFC')
  const bad = (error: FieldError) => ({ ok: false, error }) as const
  if (value === '') return field === 'github' ? { ok: true, value } : bad('REQUIRED')
  if (clean(value) !== value) return bad('CONTROL')
  if (value.length > MAX[field]) return bad('TOO_LONG')
  if (field === 'name' && profiles.some((p) => p.id !== id && nameKey(p.name) === nameKey(value)))
    return bad('DUPLICATE')
  if (field === 'authorName' && (/[<>]/.test(value) || asGitWrites(value) === ''))
    return bad('AUTHOR')
  if (field === 'email' && !EMAIL.test(value)) return bad('EMAIL')
  if (field === 'github') {
    value = value.replace(/^@/, '')
    if (!safeLogin(value)) return bad('LOGIN')
  }
  return { ok: true, value }
}

export const sameIdent = (a: Ident, b: Ident) =>
  a.email === b.email && asGitWrites(a.name) === asGitWrites(b.name)

export const authorOf = (p: Profile): Ident => ({ name: p.authorName, email: p.email })

export type ProfileState =
  /** Applied here with GitFlip, and Git still uses its author. */
  | 'selected'
  /** Applied here, but only one half of the profile is in place. */
  | 'authorOnly'
  | 'accountOnly'
  /** Applied here with GitFlip, but the identity is another one now. */
  | 'differs'
  /** Never applied here; name and email happen to be the same. */
  | 'matches'

export function profileState(
  profile: Profile,
  author: Ident,
  selected: string | null,
  /** Account the push is expected to use. */
  pushLogin: string | null,
): ProfileState | null {
  const same = sameIdent(authorOf(profile), author)
  if (profile.id !== selected) return same ? 'matches' : null
  const { github } = profile
  if (!github) return same ? 'selected' : 'differs'
  const sameAccount = github.username.toLowerCase() === pushLogin?.toLowerCase()
  if (same) return sameAccount ? 'selected' : 'authorOnly'
  return sameAccount ? 'accountOnly' : 'differs'
}

const DOMAINS = [
  'gmail.com',
  'hotmail.com',
  'outlook.com',
  'yahoo.com',
  'icloud.com',
  'users.noreply.github.com',
]
/** Real domains that are one letter away from those. */
const REAL = ['ymail.com', 'email.com', 'mail.com']

/** One letter added, missing, changed or swapped with the next one. */
function isOneAway(a: string, b: string) {
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const [x, y] = [a.slice(i), b.slice(i)]
  return (
    x.slice(1) === y ||
    x === y.slice(1) ||
    x.slice(1) === y.slice(1) ||
    (x.slice(2) === y.slice(2) && x[0] === y[1] && x[1] === y[0])
  )
}

/** The address that was probably meant, when the domain looks mistyped. Only a suggestion. */
export function suggestEmail(email: string): string | null {
  const at = email.lastIndexOf('@') + 1
  const domain = email.slice(at).toLowerCase()
  if (DOMAINS.includes(domain) || REAL.includes(domain)) return null
  const meant = DOMAINS.find((d) => isOneAway(domain, d))
  return meant ? email.slice(0, at) + meant : null
}
