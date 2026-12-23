// Measures the terminal indicator: `npm run bench`. Not part of the tests, because times depend
// on the computer. Everything happens in a temporary folder, with invented identities.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, release, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath, URL } from 'node:url'
import { hookScript, quote, syntaxOf } from '../dist/adapters/shell/hooks.js'
import { storePaths } from '../dist/adapters/paths.js'

const CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
const COLD = Number(process.env.BENCH_COLD ?? 30)
const HOT = Number(process.env.BENCH_HOT ?? 200)
const root = mkdtempSync(join(tmpdir(), 'gitflip-bench-'))
const slash = (path) => path.replaceAll('\\', '/')

const line = (name, times) => {
  const t = [...times].sort((a, b) => a - b)
  const at = (p) => t[Math.min(t.length - 1, Math.ceil(p * t.length) - 1)].toFixed(1).padStart(7)
  console.log(`${name.padEnd(38)}${at(0.5)}${at(0.95)}${at(0.99)}${at(1)}`)
}
const title = (text) =>
  console.log(
    `\n${text.padEnd(38)}${['p50', 'p95', 'p99', 'max'].map((s) => s.padStart(7)).join('')}`,
  )

try {
  const home = join(root, 'home')
  mkdirSync(home)
  const keep = /^(path|pathext|systemroot|windir|comspec|temp|tmp|tmpdir)$/i
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => keep.test(k))),
    HOME: home,
    USERPROFILE: home,
    APPDATA: home,
    LOCALAPPDATA: home,
    XDG_CONFIG_HOME: home,
    XDG_STATE_HOME: home,
    GH_CONFIG_DIR: join(home, 'gh'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(home, 'gitconfig'),
    LANG: 'en_US.UTF-8',
  }
  writeFileSync(env.GIT_CONFIG_GLOBAL, '')
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, stdio: 'ignore' })
  const repo = (name, email) => {
    const dir = join(root, name)
    mkdirSync(dir)
    git(dir, 'init', '-q')
    git(dir, 'config', 'user.name', 'Alex Rivera')
    git(dir, 'config', 'user.email', email)
    git(dir, 'config', 'credential.username', 'alex-home')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/demo/shop.git')
    return dir
  }

  const { config } = storePaths(env)
  mkdirSync(config, { recursive: true })
  const date = '2026-01-01T00:00:00.000Z'
  const profile = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Personal',
    authorName: 'Alex Rivera',
    email: 'alex@home.example',
    github: { username: 'alex-home', host: 'github.com' },
    color: 'violet',
    createdAt: date,
    updatedAt: date,
  }
  const save = (name, value) => writeFileSync(join(config, name), JSON.stringify(value))
  save('profiles.json', { version: 1, language: 'en', profiles: [profile] })
  save('terminal.json', { version: 1, enabled: true })

  const small = repo('small', 'alex@home.example')
  const unmatched = repo('unmatched', 'other@example.com')
  const large = repo('large', 'alex@home.example')
  for (let d = 0; d < 100; d++) {
    const dir = join(large, `d${d}`)
    mkdirSync(dir)
    for (let f = 0; f < 100; f++) writeFileSync(join(dir, `f${f}`), '')
  }
  git(large, 'add', '-A')
  const nested = join(large, ...'abcdefghij')
  mkdirSync(nested, { recursive: true })
  const custom = repo('custom', 'alex@home.example')
  writeFileSync(join(home, 'extra'), '[credential]\n\tusername = alex-home\n')
  git(custom, 'config', 'include.path', join(home, 'extra'))
  git(custom, 'config', 'url.https://github.com/.insteadOf', 'gh:')

  const places = { 'outside a project': home, small, 'large (10 000 files)': large }
  Object.assign(places, { 'nested (10 levels)': nested, 'no matching profile': unmatched })
  places['includes and insteadOf'] = custom

  console.log(
    `${process.platform} ${release()} · ${cpus()[0]?.model.trim()} · Node ${process.version}`,
  )

  title(`New process, ms (n=${COLD})`)
  const spawned = (cwd, args) =>
    Array.from({ length: COLD }, () => {
      const start = performance.now()
      spawnSync(process.execPath, args, { cwd, env, stdio: 'ignore' })
      return performance.now() - start
    })
  line('Node alone', spawned(home, ['-e', '0']))
  for (const [name, dir] of Object.entries(places))
    line(name, spawned(dir, [CLI, 'prompt', '--hook']))

  // Each shell measures itself with its own clock, so its start is not included.
  const scripts = {
    ps1: (hook, dirs) => [
      `$w=[Diagnostics.Stopwatch]::StartNew(); . ${quote.ps1(hook)}; "load=$($w.Elapsed.TotalMilliseconds)"`,
      ...dirs.flatMap((dir, i) => [
        `Set-Location -LiteralPath ${quote.ps1(dir)}`,
        `$w.Restart(); $null = prompt; "first${i}=$($w.Elapsed.TotalMilliseconds)"; $null = prompt`,
        `foreach ($n in 1..${HOT}) { $w.Restart(); $null = prompt; "hot${i}=$($w.Elapsed.TotalMilliseconds)" }`,
      ]),
    ],
    bash: (hook, dirs) => [
      'c() { local t=${EPOCHREALTIME/[.,]/}; r=$((t - s)); echo "$1=$((r / 1000)).$(printf %03d $((r % 1000)))"; }',
      `s=\${EPOCHREALTIME/[.,]/}; . ${quote.bash(slash(hook))}; c load`,
      'p() { __gitflip_hook; __gitflip_place_it; }',
      ...dirs.flatMap((dir, i) => [
        `cd ${quote.bash(slash(dir))}`,
        `s=\${EPOCHREALTIME/[.,]/}; p; c first${i}; p`,
        `for ((n = 0; n < ${HOT}; n++)); do s=\${EPOCHREALTIME/[.,]/}; p; c hot${i}; done`,
      ]),
    ],
  }
  const path = env.PATH ?? env.Path ?? ''
  for (const shell of ['powershell', 'pwsh', 'bash']) {
    const syntax = syntaxOf(shell)
    const program = process.env[`GITFLIP_TEST_${shell.toUpperCase()}`] ?? shell
    const hook = join(root, `hook.${syntax}`)
    const mark = syntax === 'ps1' ? '\ufeff' : ''
    const marks = join(root, 'marks')
    writeFileSync(hook, mark + hookScript(shell, { node: process.execPath, cli: CLI, marks }))
    const file = join(root, `run.${syntax}`)
    writeFileSync(file, mark + scripts[syntax](hook, Object.values(places)).join('\n') + '\nexit\n')
    const args =
      syntax === 'ps1'
        ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file]
        : ['--noprofile', '--rcfile', file, '-i']
    const { stdout, error } = spawnSync(program, args, {
      cwd: home,
      env: { ...env, PATH: path + delimiter },
      encoding: 'utf8',
      input: '',
    })
    const values = (key) =>
      [...(stdout ?? '').matchAll(new RegExp(`^${key}=([\\d.,]+)`, 'gm'))].map((m) =>
        Number(m[1].replace(',', '.')),
      )
    if (error || !values('load').length) {
      console.log(`\n${shell}: not measured here`)
      continue
    }
    title(`${shell}, ms added to each prompt (n=${HOT})`)
    line('loading the script (once)', values('load'))
    Object.keys(places).forEach((name, i) => {
      line(`${name}, first`, values(`first${i}`))
      line(`${name}, hot`, values(`hot${i}`))
    })
  }
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
}
