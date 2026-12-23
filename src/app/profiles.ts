import { randomUUID } from 'node:crypto'
import { StoreError, type Library, type Store, type StoreErrorCode } from '../adapters/store.js'
import { checkField, type Draft, type Profile } from '../core/profile.js'

export type ProfileError = StoreErrorCode | 'INVALID' | 'CONFLICT'
export type Outcome<T = object, E = ProfileError> = ({ ok: true } & T) | { ok: false; error: E }

class Rejected extends Error {
  constructor(readonly code: 'INVALID' | 'CONFLICT') {
    super(code)
  }
}

async function attempt<T extends object>(task: () => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, ...(await task()) }
  } catch (error) {
    if (error instanceof StoreError || error instanceof Rejected)
      return { ok: false, error: error.code }
    throw error
  }
}

export function createProfiles(store: Store) {
  return {
    load: (): Promise<Outcome<Library>> => attempt(() => store.readLibrary()),

    /** `base` is the profile as it was when editing began. Repositories are never touched. */
    save: (draft: Draft, base?: Profile): Promise<Outcome<{ profile: Profile }>> =>
      attempt(async () => {
        const now = new Date().toISOString()
        const id = base?.id ?? randomUUID()
        const saved: { profile?: Profile } = {}
        await store.updateLibrary((library) => {
          const { profiles } = library
          const stored = profiles.find((p) => p.id === id)
          if (base && stored?.updatedAt !== base.updatedAt) throw new Rejected('CONFLICT')
          const valid = (field: 'name' | 'authorName' | 'email' | 'github') => {
            const result = checkField(field, draft[field], profiles, id)
            if (!result.ok) throw new Rejected('INVALID')
            return result.value
          }
          const username = valid('github')
          const profile: Profile = {
            id,
            name: valid('name'),
            authorName: valid('authorName'),
            email: valid('email'),
            github: username ? { username, host: 'github.com' } : null,
            color: draft.color,
            createdAt: base?.createdAt ?? now,
            updatedAt: now,
          }
          saved.profile = profile
          return {
            ...library,
            profiles: base
              ? profiles.map((p) => (p.id === id ? profile : p))
              : [...profiles, profile],
          }
        })
        if (!saved.profile) throw new Rejected('INVALID')
        return { profile: saved.profile }
      }),

    /** Only the profile goes: sessions, credentials, repositories and commits stay. */
    remove: (id: string): Promise<Outcome> =>
      attempt(async () => {
        await store.updateLibrary((library) => ({
          ...library,
          profiles: library.profiles.filter((p) => p.id !== id),
        }))
        return {}
      }),

    setLanguage: (language: Library['language']): Promise<Outcome> =>
      attempt(async () => {
        await store.updateLibrary((library) => ({ ...library, language }))
        return {}
      }),

    setAside: (): Promise<Outcome> =>
      attempt(async () => {
        await store.setLibraryAside()
        return {}
      }),
  }
}
export type Profiles = ReturnType<typeof createProfiles>
