import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import type { Env } from './process.js'

// Apart from store.ts so that the prompt finds the files without loading a validator.

export interface StorePaths {
  config: string
  state: string
}

/** Native folders of each system. Relative overrides are ignored, as XDG requires. */
export function storePaths(env: Env, platform: NodeJS.Platform = process.platform): StorePaths {
  const home = (platform === 'win32' ? env['USERPROFILE'] : env['HOME']) || homedir()
  const folder = (variable: string, ...fallback: string[]) => {
    const value = env[variable]
    return value && isAbsolute(value) ? value : join(home, ...fallback)
  }
  if (platform === 'win32')
    return {
      config: join(folder('APPDATA', 'AppData', 'Roaming'), 'GitFlip'),
      state: join(folder('LOCALAPPDATA', 'AppData', 'Local'), 'GitFlip', 'State'),
    }
  if (platform === 'darwin')
    return {
      config: join(home, 'Library', 'Preferences', 'gitflip'),
      state: join(home, 'Library', 'Application Support', 'gitflip'),
    }
  return {
    config: join(folder('XDG_CONFIG_HOME', '.config'), 'gitflip'),
    state: join(folder('XDG_STATE_HOME', '.local', 'state'), 'gitflip'),
  }
}

export const libraryFile = (paths: StorePaths) => join(paths.config, 'profiles.json')
export const terminalFile = (paths: StorePaths) => join(paths.config, 'terminal.json')
export const cloneFile = (paths: StorePaths, id: string) =>
  join(paths.state, 'clones', `${id}.json`)

/** Names the record of a clone without storing its path. Throws when the folder is gone. */
export function cloneIdOf(commonDir: string): string {
  const folder = realpathSync.native(commonDir)
  return createHash('sha256')
    .update(process.platform === 'win32' ? folder.toLowerCase() : folder)
    .digest('hex')
    .slice(0, 32)
}
