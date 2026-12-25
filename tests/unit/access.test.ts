import { describe, expect, test } from 'vitest'
import { accessFor, loginErrorMessage } from '../../src/auth/access'
import type { AuthState } from '../../src/auth/types'

describe('accessFor', () => {
  test.each<[AuthState, ReturnType<typeof accessFor>]>([
    [{ status: 'loading' }, 'loading'],
    [{ status: 'signedOut' }, 'login'],
    [{ status: 'signedIn', email: 'a@x.pl', rola: 'admin', theme: 'stolarz', active: true }, 'allowed'],
    [{ status: 'signedIn', email: 'a@x.pl', rola: 'admin', theme: 'stolarz', active: false }, 'forbidden'],
    [{ status: 'signedIn', email: 'a@x.pl', rola: 'stolarz', theme: 'stolarz', active: true }, 'allowed'],
    [{ status: 'signedIn', email: 'a@x.pl', rola: 'stolarz', theme: 'stolarz', active: false }, 'forbidden'],
    [{ status: 'signedIn', email: 'a@x.pl', rola: 'klient', theme: 'stolarz', active: true }, 'forbidden'],
    [{ status: 'signedIn', email: 'a@x.pl', rola: null, theme: 'stolarz', active: true }, 'forbidden'],
  ])('%j → %s', (state, expected) => {
    expect(accessFor(state)).toBe(expected)
  })
})

describe('loginErrorMessage', () => {
  test.each([
    ['banned', 'Konto jest deaktywowane. Skontaktuj się z managerem.'],
    ['invalid_credentials', 'Nieprawidłowy e-mail lub hasło'],
    ['network', 'Nie udało się połączyć z serwerem. Spróbuj ponownie.'],
    ['failed', 'Logowanie nie powiodło się. Spróbuj ponownie.'],
  ] as const)('%s', (failure, message) => {
    expect(loginErrorMessage(failure)).toBe(message)
  })

  test('no error', () => {
    expect(loginErrorMessage(null)).toBeNull()
  })
})
