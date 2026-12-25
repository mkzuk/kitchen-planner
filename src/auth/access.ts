import type { SignInFailure } from './backend'
import type { AuthState } from './types'

export type Access = 'loading' | 'login' | 'forbidden' | 'allowed'

export function accessFor(state: AuthState): Access {
  switch (state.status) {
    case 'loading':
      return 'loading'
    case 'signedOut':
      return 'login'
    case 'signedIn':
      return (state.rola === 'admin' || state.rola === 'stolarz') && state.active ? 'allowed' : 'forbidden'
  }
}

const LOGIN_MESSAGES: Record<SignInFailure, string> = {
  banned: 'Konto jest deaktywowane. Skontaktuj się z managerem.',
  network: 'Nie udało się połączyć z serwerem. Spróbuj ponownie.',
  invalid_credentials: 'Nieprawidłowy e-mail lub hasło',
  failed: 'Logowanie nie powiodło się. Spróbuj ponownie.',
}

export function loginErrorMessage(failure: SignInFailure | null): string | null {
  return failure ? LOGIN_MESSAGES[failure] : null
}
