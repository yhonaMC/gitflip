import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { listAccounts, readEmails } from './adapters/gh.js'
import { readIdentity } from './adapters/git.js'
import { createRunner } from './adapters/process.js'
import { createStore, storePaths } from './adapters/store.js'
import { createChanges } from './app/change.js'
import { checkProject, readDiagnosis } from './app/diagnose.js'
import { inspect } from './app/inspect.js'
import { createProfiles } from './app/profiles.js'
import { createTerminal, shortPath } from './app/terminal.js'
import { findProfile } from './core/profile.js'
import { resolveLang, translator, type Lang, type Translate } from './i18n/index.js'
import { doctorReport, doctorView } from './ui/doctor.js'
import { runPlain, viewText } from './ui/plain.js'
import { createSession, type Services, type Step } from './ui/session.js'
import { parseShell, runShell, shellStart } from './shell.js'
import { createTheme, supportsUnicode } from './ui/theme.js'
import { MAX_WIDTH, PLAIN_BELOW, viewOf, type ErrorCode } from './ui/view.js'

const { env, stdin, stdout, stderr } = process

const translate = (option?: Lang, saved: Lang | null = null) =>
  translator(
    resolveLang(option ?? saved ?? undefined, env, Intl.DateTimeFormat().resolvedOptions().locale),
  )

const readVersion = () => {
  const file = readFileSync(new URL('../package.json', import.meta.url), 'utf8')
  return (JSON.parse(file) as { version: string }).version
}

const COMMANDS = ['status', 'profiles', 'add', 'use', 'undo', 'doctor', 'shell'] as const
type Command = (typeof COMMANDS)[number]

function parse(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      json: { type: 'boolean' },
      plain: { type: 'boolean' },
      lang: { type: 'string' },
      shell: { type: 'string' },
      file: { type: 'string' },
    },
  })
  const { lang } = values
  if (lang !== undefined && lang !== 'es' && lang !== 'en') throw new TypeError('usage')
  const known: Lang | undefined = lang
  const [name, ...rest] = positionals
  const command: Command | undefined = COMMANDS.find((c) => c === name)
  const words = { use: 1, shell: 2 }[command as string] ?? 0
  if (
    (name !== undefined && !command) ||
    rest.length > words ||
    (values.json && command !== 'status' && command !== 'doctor' && command !== 'shell') ||
    ((values.shell !== undefined || values.file !== undefined) && command !== 'shell')
  )
    throw new TypeError('usage')
  const shell = command === 'shell' ? parseShell(rest, values) : null
  return { ...values, lang: known, command, profile: rest[0], shell }
}

type Reported = ErrorCode | 'USAGE' | 'TERMINAL' | 'PROFILE'
function report(code: Reported, json: boolean, t: Translate): number {
  const message = t(`error.${code}`)
  if (json) stdout.write(JSON.stringify({ version: 1, error: { code, message } }, null, 2) + '\n')
  else stderr.write(message + '\n')
  if (code === 'USAGE' || code === 'TERMINAL') return 2
  return code === 'NOT_A_REPOSITORY' ? 3 : 1
}

