import { describe, expect, test } from 'vitest'
import {
  clean,
  configSource,
  findingsOf,
  parseConfig,
  parseIdent,
  parseRemote,
  pushAccount,
  pushRemote,
  readCredentials,
  type ConfigEntry,
} from '../../src/core/identity.js'
import { sampleStatus } from '../fixtures.js'

const entry = (key: string, value: string, scope = 'local'): ConfigEntry => ({ scope, key, value })

describe('clean', () => {
  test('neutralises ANSI, C1 and bidi controls but keeps Unicode names', () => {
    expect(clean('José \x1b[31mÑ\u009b\u202e\n 山田')).toBe('José �[31mÑ��� 山田')
  })
})

describe('parseIdent', () => {
  test('reads from the end, so names may contain odd characters', () => {
    expect(parseIdent('A > B <x@example.com> 1700000000 +0100\n')).toEqual({
      name: 'A > B',
      email: 'x@example.com',
    })
  })
  test('empty email becomes null', () => {
    expect(parseIdent('Alex <> 1 +0000')).toEqual({ name: 'Alex', email: null })
  })
  test('rejects unexpected output', () => {
    expect(parseIdent('nonsense')).toBeNull()
  })
})

describe('parseConfig', () => {
  test('keeps empty values, multi-line values and valueless keys', () => {
    expect(
      parseConfig(
        'global\0credential.helper\n\0local\0user.name\na\nb\0local\0credential.usehttppath\0',
      ),
    ).toEqual([
      entry('credential.helper', '', 'global'),
      entry('user.name', 'a\nb'),
      entry('credential.usehttppath', 'true'),
    ])
  })
})

describe('parseRemote', () => {
  const base = { user: null, hasCredentials: false }
  test.each([
    ['https://github.com/demo/shop.git', 'https', 'github.com', 'demo/shop'],
    ['https://GitHub.com/demo/shop/', 'https', 'github.com', 'demo/shop'],
    ['git@github.com:demo/shop.git', 'ssh', 'github.com', 'demo/shop'],
    ['github-work:demo/shop.git', 'ssh', 'github-work', 'demo/shop'],
    ['ssh://git@ssh.github.com:443/demo/shop.git', 'ssh', 'ssh.github.com', 'demo/shop'],
    ['http://git.example/demo/shop', 'http', 'git.example', 'demo/shop'],
    ['../private/place', 'local', null, null],
    ['/srv/private.git', 'local', null, null],
    ['C:\\Users\\alex\\repo', 'local', null, null],
    ['C:/Users/alex/repo', 'local', null, null],
    ['file:///srv/private.git', 'local', null, null],
    ['ext::sh -c whatever', 'other', null, null],
    ['https://', 'other', null, null],
  ])('%s', (url, transport, host, path) => {
    expect(parseRemote(url)).toEqual({ ...base, transport, host, path })
  })
  test('uses a plain GitHub user as the preferred user', () => {
    expect(parseRemote('https://alex-home@github.com/demo/shop')).toMatchObject({
      user: 'alex-home',
      hasCredentials: false,
    })
  })
  test.each([
    'https://alex:SECRET@github.com/demo/shop',
    'https://ghp_SECRETSECRETSECRET@github.com/demo/shop',
    'https://github_pat_SECRET@github.com/demo/shop',
    'https://glpat-SECRET@gitlab.example/demo/shop',
    'https://0123456789012345678901234567890123456789@github.com/demo/shop',
    'https://SECRET:x-oauth-basic@github.com/demo/shop',
    'https://github.com/demo/shop?token=SECRET#SECRET',
  ])('never returns credentials: %s', (url) => {
    const remote = parseRemote(url)
    expect(JSON.stringify(remote)).not.toMatch(/SECRET|0123456789/)
    expect(remote.hasCredentials).toBe(true)
    expect(remote.path).toBe('demo/shop')
  })
})

