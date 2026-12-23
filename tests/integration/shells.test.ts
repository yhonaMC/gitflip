import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { findExecutable } from '../../src/adapters/process.js'
import { hookScript, quote, SHELLS, syntaxOf, type Shell } from '../../src/adapters/shell/hooks.js'
import { createStore, storePaths } from '../../src/adapters/store.js'
import { createTerminal } from '../../src/app/terminal.js'
import { DEFAULT_PREFERENCES, type Preferences } from '../../src/core/indicator.js'
import { sampleProfile } from '../fixtures.js'
import { ok, sandbox, start, type Sandbox } from './sandbox.js'

// The scripts inside real shells, each with a temporary home. A shell that is not installed is
// skipped; GITFLIP_TEST_ZSH and the like name one that is not in PATH.
const CLI = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))
const programOf = (shell: Shell) => {
  const chosen = process.env[`GITFLIP_TEST_${shell.toUpperCase()}`]
  if (chosen) return chosen
  const found = findExecutable(shell, process.env)
  // That one opens WSL.
  return found && /system32[\\/]bash/i.test(found) ? null : found
}

type Step =
  | { cd: string }
  | { exit: number }
  | { git: [key: string, value: string] }
  | { gitflip: string[] }
  | { hook: true }
  /** Deletes a file of the sandbox. */
  | { remove: string }
  /** Shows the variable an engine would read. */
  | { variable: true }

/** Fish for Windows only enters folders written like this. */
const posix = (path: string) =>
  slash(path).replace(/^([a-z]):/i, (_, drive: string) => '/' + drive.toLowerCase())
const slash = (path: string) => path.replaceAll('\\', '/')

/**
 * Only the modules PowerShell brings. With a temporary home Windows PowerShell keeps no list of
 * commands, so each session would read every module of the computer: over 20 s on a CI image.
 */
const OWN_MODULES = '$env:PSModulePath = "$PSHOME/Modules"'

