import { describe, expect, test } from 'vitest'
import { generatePassword } from '../../src/admin/users/password'
import { usersErrorMessage } from '../../src/admin/users/errors'

describe('generatePassword', () => {
  test('is 14 characters from an unambiguous alphabet and differs each time', () => {
    const a = generatePassword()
    const b = generatePassword()
    expect(a).toHaveLength(14)
    expect(a).toMatch(/^[A-HJ-NP-Za-km-z2-9]+$/)
    expect(a).not.toBe(b)
  })
})

describe('usersErrorMessage', () => {
  test.each([
    ['email_exists', 'Konto z tym adresem już istnieje'],
    ['weak_password', 'Hasło musi mieć co najmniej 8 znaków'],
    ['self', 'Nie możesz wykonać tej operacji na własnym koncie.'],
    ['last_admin', 'Musi zostać co najmniej jeden aktywny manager.'],
    ['last_superuser', 'Musi zostać co najmniej jeden superużytkownik.'],
    ['has_data', 'Konto ma przypisane dane — możesz je tylko deaktywować.'],
    ['not_in_trash', 'Tej pozycji nie ma już w koszu.'],
    ['forbidden', 'Brak uprawnień do zarządzania tymi kontami.'],
    ['whatever', 'Nie udało się wykonać operacji. Spróbuj ponownie.'],
  ])('%s', (code, message) => {
    expect(usersErrorMessage(code)).toBe(message)
  })
})
