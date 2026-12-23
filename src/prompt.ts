import { resolve } from 'node:path'
import { WriteStream } from 'node:tty'
import { parseArgs } from 'node:util'
import { storePaths, terminalFile } from './adapters/paths.js'
import { createRunner } from './adapters/process.js'
import { readLanguage, readPreferences, resolvePrompt } from './app/resolve-prompt.js'
import { draw, PROTOCOL, STYLES, type Drawn, type Look } from './core/indicator.js'
import { resolveLang, type Lang } from './i18n/lang.js'
import { promptWords } from './i18n/prompt.js'
import { sgr, supportsUnicode } from './ui/theme.js'

/**
 * `gitflip prompt`: a program of its own, without React, Ink, Zod or the catalogs, because a
 * shell waits for it. It never writes, never uses the network and never asks for a credential.
 */

const { env, stdout } = process

export async function prompt(args: string[]): Promise<number> {
  const hook = args.includes('--hook')
  try {
    const { values } = parseArgs({
      args,
      options: {
        style: { type: 'string' },
        path: { type: 'string' },
        lang: { type: 'string' },
        json: { type: 'boolean' },
        plain: { type: 'boolean' },
        'no-color': { type: 'boolean' },
        // For the scripts GitFlip installs: also returns the files to watch.
        hook: { type: 'boolean' },
        always: { type: 'boolean' },
      },
    })
    const style = STYLES.find((s) => s === values.style)
    const lang = (['es', 'en'] as const).find((l) => l === values.lang)
    if ((values.style !== undefined && !style) || (values.lang !== undefined && !lang))
      return usage()

    const paths = storePaths(env)
    const file = terminalFile(paths)
    const preferences = readPreferences(file)
    if (hook && !preferences.enabled && !values.always) {
      // Watching the preferences is enough to notice when it is turned on again.
      stdout.write([PROTOCOL, preferences.placement, '', '', '', '', file].join('\n') + '\n')
      return 0
    }

    const cwd = resolve(values.path ?? '.')
    const run = createRunner({ cwd, env })
    const { indicator, watch } = await resolvePrompt(run, env, cwd, paths)

    const unicode = !values.plain && supportsUnicode(env, process.platform)
    const { symbols } = preferences
    const look: Look = {
      style: style ?? preferences.style,
      symbols: values.plain
        ? 'ascii'
        : symbols === 'auto'
          ? unicode
            ? 'unicode'
            : 'ascii'
          : symbols,
      unicode: unicode || (symbols === 'unicode' && !values.plain),
      words: promptWords[language(lang, readLanguage(paths))],
    }
    const names = [indicator.profile?.name, indicator.account?.login].join('')
    // Only text with wide or combined characters needs the library that measures it.
    if (/[^\x20-\x7e]/.test(names)) look.measure = (await import('string-width')).default

    const drawn = draw(indicator, look)
    if (values.json) {
      stdout.write(JSON.stringify({ ...indicator, text: drawn.text }) + '\n')
      return 0
    }
    const plain =
      values.plain === true || values['no-color'] === true || preferences.color === 'none'
    const color = (depth: number, { text, tone }: Drawn) =>
      text && !plain ? sgr(tone, depth, preferences.color === 'basic') : ''

    if (hook) {
      const depth = WriteStream.prototype.getColorDepth(env)
      const short = draw(indicator, {
        ...look,
        style: look.style === 'alerts' ? 'alerts' : 'minimal',
      })
      // A path with a line break cannot be sent, so that file is not watched.
      const files = [file, ...watch].filter((path) => !/[\r\n]/.test(path))
      stdout.write(
        [
          PROTOCOL,
          preferences.placement,
          drawn.text,
          short.text,
          color(depth, drawn),
          // Between the indicator and the prompt. The scripts decide whether it fits there.
          look.unicode && look.symbols !== 'ascii' ? '│' : '|',
          ...files,
        ].join('\n') + '\n',
      )
      return 0
    }
    const code = stdout.isTTY ? color(stdout.getColorDepth(env), drawn) : ''
    stdout.write(code ? `\x1b[${code}m${drawn.text}\x1b[39m` : drawn.text)
    return 0
  } catch (error) {
    // A prompt never shows a trace. A wrong option is the only thing worth a code.
    return !hook && error instanceof TypeError && 'code' in error ? usage() : hook ? 1 : 0
  }
}

function usage() {
  process.stderr.write('gitflip --help\n')
  return 2
}

/** Asking the system for its language loads a lot, so it is the last resort. */
const language = (option: Lang | undefined, saved: Lang | null): Lang =>
  option ??
  saved ??
  (env['LC_ALL'] || env['LC_MESSAGES'] || env['LANG']
    ? resolveLang(undefined, env, '')
    : resolveLang(undefined, env, Intl.DateTimeFormat().resolvedOptions().locale))
