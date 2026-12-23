import type { Lang } from './lang.js'

/** The few words of the indicator, so that drawing a prompt does not load the catalogs. */
const en = {
  author: 'author',
  account: 'account',
  DIFFERS: 'Review identity',
  AUTHOR: 'Author not set',
  PENDING: 'Unfinished change',
  EMBEDDED: 'Credential in the URL',
  several: 'Several profiles',
  noProfile: 'No profile',
  undetermined: 'Identity unknown',
  noAccount: 'Unknown account',
  ssh: 'SSH account',
  noRemote: 'No remote',
}
const es: typeof en = {
  author: 'autor',
  account: 'cuenta',
  DIFFERS: 'Revisar identidad',
  AUTHOR: 'Autor sin configurar',
  PENDING: 'Cambio sin terminar',
  EMBEDDED: 'Credencial en la URL',
  several: 'Varios perfiles',
  noProfile: 'Sin perfil',
  undetermined: 'Identidad desconocida',
  noAccount: 'Cuenta desconocida',
  ssh: 'Cuenta SSH',
  noRemote: 'Sin remoto',
}
export type PromptWords = typeof en
export const promptWords: Record<Lang, PromptWords> = { en, es }
