import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { createRunner } from '../../src/adapters/process.js'
import { askCredential } from '../../src/adapters/git.js'
import { createStore } from '../../src/adapters/store.js'
import { createChanges } from '../../src/app/change.js'
import { sampleProfile } from '../fixtures.js'
import { sandbox } from './sandbox.js'

/**
 * Real Git, Git Credential Manager and gh, with invented accounts in a temporary store. Nothing
 * goes to the network: `git credential fill` only says which credential Git would send.
 */
const works = (tool: string, ...args: string[]) => spawnSync(tool, args).status === 0
const hasGcm = works('git', 'credential-manager', '--version')
const hasGh = works('gh', 'auth', 'token', '--help')
const [A, B] = ['gitflip-fake-a', 'gitflip-fake-b']

function setup(helper: string) {
  const box = sandbox()
  Object.assign(box.env, {
    GCM_CREDENTIAL_STORE: 'plaintext',
    GCM_PLAINTEXT_STORE_PATH: join(box.root, 'store'),
    GCM_INTERACTIVE: 'false',
    GIT_ASKPASS: '',
    // Any attempt to connect fails at once.
    HTTPS_PROXY: 'http://127.0.0.1:9',
  })
  const folder = join(box.home, 'gh')
  mkdirSync(folder)
  const users = [A, B].map((u) => `        ${u}:\n            oauth_token: gh-${u}\n`).join('')
  writeFileSync(
    join(folder, 'hosts.yml'),
    `github.com:\n    users:\n${users}    user: ${A}\n    oauth_token: gh-${A}\n`,
  )
  writeFileSync(join(folder, 'config.yml'), 'version: "1"\n')
  writeFileSync(box.globalConfig, `[credential]\n\thelper = ${helper}\n`)
  const clone = (name: string) => {
    const dir = box.repo(name)
    box.git(dir, 'remote', 'add', 'origin', `https://github.com/demo/${name}.git`)
    const run = createRunner({ cwd: dir, env: box.env })
    const store = createStore({ config: join(box.root, 'c'), state: join(box.root, 's') })
    const changes = createChanges(run, box.env, store)
    const answers = async () => {
      const input = 'protocol=https\nhost=github.com\n\n'
      const { stdout } = await run('git', ['credential', 'fill'], { input, timeoutMs: 15_000 })
      return /^password=(.*)$/m.exec(stdout)?.[1] ?? null
    }
    const use = async (username: string) => {
      const profile = sampleProfile({ github: { username, host: 'github.com' } })
      const prepared = await changes.prepare(profile, 'account')
      if (prepared.status !== 'ready') throw new Error(JSON.stringify(prepared))
      expect(await changes.commit(prepared.plan)).toEqual({ status: 'done' })
      return prepared.plan.account?.method
    }
    return { dir, run, changes, answers, use }
  }
  return { box, clone }
}

describe.skipIf(!hasGcm)('Git Credential Manager', () => {
  test('two clones, two accounts', async () => {
    const { clone } = setup('manager')
    const [one, two] = [clone('one'), clone('two')]
    for (const user of [A, B]) {
      const input = `protocol=https\nhost=github.com\nusername=${user}\npassword=gcm-${user}\n\n`
      await one.run('git', ['credential', 'approve'], { input, timeoutMs: 15_000 })
    }
    expect(await one.use(A)).toBe('gcm')
    expect(await two.use(B)).toBe('gcm')
    expect(await one.answers()).toBe(`gcm-${A}`)
    expect(await two.answers()).toBe(`gcm-${B}`)
  }, 30_000)
})

describe.skipIf(!hasGh)('GitHub CLI', () => {
  test('two clones, two accounts, and the active one does not change', async () => {
    const { clone } = setup('!gh auth git-credential')
    const [one, two] = [clone('one'), clone('two')]
    expect(await one.use(A)).toBe('gh_account')
    expect(await two.use(B)).toBe('gh_account')
    expect(await one.answers()).toBe(`gh-${A}`)
    expect(await two.answers()).toBe(`gh-${B}`)
    // What an explicit check sends to GitHub to learn its owner.
    expect(await askCredential(one.run, await one.changes.accountScope())).toBe(`gh-${A}`)
    const active = await one.run('gh', ['config', 'get', 'user', '--host', 'github.com'])
    expect(active.stdout.trim()).toBe(A)
  }, 30_000)
})