/** `lead`: how the prompt that was there before begins. */
async function session(shell: Shell, box: Sandbox, cli = CLI, lead = '') {
  const syntax = syntaxOf(shell)
  const literal = quote[syntax]
  // Loads the file as the installer leaves it.
  const hook = join(box.root, `profile.${syntax}`)
  const paths = storePaths(box.env)
  const service = createTerminal({
    run: () => Promise.resolve(ok(Buffer.from(hook + '\nBypass').toString('base64'))),
    env: box.env,
    cwd: box.root,
    paths,
    store: createStore(paths),
    program: { node: process.execPath, cli },
  })
  const reviewed = await service.plan(shell, hook)
  if (!reviewed.ok) throw new Error(reviewed.error)
  expect(await service.install(reviewed.plan, {})).toEqual({ ok: true })
  const load = syntax === 'fish' ? 'source' : '.'
  const line = (step: Step): string => {
    if ('hook' in step) return `${load} ${literal(syntax === 'ps1' ? hook : slash(hook))}`
    if ('git' in step) return `git config ${step.git.map(literal).join(' ')}`
    if ('gitflip' in step || 'remove' in step) {
      const args =
        'remove' in step
          ? ['-e', 'fs.rmSync(process.argv[1])', step.remove]
          : [CLI, ...step.gitflip]
      const words = [process.execPath, ...args].map((w) => literal(slash(w)))
      return `${syntax === 'ps1' ? '& ' : ''}${words.join(' ')}`
    }
    if (syntax === 'ps1') {
      if ('cd' in step) return `Set-Location -LiteralPath ${literal(step.cd)}`
      if ('exit' in step) return `& ${literal(process.execPath)} -e 'process.exit(${step.exit})'`
      return '"@@var=[$env:GITFLIP_PROMPT]"'
    }
    if ('cd' in step) return `cd ${literal(posix(step.cd))}`
    if ('exit' in step) return `sh -c 'exit ${step.exit}'`
    return syntax === 'fish'
      ? 'echo "@@var=[$GITFLIP_PROMPT]"'
      : 'echo "@@var=[${GITFLIP_PROMPT-}]"'
  }

  /** Text of the prompt after each step, starting with the one before the first. */
  return async (steps: Step[]) => {
    let args: string[]
    let input = ''
    // Each prompt ends with the status it saw and a mark that is easy to find.
    if (syntax === 'ps1') {
      const file = join(box.root, 'session.ps1')
      const show = `"@@" + (prompt)`
      const body = [
        OWN_MODULES,
        `function prompt { "${lead.replace('\n', '`n')}[$(if ($?) { 'ok' } else { 'bad' }) $LASTEXITCODE]@@" }`,
        '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)',
        '$global:LASTEXITCODE = 0',
        line({ hook: true }),
        show,
        // Together in one line, because each line of a script would reset the state.
        ...steps.map((s) => `${line(s)}; ${show}`),
        '"@@errors=$($Error.Count)"',
      ]
      writeFileSync(file, '\ufeff' + body.join('\n'))
      args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file]
    } else if (syntax === 'fish') {
      const file = join(box.root, 'session.fish')
      const body = [
        'function fish_prompt; set -l s $status; echo -n "[$s]@@"; end',
        line({ hook: true }),
        'emit fish_prompt',
        'function show; set -l s $status; echo; echo -n @@; __gitflip_status $s; fish_prompt; echo; end',
        'show',
        ...steps.flatMap((s) => [line(s), 'show']),
        'exit',
      ]
      writeFileSync(file, body.join('\n'))
      args = ['--no-config', '-i', '-C', `source ${literal(slash(file))}`]
    } else {
      const rc = join(box.root, syntax === 'zsh' ? '.zshrc' : 'rc')
      const code = syntax === 'zsh' ? '%?' : '$?'
      const ps1 = `${syntax === 'zsh' ? 'PROMPT' : 'PS1'}=$'${lead.replace('\n', '\\n')}@@[${code}]@@'`
      writeFileSync(rc, [ps1, line({ hook: true }), ''].join('\n'))
      args = syntax === 'zsh' ? ['-i'] : ['--noprofile', '--rcfile', rc, '-i']
      input = [...steps.map(line), 'exit', ''].join('\n')
    }
    const path = Object.keys(box.env).find((k) => /^path$/i.test(k)) ?? 'PATH'
    const env = { ...box.env, ZDOTDIR: box.root, HISTFILE: '', COLUMNS: '100', TERM: 'xterm' }
    const text = await start(programOf(shell) ?? shell, args, {
      cwd: box.root,
      env: { ...env, [path]: box.env[path] ?? '' },
      input,
    }).output
    // eslint-disable-next-line no-control-regex
    const clean = text.replace(/\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[a-zA-Z]|[\x01\x02]/g, '')
    const prompts = [...clean.matchAll(/([^\r\n]*?)\[((?:ok |bad )?\d+)\]@@/g)].map((m) => {
      const raw = (m[1] ?? '').replaceAll('@@', '')
      return { raw, mark: raw.replace(/ │ $/, '').trim(), status: m[2] ?? '' }
    })
    return { prompts, marks: prompts.map((p) => p.mark), text: clean }
  }
}

const prefer = (box: Sandbox, change: Partial<Preferences> = {}) =>
  createStore(storePaths(box.env)).writeTerminal({
    ...DEFAULT_PREFERENCES,
    enabled: true,
    symbols: 'none',
    ...change,
    installs: [{ shell: 'bash', file: join(box.root, 'none'), created: false }],
  })

function projects(box = sandbox()) {
  const { config } = storePaths(box.env)
  mkdirSync(config, { recursive: true })
  const profiles = [
    sampleProfile({ name: 'Home' }),
    sampleProfile({ id: 'w', name: 'Work ñ', email: 'alex@work.example', github: null }),
  ]
  const library = { version: 1, language: 'en', profiles }
  writeFileSync(join(config, 'profiles.json'), JSON.stringify(library))
  const work = box.repo('work')
  const home = box.repo('home ñ $(x)')
  box.git(home, 'config', 'user.email', 'alex@home.example')
  mkdirSync(join(work, 'deep', 'er'), { recursive: true })
  return { box, work, home }
}

