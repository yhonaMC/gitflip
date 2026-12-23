import type { Diagnosis } from '../app/diagnose.js'
import { diagnose, type Check, type Fix, type Level } from '../core/doctor.js'
import { isKey, type Translate } from '../i18n/index.js'
import type { Symbol } from './theme.js'
import {
  GAP,
  item,
  person,
  statusMessage,
  type Block,
  type MenuItem,
  type View,
  type ViewData,
} from './view.js'

/** The diagnosis as a screen and as a JSON document. */

const SYMBOL: Record<Level, Symbol> = {
  ok: 'success',
  info: 'info',
  warning: 'warning',
  error: 'error',
  unverified: 'unknown',
}

const checksOf = (data: ViewData, diagnosis: Diagnosis) =>
  diagnose({
    ...diagnosis,
    inspection: data.inspection,
    profiles: data.library?.ok ? data.library.profiles : null,
    clone: data.clone?.ok ? data.clone : null,
    check: data.check,
  })

/** Explanation and what to do. Never names, addresses or accounts. */
export function checkText({ id, code }: Check, t: Translate): string {
  if (code === 'OK') return t(`doctor.ok.${id}`)
  const key = [`doctor.${code}`, `finding.${code}`, `block.${code}`, `error.${code}`].find(isKey)
  return key ? t(key) : t('error.UNEXPECTED')
}

/** The value itself, only for the screen. */
function detail(id: Check['id'], { inspection }: ViewData, { versions }: Diagnosis, t: Translate) {
  if (id === 'git' || id === 'gh') return versions[id]
  if (!inspection.ok) return null
  const { repository, author, push, gh } = inspection.status
  if (id === 'repository') return repository
  if (id === 'author') return person(author)
  if (id === 'push') return push.account?.login
  if (id === 'method' && push.credentialHelper) return t(`helper.${push.credentialHelper}`)
  return id === 'ghAccount' ? gh.user : null
}

export function doctorView(data: ViewData, diagnosis: Diagnosis, t: Translate): View {
  const checks = checksOf(data, diagnosis)
  const fixes = [...new Set(checks.flatMap((c) => c.fix ?? []))]
  const serious = checks.filter((c) => c.level === 'error' || c.level === 'warning').length
  const fixItem = (fix: Fix): MenuItem =>
    fix === 'add' && data.library?.ok && !data.library.profiles.length
      ? { id: 'add', label: t('action.addFirst') }
      : item(fix, t)
  return {
    title: t('doctor.title'),
    blocks: [
      serious
        ? statusMessage('warning', t('doctor.some', { count: String(serious) }))
        : statusMessage('success', t('doctor.none')),
      GAP,
      ...checks.map((check): Block => {
        const value = detail(check.id, data, diagnosis, t)
        return {
          symbol: SYMBOL[check.level],
          label: t(`check.${check.id}`),
          value:
            check.level === 'ok'
              ? t('level.ok')
              : `${t(`level.${check.level}`)}. ${checkText(check, t)}`,
          note: value && check.level === 'ok' ? { text: value } : undefined,
        }
      }),
    ],
    actions: [...fixes.map(fixItem), item('refresh', t), item('back', t)],
    keys: 'keys.inner',
  }
}

const COMMANDS: Record<Fix, string> = {
  use: 'gitflip use',
  add: 'gitflip add',
  undo: 'gitflip undo',
  library: 'gitflip profiles',
  check: 'gitflip',
  recover: 'gitflip',
}

/** Public contract of `gitflip doctor --json`. Additive changes only within version 1. */
export function doctorReport(data: ViewData, diagnosis: Diagnosis, t: Translate) {
  const checks = checksOf(data, diagnosis)
  const count = (level: Level) => checks.filter((c) => c.level === level).length
  return {
    version: 1 as const,
    summary: {
      ok: count('ok'),
      info: count('info'),
      warning: count('warning'),
      error: count('error'),
      unverified: count('unverified'),
    },
    checks: checks.map((check) => ({
      id: check.id,
      status: check.level,
      code: check.code,
      message: checkText(check, t),
      command: check.fix ? COMMANDS[check.fix] : null,
    })),
  }
}