export async function main(args: string[]): Promise<number> {
  const json = args.includes('--json')
  const paths = storePaths(env)
  const store = createStore(paths)
  const profiles = createProfiles(store)
  const library = await profiles.load()
  const saved = library.ok ? library.language : null

  let options: ReturnType<typeof parse>
  try {
    options = parse(args)
  } catch {
    return report('USAGE', json, translate(undefined, saved))
  }
  const t = translate(options.lang, saved)

  if (options.help) {
    stdout.write(t('cli.help') + '\n')
    return 0
  }
  if (options.version) {
    stdout.write(readVersion() + '\n')
    return 0
  }

  try {
    const run = createRunner({ cwd: process.cwd(), env })
    const columns = stdout.columns || MAX_WIDTH + 1
    const width = Math.min(columns - 1, MAX_WIDTH)
    const interactive = stdin.isTTY && stdout.isTTY
    const { command } = options
    const changes = createChanges(run, env, store)
    const unicode = supportsUnicode(env, process.platform)
    const terminal = createTerminal({
      run,
      env,
      cwd: process.cwd(),
      paths,
      store,
      program: {
        // fnm gives each session a folder that disappears with it.
        node: /fnm_multishells/.test(process.execPath)
          ? realpathSync(process.execPath)
          : process.execPath,
        cli: fileURLToPath(new URL('./cli.js', import.meta.url)),
      },
    })
    const { shell } = options
    if (shell) {
      const code = await runShell(shell, { terminal, unicode, width, json, interactive, t })
      if (code !== null) return code
    }

    if (!interactive && (command === 'add' || command === 'use' || command === 'undo'))
      return report('TERMINAL', false, t)

    if (interactive && command !== 'status' && !options.json) {
      const start: Step = shell ? shellStart(shell) : { page: 'home' }
      if (command === 'profiles') start.page = 'profiles'
      else if (command === 'add') start.page = 'method'
      else if (command === 'doctor') start.page = 'doctor'
      else if (command === 'use' || command === 'undo') {
        // Without a project there is nothing to review: say so and stop, as `status` does.
        const inspection = await inspect(run, env)
        if (!inspection.ok) return report(inspection.error, false, t)
        start.page = command
        if (options.profile !== undefined) {
          const found = library.ok ? findProfile(library.profiles, options.profile) : undefined
          // An unreadable file is explained on screen, with ways to recover it.
          if (library.ok && !found) return report('PROFILE', false, t)
          start.page = !found ? 'library' : found.github ? 'parts' : 'review'
          if (found) start.profileId = found.id
        }
      }
      if (!library.ok && start.page !== 'undo' && start.page !== 'doctor' && command && !shell)
        start.page = 'library'

      const services: Services = {
        inspect: (signal) => inspect(run, env, signal),
        check: (status, signal) => checkProject(run, changes, status, signal),
        accounts: (signal) => listAccounts(run, signal),
        emails: (login, signal) => readEmails(run, login, signal),
        diagnose: () => readDiagnosis(run, changes),
        identity: (signal) => readIdentity(run, signal),
        profiles,
        changes,
        terminal,
        unicode,
        folders: { config: shortPath(paths.config), state: shortPath(paths.state) },
      }
      const session = createSession(services, {
        translate: (language) => translate(options.lang, language),
        start,
      })
      const version = readVersion()
      const plain =
        options.plain ||
        env['TERM'] === 'dumb' ||
        env['INK_SCREEN_READER'] === 'true' ||
        columns < PLAIN_BELOW
      return plain
        ? await runPlain({ session, version, width, input: stdin, output: stdout })
        : // Loaded on demand: scripts using `status` do not pay for React and Ink.
          await (
            await import('./ui/App.js')
          ).openApp({
            session,
            version,
            theme: createTheme({
              depth: env['NO_COLOR'] ? 1 : stdout.getColorDepth(),
              unicode,
            }),
          })
    }

    if (command === 'profiles') {
      if (!library.ok) {
        stderr.write(t('finding.LIBRARY') + '\n')
        return 1
      }
      for (const { name, email, github } of library.profiles)
        stdout.write([name, email, github?.username ?? ''].join('\t').trimEnd() + '\n')
      return 0
    }

    if (command === 'doctor') {
      const [inspection, clone, diagnosis] = await Promise.all([
        inspect(run, env),
        changes.read(),
        readDiagnosis(run, changes),
      ])
      const data = { inspection, clone, library, check: null }
      const document = doctorReport(data, diagnosis, t)
      stdout.write(
        json
          ? JSON.stringify(document, null, 2) + '\n'
          : viewText(doctorView(data, diagnosis, t), width),
      )
      return document.summary.error ? 1 : 0
    }

    const [inspection, clone] = await Promise.all([inspect(run, env), json ? null : changes.read()])
    if (!inspection.ok) return report(inspection.error, json, t)
    stdout.write(
      json
        ? JSON.stringify(inspection.status, null, 2) + '\n'
        : viewText(viewOf('home', { inspection, check: null, library, clone }, t), width),
    )
    return 0
  } catch {
    // The original error may contain paths or tool output: do not print it.
    return report('UNEXPECTED', json, t)
  }
}
