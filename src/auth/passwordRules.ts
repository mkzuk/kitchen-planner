export const MIN_PASSWORD_LENGTH = 8

export function validateNewPassword(next: string, repeat: string): string | null {
  if (next.length < MIN_PASSWORD_LENGTH) return 'Hasło musi mieć co najmniej 8 znaków'
  if (next !== repeat) return 'Hasła nie są takie same'
  return null
}

export const INVALID_LINK = 'Link wygasł lub jest nieprawidłowy.'
export const PASSWORD_CHANGED = 'Hasło zostało zmienione. Zaloguj się nowym hasłem.'