describe('pushRemote follows Git precedence', () => {
  const all = [
    entry('branch.main.remote', 'c'),
    entry('remote.pushdefault', 'b'),
    entry('branch.main.pushremote', 'a'),
  ]
  const remotes = ['a', 'b', 'c', 'origin']
  test.each([
    [all, 'a'],
    [all.slice(0, 2), 'b'],
    [all.slice(0, 1), 'c'],
    [[], 'origin'],
  ])('case %#', (entries, name) => {
    expect(pushRemote(entries, 'main', remotes)).toEqual({ status: 'ok', name })
  })
  test('detached HEAD ignores branch settings', () => {
    expect(pushRemote(all, null, remotes)).toEqual({ status: 'ok', name: 'b' })
  })
  test('a single remote is used whatever its name', () => {
    expect(pushRemote([], 'main', ['fork'])).toEqual({ status: 'ok', name: 'fork' })
  })
  test('several remotes without origin or preference are ambiguous', () => {
    expect(pushRemote([], 'main', ['x', 'y'])).toEqual({ status: 'ambiguous', name: null })
  })
  test('no remotes', () => {
    expect(pushRemote([], 'main', [])).toEqual({ status: 'none', name: null })
  })
  test('a configured URL or missing remote is unsupported and not echoed', () => {
    expect(pushRemote([entry('remote.pushdefault', 'https://a:b@x/y')], 'main', ['o'])).toEqual({
      status: 'unsupported',
      name: null,
    })
  })
})

describe('configSource', () => {
  const entries = [entry('user.email', 'g@x', 'global'), entry('user.email', 'l@x')]
  test('last value wins', () => {
    expect(configSource('author', 'email', entries, entries, false)).toEqual({
      source: 'local',
      included: false,
    })
  })
  test('environment wins over configuration', () => {
    expect(configSource('author', 'email', entries, entries, true).source).toBe('environment')
  })
  test('author.email beats user.email regardless of order', () => {
    const list = [entry('author.email', 'a@x', 'global'), ...entries]
    expect(configSource('author', 'email', list, list, false).source).toBe('global')
    expect(configSource('committer', 'email', list, list, false).source).toBe('local')
  })
  test('marks values that only exist through an include', () => {
    expect(configSource('author', 'email', entries, entries.slice(0, 1), false)).toEqual({
      source: 'local',
      included: true,
    })
  })
  test('git -c counts as environment and nothing means automatic', () => {
    const cmd = [entry('user.email', 'c@x', 'command')]
    expect(configSource('author', 'email', cmd, cmd, false).source).toBe('environment')
    expect(configSource('author', 'email', [], [], false).source).toBe('automatic')
  })
})

describe('readCredentials', () => {
  const github = parseRemote('https://github.com/demo/shop')
  test.each([
    [['manager'], 'gcm'],
    [['/usr/local/share/gcm-core/git-credential-manager'], 'gcm'],
    [['C:/Program\\ Files/Git/mingw64/bin/git-credential-manager.exe'], 'gcm'],
    [['!/usr/bin/gh auth git-credential'], 'gh'],
    [["!'C:\\Program Files\\GitHub CLI\\gh.exe' auth git-credential"], 'gh'],
    [['store'], 'store'],
    [['cache --timeout=300'], 'cache'],
    [['!f() { echo password=SECRET; }; f'], 'other'],
    [['store', 'manager'], 'multiple'],
    [['store', '', 'manager'], 'gcm'],
    [['store', ''], 'none'],
    [[], 'none'],
  ])('%j → %s', (values, expected) => {
    expect(
      readCredentials(
        values.map((v) => entry('credential.helper', v)),
        github,
      ).helper,
    ).toBe(expected)
  })
  test('applies URL rules only to the matching host', () => {
    const list = [
      entry('credential.helper', 'manager'),
      entry('credential.https://gitlab.com.helper', 'store'),
      entry('credential.https://github.com.helper', ''),
      entry('credential.https://github.com.helper', '!gh auth git-credential'),
    ]
    expect(readCredentials(list, github)).toEqual({
      helper: 'gh',
      user: null,
      source: 'local',
      perUrl: true,
    })
  })
  test('does not guess about wildcard rules', () => {
    expect(
      readCredentials([entry('credential.https://*.com.helper', 'store')], github).helper,
    ).toBe('unknown')
  })
})