describe.each(SHELLS)('%s', (shell) => {
  const it = test.skipIf(!programOf(shell))
  // CI names the shells it must have, so that a missing one is a failure and not a silent skip.
  test.runIf(process.env['GITFLIP_REQUIRE_SHELLS']?.split(' ').includes(shell))('is here', () => {
    expect(programOf(shell)).not.toBeNull()
  })

  it('follows folders, projects and changes, and keeps the exit status', async () => {
    const { box, work, home } = projects()
    await prefer(box)
    const { prompts, marks, text } = await (
      await session(shell, box)
    )([
      { cd: work },
      { cd: join(work, 'deep', 'er') },
      { exit: 7 },
      { git: ['user.email', 'alex@home.example'] },
      { git: ['user.email', 'nobody@example.com'] },
      { cd: home },
      { git: ['credential.username', 'eve$(id)`id`%F{red}'] },
      { cd: box.root },
      { cd: home },
      { hook: true },
    ])
    const expected = ['', 'Work ñ', 'Work ñ', 'Work ñ', 'Home', 'No profile', 'Home']
    expect(marks.slice(0, 7), text).toEqual(
      expected.map((m) => (m === 'Home' ? expect.stringMatching(/^Home/) : m) as string),
    )
    expect(marks.slice(8), text).toEqual(['', marks[7], marks[7]])
    expect(prompts[3]?.status).toMatch(/7$/)
    // One space on each side of the line, and no line without a text.
    for (const { raw, mark } of prompts) expect(raw).toMatch(mark ? /[^ ] │ $/ : /^[^│]*$/)
    if (syntaxOf(shell) === 'ps1') {
      expect(prompts[3]?.status).toMatch(/^bad/)
      expect(text).toContain('@@errors=0')
    }
    expect(text).not.toMatch(/uid=|not found|rror:/)
  })

  it('another terminal turns it off and on, and changes the style', async () => {
    const { box, work } = projects()
    await prefer(box)
    const { marks, text } = await (
      await session(shell, box)
    )([{ cd: work }, { gitflip: ['shell', 'disable'] }, { gitflip: ['shell', 'enable'] }])
    expect(marks, text).toEqual(['', 'Work ñ', '', 'Work ñ'])
  })

  test.skipIf(!programOf(shell) || shell === 'fish')(
    'the line fits prompts that begin with a space or a new line',
    async () => {
      const { box, work } = projects()
      await prefer(box)
      const spaced = await (await session(shell, box, CLI, ' '))([{ cd: work }])
      expect(spaced.prompts[1]?.raw).toMatch(/Work ñ │ $/)
      const below = await (await session(shell, box, CLI, '\n'))([{ cd: work }])
      expect(below.text).toMatch(/Work ñ\r?\n/)
      expect(below.text).not.toContain('│')
    },
  )

  it('a watched file that disappears is a change', async () => {
    const { box, work } = projects()
    await prefer(box)
    box.git(work, 'config', 'extensions.worktreeConfig', 'true')
    box.git(work, 'config', '--worktree', 'user.email', 'alex@home.example')
    const { marks, text } = await (
      await session(shell, box)
    )([{ cd: work }, { remove: join(work, '.git', 'config.worktree') }])
    expect(marks, text).toEqual(['', expect.stringMatching(/^Home/), 'Work ñ'])
  })

  it('tells what this terminal has loaded', async () => {
    const { box } = projects()
    await prefer(box)
    const { text } = await (await session(shell, box))([{ gitflip: ['shell', 'status', '--json'] }])
    // The shells of MSYS2 do not appear as the parent of a Windows program.
    const known = process.platform !== 'win32' || syntaxOf(shell) === 'ps1'
    expect(text).toMatch(known ? /"session": "installed"/ : /"session": "(installed|unknown)"/)
  })

  it('loads from a home with spaces, accents and symbols', async () => {
    const box = sandbox("José 中 $(x)’ `y'")
    // Outside Windows and macOS the person can also choose what follows the home folder.
    box.env['XDG_CONFIG_HOME'] = join(box.home, "ajustes ñ $(x)’ `y'")
    const { work } = projects(box)
    await prefer(box)
    const { marks, text } = await (await session(shell, box))([{ cd: work }])
    expect(marks, text).toEqual(['', 'Work ñ'])
  })

  it('an engine receives the text in a variable, only inside projects', async () => {
    const { box, work } = projects()
    await prefer(box, { placement: 'variable' })
    const { marks, text } = await (
      await session(shell, box)
    )([{ cd: work }, { variable: true }, { cd: box.root }, { variable: true }])
    expect(marks.join('')).toBe('')
    expect(text).toMatch(/@@var=\[Work ñ\][^]*@@var=\[\]/)
  })

  it('without GitFlip the terminal works as before', async () => {
    const { box, work } = projects()
    await prefer(box)
    const { prompts, text } = await (
      await session(shell, box, join(box.root, 'gone.js'))
    )([{ cd: work }, { exit: 3 }])
    expect(prompts.map((p) => p.mark)).toEqual(['', '', ''])
    expect(prompts[2]?.status).toMatch(/3$/)
    expect(text).not.toMatch(/gone\.js|rror:/i)
  })
})

