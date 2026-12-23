import { readFileSync } from 'node:fs'
import { cloneFile, libraryFile, type StorePaths } from '../adapters/paths.js'
import { readPrompt } from '../adapters/prompt-git.js'
import type { Env, Run } from '../adapters/process.js'
import {
  COLOR_MODES,
  DEFAULT_PREFERENCES,
  indicate,
  OUTSIDE,
  PLACEMENTS,
  STYLES,
  SYMBOL_SETS,
  UNDETERMINED,
  type Facts,
  type Indicator,
  type Preferences,
} from '../core/indicator.js'
import { checkField, COLORS, FIELDS, type Profile } from '../core/profile.js'

/**
 * Reads what the indicator needs. store.ts validates the same files with Zod before anything is
 * written from them. Loading Zod costs more than all of this, so here a wrong value is skipped.
 */

type Json = Record<string, unknown>
const object = (value: unknown): Json =>
  typeof value === 'object' && value !== null ? (value as Json) : {}
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

function readJson(file: string, latest: number): Json {
  try {
    const json = object(JSON.parse(readFileSync(file, 'utf8')))
    return typeof json['version'] === 'number' && json['version'] <= latest ? json : {}
  } catch {
    return {}
  }
}

function profileFrom(value: unknown): Profile | null {
  const p = object(value)
  const username = object(p['github'])['username']
  const text = {
    name: p['name'],
    authorName: p['authorName'],
    email: p['email'],
    github: username ?? '',
  }
  const valid = FIELDS.every((f) => typeof text[f] === 'string' && checkField(f, text[f], []).ok)
  if (!valid || typeof p['id'] !== 'string') return null
  return {
    ...(p as unknown as Profile),
    color: COLORS.find((c) => c === p['color']) ?? 'default',
  }
}

export function readPreferences(file: string): Preferences {
  const json = readJson(file, 1)
  const one = <T extends string>(options: readonly T[], key: keyof Preferences) =>
    options.find((o) => o === json[key]) ?? (DEFAULT_PREFERENCES[key] as T)
  return {
    enabled: json['enabled'] === true,
    style: one(STYLES, 'style'),
    symbols: one(SYMBOL_SETS, 'symbols'),
    color: one(COLOR_MODES, 'color'),
    placement: one(PLACEMENTS, 'placement'),
  }
}

export function readLanguage(paths: StorePaths): 'es' | 'en' | null {
  const { language } = readJson(libraryFile(paths), 1)
  return language === 'es' || language === 'en' ? language : null
}

export interface Resolved {
  indicator: Indicator
  /** Files whose change may change the answer. */
  watch: string[]
}

export async function resolvePrompt(
  run: Run,
  env: Env,
  cwd: string,
  paths: StorePaths,
): Promise<Resolved> {
  const { result, watch } = await readPrompt(run, env, cwd)
  watch.push(libraryFile(paths))
  if (!result.ok) {
    // Not a project, or no Git to tell: nothing to show. Otherwise the doubt is shown.
    const silent = result.error === 'NOT_A_REPOSITORY' || result.error === 'GIT_MISSING'
    return { indicator: silent ? OUTSIDE : UNDETERMINED, watch }
  }
  const { cloneId, author, push } = result.value
  const record = cloneFile(paths, cloneId)
  watch.push(record)

  const clone = readJson(record, 2)
  const last = object(clone['last'])
  const keys = list(last['changes']).map((change) => object(change)['key'])
  const facts: Facts = {
    author,
    push,
    profiles: list(readJson(libraryFile(paths), 1)['profiles']).flatMap(
      (value) => profileFrom(value) ?? [],
    ),
    applied:
      typeof last['profileId'] === 'string'
        ? {
            profileId: last['profileId'],
            author: keys.some((key) => key === 'user.name' || key === 'user.email'),
            account: Boolean(last['account']),
          }
        : null,
    pending: Boolean(clone['pending']),
  }
  return { indicator: indicate(facts), watch }
}
