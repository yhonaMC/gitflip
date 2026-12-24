// Packs the project, installs the tarball in an empty folder and runs the installed program.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'gitflip smoke ñ-'))
// `npm run` provides the path of npm-cli.js, which avoids needing a shell for npm.cmd.
const npmCli = process.env.npm_execpath
assert.ok(npmCli, 'run this with: npm run test:package')
// `npm publish --dry-run` hands its flag down, and then nothing would be packed or installed here.
const npmEnv = { ...process.env, npm_config_dry_run: 'false' }
const npm = (cwd, ...args) =>
  execFileSync(process.execPath, [npmCli, ...args], { cwd, env: npmEnv, encoding: 'utf8' })

try {
  const [pack] = JSON.parse(npm(process.cwd(), 'pack', '--json', '--pack-destination', root))
  const files = pack.files.map((f) => f.path)
  const unexpected = files.filter(
    (f) => !/^(dist\/.+\.(js|json)|package\.json|README(\.es)?\.md|LICENSE)$/.test(f),
  )
  assert.deepEqual(unexpected, [], 'unexpected files in the package')

  const app = join(root, 'app')
  const repo = join(root, 'demo shop')
  const home = join(root, 'home')
  for (const dir of [app, repo, home]) mkdirSync(dir)
  writeFileSync(join(app, 'package.json'), '{"private":true}')
  npm(app, 'install', '--no-audit', '--no-fund', '--ignore-scripts', join(root, pack.filename))

  const keep = /^(path|pathext|systemroot|windir|comspec|temp|tmp|tmpdir)$/i
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => keep.test(k))),
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: home,
    GH_CONFIG_DIR: join(home, 'gh'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(home, 'gitconfig'),
    GIT_CEILING_DIRECTORIES: root,
  }
  const git = (...args) => execFileSync('git', args, { cwd: repo, env })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Alex Rivera')
  git('config', 'user.email', 'alex@example.com')

  const installed = join(app, 'node_modules', pack.name)
  const { bin, scripts } = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'))
  for (const name of ['preinstall', 'install', 'postinstall', 'prepare']) {
    assert.ok(!(name in scripts), `the package must not have a ${name} script`)
  }
  // With CRLF, Linux would look for a program called "node\r".
  assert.ok(
    readFileSync(join(installed, bin.gitflip), 'utf8').startsWith('#!/usr/bin/env node\n'),
    'wrong shebang',
  )
  const gitflip = (cwd, ...args) => {
    const result = spawnSync(process.execPath, [join(installed, bin.gitflip), ...args], {
      cwd,
      env,
      encoding: 'utf8',
    })
    assert.equal(result.stderr, '')
    assert.equal(result.status, 0)
    return result.stdout
  }
  // Through the command npm creates, as a person runs it.
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  assert.equal(npm(app, 'exec', '--offline', '--', 'gitflip', '--version').trim(), version)
  assert.match(gitflip(home, '--help', '--lang', 'es'), /Códigos de salida/)
  assert.match(gitflip(home, '--help', '--lang', 'en'), /Exit codes/)
  assert.equal(JSON.parse(gitflip(repo, 'status', '--json')).author.email, 'alex@example.com')
  assert.match(gitflip(repo, 'status', '--lang', 'es'), /Próximo commit/)
  assert.equal(JSON.parse(gitflip(repo, 'doctor', '--json')).version, 1)
  assert.match(gitflip(repo, 'prompt', '--plain', '--lang', 'en'), /^\[\? No profile\]$/)
  assert.equal(gitflip(home, 'prompt'), '')
  assert.match(gitflip(home, 'shell', 'init', '--shell', 'bash'), /__gitflip_hook/)
  assert.equal(JSON.parse(gitflip(home, 'shell', 'status', '--json')).preferences.enabled, false)
  console.log(`Package OK: ${files.length} files, ${pack.size} bytes`)
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
}