/** As a person tries it, with the encoding Windows PowerShell has by default. */
test.skipIf(!programOf('powershell'))(
  'one session: symbols and paths survive the pipe',
  async () => {
    const { box, work } = projects()
    const show = (text: string) => `(${text}).ToCharArray() | ForEach-Object { [int]$_ }`
    const run = async (...lines: string[]) => {
      const command = [OWN_MODULES, ...lines].join('; ')
      const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command']
      const { output } = start('powershell', [...args, command], {
        cwd: work,
        env: { ...box.env, TERM_PROGRAM: 'WarpTerminal' },
        encoding: 'latin1',
      })
      const codes = (await output).trim().split(/\s+/)
      return codes.map((code) => String.fromCharCode(Number(code))).join('')
    }
    const drawn = await run(
      `& ${quote.ps1(process.execPath)} ${quote.ps1(CLI)} shell init --shell powershell | Out-String | Invoke-Expression`,
      show('prompt'),
    )
    expect(drawn).toContain('● Work ñ')
    expect(drawn).toContain(' │ PS ')
    expect(await run(show(quote.ps1("C:\\José 中’s'")))).toBe("C:\\José 中’s'")
  },
)

test.skipIf(!programOf('bash'))('a script that loads the file does not change', async () => {
  const { box, work } = projects()
  await prefer(box)
  const hook = join(box.root, 'hook.bash')
  writeFileSync(hook, hookScript('bash', { node: process.execPath, cli: CLI, marks: box.root }))
  const { execFileSync } = await import('node:child_process')
  const out = execFileSync(
    programOf('bash') ?? 'bash',
    ['-c', `. ${quote.bash(slash(hook))}; echo "[\${PROMPT_COMMAND-}\${__gitflip_loaded-}]"`],
    { cwd: work, env: box.env, encoding: 'utf8' },
  )
  expect(out).toBe('[]\n')
})

test('a program and what it opened end with their test, and the folder is free', async () => {
  const box = sandbox()
  const pids = join(box.root, 'pids')
  const wait = 'setInterval(() => {}, 1000)'
  const parent = `const { pid } = require('child_process').spawn(process.execPath, ['-e', '${wait}'], { stdio: 'inherit' })
    fs.writeFileSync('pids.new', process.pid + ' ' + pid); fs.renameSync('pids.new', 'pids'); ${wait}`
  const { output, stop } = start(process.execPath, ['-e', parent], { cwd: box.root, env: box.env })
  await expect.poll(() => existsSync(pids), { timeout: 10_000 }).toBe(true)
  const alive = () =>
    readFileSync(pids, 'utf8')
      .split(' ')
      .filter((pid) => {
        try {
          return process.kill(Number(pid), 0)
        } catch {
          return false
        }
      })
  expect(alive()).toHaveLength(2)
  await stop()
  // Outside Windows a process stays listed until the system collects it.
  await expect.poll(alive).toEqual([])
  await expect(output).rejects.toThrow('Stopped')
  // Windows refuses this while a program is working inside.
  renameSync(box.root, box.root + '-free')
  renameSync(box.root + '-free', box.root)
})
