import type { PromptWords } from '../i18n/prompt.js'
import { clean, type Ident, type Status } from './identity.js'
import { authorOf, profileState, sameIdent, type Profile, type ProfileColor } from './profile.js'

/** What the terminal indicator says about a project. No I/O: runs on every refresh of a prompt. */

/** First line of the answer to the shells. They ignore anything else. */
export const PROTOCOL = 'gitflip-prompt-2'

export const STYLES = ['compact', 'minimal', 'username', 'detailed', 'alerts'] as const
export type Style = (typeof STYLES)[number]
export const SYMBOL_SETS = ['auto', 'unicode', 'ascii', 'none'] as const
export const COLOR_MODES = ['profile', 'basic', 'none'] as const
/** `prompt`: before the prompt of the shell. `variable`: only in GITFLIP_PROMPT, for an engine. */
export const PLACEMENTS = ['prompt', 'variable'] as const

export interface Preferences {
  /** Off until the person installs the integration. */
  enabled: boolean
  style: Style
  symbols: (typeof SYMBOL_SETS)[number]
  color: (typeof COLOR_MODES)[number]
  placement: (typeof PLACEMENTS)[number]
}
export const DEFAULT_PREFERENCES: Preferences = {
  enabled: false,
  style: 'compact',
  symbols: 'auto',
  color: 'profile',
  placement: 'prompt',
}

export interface Facts {
  author: Ident
  push: Status['push']
  profiles: Profile[]
  /** Profile applied here with GitFlip, and which halves of it were written. */
  applied: { profileId: string | null; author: boolean; account: boolean } | null
  pending: boolean
}

export const ALERTS = ['PENDING', 'AUTHOR', 'EMBEDDED', 'DIFFERS'] as const
export type Alert = (typeof ALERTS)[number]

/** Contract of `gitflip prompt --json`, with `text`. Additive changes only within version 1. */
export interface Indicator {
  version: 1
  state:
    | 'outside'
    /** Everything the profile defines is in place. */
    | 'profile'
    | 'author'
    | 'account'
    /** Several profiles share this author and the account does not tell them apart. */
    | 'several'
    | 'none'
    | 'alert'
    | 'unknown'
  profile: { name: string; color: ProfileColor } | null
  /** Account Git is expected to use. Deduced from settings, never proof of access. */
  account: { login: string; basis: string } | null
  transport: Status['push']['transport']
  remote: Status['push']['status']
  alert: Alert | null
}

export const OUTSIDE: Indicator = {
  version: 1,
  state: 'outside',
  profile: null,
  account: null,
  transport: null,
  remote: 'none',
  alert: null,
}
export const UNDETERMINED: Indicator = { ...OUTSIDE, state: 'unknown', remote: 'unavailable' }

const accountFits = ({ github }: Profile, login: string | null) =>
  !github || github.username.toLowerCase() === login?.toLowerCase()

export function indicate({ author, push, profiles, applied, pending }: Facts): Indicator {
  const login = push.account?.login ?? null
  const base = {
    version: 1,
    account: push.account,
    transport: push.transport,
    remote: push.status,
    alert: null,
  } as const
  const as = (state: Indicator['state'], p: Profile | null): Indicator => ({
    ...base,
    state,
    profile: p && { name: p.name, color: p.color },
  })
  const alert = (code: Alert, p: Profile | null = null) => ({ ...as('alert', p), alert: code })

  const selected = profiles.find((p) => p.id === applied?.profileId)
  if (pending) return alert('PENDING')
  if (!author.name || !author.email) return alert('AUTHOR')
  if (push.embeddedCredentials) return alert('EMBEDDED')

  if (selected && applied) {
    const state = profileState(selected, author, selected.id, login)
    if (state === 'selected') return as('profile', selected)
    // Half a profile is fine when only that half was asked for. Otherwise something changed it.
    if (state === 'authorOnly' && !applied.account) return as('author', selected)
    if (state === 'accountOnly' && !applied.author) return as('account', selected)
    return alert('DIFFERS', selected)
  }

  // Never by email alone: the name counts too, and the account when the profile has one.
  const same = profiles.filter((p) => sameIdent(authorOf(p), author))
  const whole = same.filter((p) => accountFits(p, login))
  // One that names the account says more than one without an account.
  const exact = whole.some((p) => p.github) ? whole.filter((p) => p.github) : whole
  const [only, ...others] = exact.length ? exact : same
  if (!only) return as('none', null)
  if (others.length) return as('several', null)
  return as(exact.length ? 'profile' : 'author', only)
}