describe('accounts declared by custom helpers are read, never run', () => {
  const github = parseRemote('https://github.com/demo/shop')
  const read = (value: string) => readCredentials([entry('credential.helper', value)], github)
  test('a local function that asks gh for a fixed account', () => {
    // Same shape as a real project where this showed up as an anonymous custom helper.
    const value =
      '!f() { test "$1" = get && echo username=alex-home && echo "password=$(gh auth token --user alex-home)"; }; f'
    expect(read(value)).toMatchObject({ helper: 'gh_account', user: 'alex-home' })
  })
  test.each([
    ['!f() { echo username=alex-home; echo password=SECRET; }; f', 'other', 'alex-home'],
    ['!f() { echo "username=$USER"; }; f', 'other', null],
    ['!f() { echo username=a; echo username=b; }; f', 'other', null],
    ['!f() { echo username=ghp_SECRETSECRET; }; f', 'other', null],
    ['!f() { echo username=x-access-token; echo password=$TOKEN; }; f', 'other', null],
    [
      '!f() { echo username=x-access-token; echo "password=$(gh auth token -u alex-home)"; }; f',
      'gh_account',
      'alex-home',
    ],
    ["!printf 'username=alex-home\\npassword=SECRET\\n'", 'other', 'alex-home'],
    ['!f() { echo "password=$(gh auth token)"; }; f', 'other', null],
  ])('%s', (value, helper, user) => {
    const result = read(value)
    expect(result).toMatchObject({ helper, user })
    expect(JSON.stringify(result)).not.toContain('SECRET')
  })
  test('nothing is attributed when several helpers could answer', () => {
    const list = ['store', '!f() { echo username=alex-home; }; f']
    expect(
      readCredentials(
        list.map((v) => entry('credential.helper', v)),
        github,
      ),
    ).toMatchObject({ helper: 'multiple', user: null })
  })
})

describe('pushAccount', () => {
  test('helper, then preference, then gh', () => {
    const s = sampleStatus()
    expect(pushAccount(s)).toEqual({ login: 'alex-home', basis: 'preference' })
    s.push.helperUser = 'alex-side'
    expect(pushAccount(s)).toEqual({ login: 'alex-side', basis: 'helper' })
    s.push = { ...s.push, helperUser: null, preferredUser: null, credentialHelper: 'gh' }
    expect(pushAccount(s)).toEqual({ login: 'alex-work', basis: 'gh' })
  })
  test('is unknown for GCM without a preference, and for SSH', () => {
    const s = sampleStatus()
    s.push.preferredUser = null
    expect(pushAccount(s)).toBeNull()
    s.push = { ...s.push, transport: 'ssh', credentialHelper: null }
    expect(pushAccount(s)).toBeNull()
  })
})

describe('findingsOf', () => {
  test('reports differing accounts regardless of case', () => {
    const s = sampleStatus()
    expect(findingsOf(s)).toContain('PREFERENCES_DIFFER')
    expect(findingsOf(s)).not.toContain('PUSH_UNIDENTIFIED')
    s.gh.user = 'ALEX-HOME'
    expect(findingsOf(s)).not.toContain('PREFERENCES_DIFFER')
  })
  test('says so when the push account cannot be identified', () => {
    const s = sampleStatus()
    s.push = { ...s.push, preferredUser: null, account: null }
    expect(findingsOf(s)).toEqual(['PUSH_UNIDENTIFIED'])
  })
  test('orders by importance', () => {
    const s = sampleStatus()
    s.author = { ...s.author, status: 'incomplete', email: null }
    s.gh = { ...s.gh, status: 'env_token', user: null }
    expect(findingsOf(s)).toEqual(['AUTHOR_INCOMPLETE', 'GH_ENV_TOKEN'])
  })
})
