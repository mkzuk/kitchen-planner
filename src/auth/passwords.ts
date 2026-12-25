import { authBackend } from './backend'
import { INVALID_LINK } from './passwordRules'

const GENERIC = 'Nie udało się zmienić hasła. Spróbuj ponownie.'

export async function changePassword(email: string, current: string, next: string): Promise<string | null> {
  const failure = await authBackend.changePassword(email, current, next)
  if (failure === 'wrong_current') return 'Obecne hasło jest nieprawidłowe'
  return failure ? GENERIC : null
}

export async function requestPasswordReset(email: string): Promise<void> {
  await authBackend.requestReset(email, `${window.location.origin}/haslo/nowe`)
}

export async function setNewPassword(next: string, token?: string): Promise<string | null> {
  const failure = await authBackend.setNewPassword(next, token)
  if (failure === 'invalid_link') return INVALID_LINK
  return failure ? GENERIC : null
}