/** Columns a text takes. The default is right for ASCII only. */
export type Measure = (text: string) => number

const MAX_NAME = 24
const segmenter = () => new Intl.Segmenter()

/** Cuts by whole characters, so that an accent or an emoji is never split. */
function fit(text: string, measure: Measure, more: string): string {
  if (measure(text) <= MAX_NAME) return text
  let out = ''
  for (const { segment } of segmenter().segment(text)) {
    if (measure(out + segment) > MAX_NAME - measure(more)) break
    out += segment
  }
  return out.trimEnd() + more
}

/**
 * Names may come from an untrusted project, and every shell and engine expands different
 * characters. Hooks never evaluate the text; this keeps it harmless if something else does.
 */
export const harmless = (text: string) =>
  clean(text).replace(
    /[^\ufe0f\u200d\p{L}\p{M}\p{N}\p{Extended_Pictographic} ._@+\-&,/#()']/gu,
    '_',
  )

export interface Look {
  style: Style
  symbols: 'unicode' | 'ascii' | 'none'
  /** Whether the terminal can draw typography, also without symbols. */
  unicode: boolean
  words: PromptWords
  measure?: Measure
}

export interface Drawn {
  text: string
  tone: ProfileColor | 'warning' | 'muted'
}

/** One line without control characters. Empty when there is nothing to say. */
export function draw(i: Indicator, look: Look): Drawn {
  const { style, symbols, unicode, words, measure = (t: string) => t.length } = look
  const more = unicode ? '…' : '...'
  const name = (text: string) => fit(harmless(text), measure, more)
  const show = (mark: '●' | '!' | '?', parts: (string | null)[], tone: Drawn['tone']): Drawn => {
    const body = parts.filter((p) => p !== null).join(unicode ? ' · ' : ' - ')
    const text =
      symbols === 'none'
        ? body
        : symbols === 'ascii'
          ? `[${mark === '●' ? '' : mark + ' '}${body}]`
          : // A question mark there looks like a character that could not be drawn.
            `${mark === '?' ? '○' : mark} ${body}`
    return { text, tone }
  }

  if (i.state === 'outside') return { text: '', tone: 'muted' }
  if (i.alert) return show('!', [words[i.alert]], 'warning')
  if (style === 'alerts') return { text: '', tone: 'muted' }
  if (i.state === 'unknown') return show('?', [words.undetermined], 'muted')

  const login = i.account && name(i.account.login)
  const tone = i.profile?.color ?? 'muted'
  if (style === 'username') {
    if (login) return show('●', [login], tone)
    if (i.transport === 'ssh') return show('?', [words.ssh], 'muted')
    return show('?', [i.remote === 'none' ? words.noRemote : words.noAccount], 'muted')
  }

  const label =
    i.profile &&
    name(i.profile.name) +
      (i.state === 'author' || i.state === 'account' ? ` (${words[i.state]})` : '')
  const parts = [label ?? words[i.state === 'several' ? 'several' : 'noProfile']]
  if (style !== 'minimal') {
    if (login) parts.push(login)
    const { transport } = i
    if (
      transport === 'ssh' ||
      (style === 'detailed' && (transport === 'https' || transport === 'http'))
    )
      parts.push(transport.toUpperCase())
  }
  return show(label ? '●' : '?', parts, tone)
}
