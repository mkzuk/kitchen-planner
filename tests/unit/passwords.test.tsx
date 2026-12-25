import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { validateNewPassword } from '../../src/auth/passwordRules'

const pw = vi.hoisted(() => ({
  changePassword: vi.fn(),
  requestPasswordReset: vi.fn(),
  setNewPassword: vi.fn(),
}))
vi.mock('../../src/auth/passwords', () => pw)

const reset = vi.hoisted(() => ({ supported: true, link: 'session' as 'session' | 'token' }))
vi.mock('../../src/auth/backend', () => ({
  authBackend: {
    supportsReset: () => Promise.resolve(reset.supported),
    get resetLink() {
      return reset.link
    },
  },
}))

let authState: Record<string, unknown> = { status: 'signedIn', email: 'ja@x.pl', rola: 'stolarz', theme: 'stolarz', active: true }
const signOut = vi.fn().mockResolvedValue(undefined)
vi.mock('../../src/auth/AuthProvider', () => ({ useAuth: () => ({ state: authState, signOut, setTheme: vi.fn() }) }))

const { default: AccountPage } = await import('../../src/pages/AccountPage')
const { default: ForgotPasswordPage } = await import('../../src/pages/ForgotPasswordPage')
const { default: NewPasswordPage } = await import('../../src/pages/NewPasswordPage')

function LoginStub() {
  const notice = (useLocation().state as { notice?: string } | null)?.notice
  return <p>login-page{notice && `: ${notice}`}</p>
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/konto" element={<AccountPage />} />
        <Route path="/haslo/reset" element={<ForgotPasswordPage />} />
        <Route path="/haslo/nowe" element={<NewPasswordPage />} />
        <Route path="/admin/logowanie" element={<LoginStub />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('password rules', () => {
  test('length and match', () => {
    expect(validateNewPassword('1234567', '1234567')).toBe('Hasło musi mieć co najmniej 8 znaków')
    expect(validateNewPassword('12345678', '12345679')).toBe('Hasła nie są takie same')
    expect(validateNewPassword('12345678', '12345678')).toBeNull()
  })
})

describe('AccountPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authState = { status: 'signedIn', email: 'ja@x.pl', rola: 'stolarz', theme: 'stolarz', active: true }
  })

  async function fill(current: string, next: string, repeat: string) {
    await userEvent.type(screen.getByLabelText('Obecne hasło'), current)
    await userEvent.type(screen.getByLabelText('Nowe hasło'), next)
    await userEvent.type(screen.getByLabelText('Powtórz nowe hasło'), repeat)
    await userEvent.click(screen.getByRole('button', { name: 'Zmień hasło' }))
  }

  test('any signed-in user changes their password', async () => {
    pw.changePassword.mockResolvedValue(null)
    renderAt('/konto')
    expect(screen.getByRole('heading', { name: 'Ustawienia konta' })).toBeInTheDocument()
    expect(screen.getByText('ja@x.pl')).toBeInTheDocument()
    await fill('stare-haslo', 'nowe-haslo-1', 'nowe-haslo-1')
    expect(pw.changePassword).toHaveBeenCalledWith('ja@x.pl', 'stare-haslo', 'nowe-haslo-1')
    expect(await screen.findByText('Hasło zostało zmienione')).toBeInTheDocument()
  })

  test('rejects mismatch before calling the server, shows server errors', async () => {
    pw.changePassword.mockResolvedValue('Obecne hasło jest nieprawidłowe')
    renderAt('/konto')
    await fill('x', 'nowe-haslo-1', 'nowe-haslo-2')
    expect(screen.getByText('Hasła nie są takie same')).toBeInTheDocument()
    expect(pw.changePassword).not.toHaveBeenCalled()
    await userEvent.clear(screen.getByLabelText('Powtórz nowe hasło'))
    await userEvent.type(screen.getByLabelText('Powtórz nowe hasło'), 'nowe-haslo-1')
    await userEvent.click(screen.getByRole('button', { name: 'Zmień hasło' }))
    expect(await screen.findByText('Obecne hasło jest nieprawidłowe')).toBeInTheDocument()
  })

  test('signed-out visitor is sent to login', () => {
    authState = { status: 'signedOut' }
    renderAt('/konto')
    expect(screen.getByText('login-page')).toBeInTheDocument()
  })
})

describe('ForgotPasswordPage', () => {
  beforeEach(() => {
    reset.supported = true
  })

  test('always shows the same message and the admin fallback', async () => {
    authState = { status: 'signedOut' }
    pw.requestPasswordReset.mockResolvedValue(undefined)
    renderAt('/haslo/reset')
    await userEvent.type(await screen.findByLabelText('E-mail'), ' ja@x.pl ')
    await userEvent.click(screen.getByRole('button', { name: 'Wyślij link' }))
    expect(pw.requestPasswordReset).toHaveBeenCalledWith('ja@x.pl')
    expect(await screen.findByText('Jeśli konto istnieje, wysłaliśmy link do zmiany hasła. Sprawdź też folder Spam — mail przychodzi od „Furniture Planner”.')).toBeInTheDocument()
    expect(screen.getByText('Jeśli nie dostaniesz maila, poproś managera o ustawienie nowego hasła.')).toBeInTheDocument()
  })

  test('without e-mail reset sends the user to the manager instead of showing the form', async () => {
    reset.supported = false
    authState = { status: 'signedOut' }
    renderAt('/haslo/reset')
    expect(await screen.findByRole('status')).toHaveTextContent('Poproś kierownika o ustawienie nowego hasła.')
    expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument()
    expect(screen.queryByText(/poproś managera/)).not.toBeInTheDocument()
  })
})

describe('NewPasswordPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    reset.supported = true
    reset.link = 'session'
  })

  test('sets a new password from the recovery link, then signs out', async () => {
    authState = { status: 'signedIn', email: 'ja@x.pl', rola: 'stolarz', theme: 'stolarz', active: true }
    pw.setNewPassword.mockResolvedValue(null)
    renderAt('/haslo/nowe')
    await userEvent.type(await screen.findByLabelText('Nowe hasło'), 'nowe-haslo-1')
    await userEvent.type(screen.getByLabelText('Powtórz nowe hasło'), 'nowe-haslo-1')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz hasło' }))
    expect(pw.setNewPassword).toHaveBeenCalledWith('nowe-haslo-1')
    expect(await screen.findByText('Hasło zostało zmienione. Zaloguj się nowym hasłem.')).toBeInTheDocument()
    expect(signOut).toHaveBeenCalled()
  })

  test('without a recovery session explains the link expired', async () => {
    authState = { status: 'signedOut' }
    renderAt('/haslo/nowe')
    expect(await screen.findByText('Link wygasł lub jest nieprawidłowy.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Poproś o nowy link' })).toHaveAttribute('href', '/haslo/reset')
  })

  test('without e-mail reset redirects to login', async () => {
    reset.supported = false
    authState = { status: 'signedIn', email: 'ja@x.pl', rola: 'stolarz', theme: 'stolarz', active: true }
    renderAt('/haslo/nowe?token=abc')
    expect(await screen.findByText('login-page')).toBeInTheDocument()
  })

  test('sets a new password with the link token and opens the login page with a notice', async () => {
    reset.link = 'token'
    authState = { status: 'signedOut' }
    pw.setNewPassword.mockResolvedValue(null)
    renderAt('/haslo/nowe?token=tok-123')
    await userEvent.type(await screen.findByLabelText('Nowe hasło'), 'nowe-haslo-1')
    await userEvent.type(screen.getByLabelText('Powtórz nowe hasło'), 'nowe-haslo-1')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz hasło' }))
    expect(pw.setNewPassword).toHaveBeenCalledWith('nowe-haslo-1', 'tok-123')
    expect(await screen.findByText('login-page: Hasło zostało zmienione. Zaloguj się nowym hasłem.')).toBeInTheDocument()
    expect(signOut).not.toHaveBeenCalled()
  })

  test('a token link signs out a session open in this browser before going to login', async () => {
    reset.link = 'token'
    authState = { status: 'signedIn', email: 'ja@x.pl', rola: 'stolarz', theme: 'stolarz', active: true }
    pw.setNewPassword.mockResolvedValue(null)
    renderAt('/haslo/nowe?token=tok-123')
    await userEvent.type(await screen.findByLabelText('Nowe hasło'), 'nowe-haslo-1')
    await userEvent.type(screen.getByLabelText('Powtórz nowe hasło'), 'nowe-haslo-1')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz hasło' }))
    expect(await screen.findByText(/^login-page: Hasło zostało zmienione/)).toBeInTheDocument()
    expect(signOut).toHaveBeenCalled()
  })

  test('an expired token keeps the form and offers a new link', async () => {
    reset.link = 'token'
    authState = { status: 'signedOut' }
    pw.setNewPassword.mockResolvedValue('Link wygasł lub jest nieprawidłowy.')
    renderAt('/haslo/nowe?token=old')
    await userEvent.type(await screen.findByLabelText('Nowe hasło'), 'nowe-haslo-1')
    await userEvent.type(screen.getByLabelText('Powtórz nowe hasło'), 'nowe-haslo-1')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz hasło' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Link wygasł lub jest nieprawidłowy.')
    expect(screen.getByRole('link', { name: 'Poproś o nowy link' })).toHaveAttribute('href', '/haslo/reset')
  })

  test('a token link without a token shows the expired notice instead of the form', async () => {
    reset.link = 'token'
    authState = { status: 'signedOut' }
    renderAt('/haslo/nowe')
    expect(await screen.findByText('Link wygasł lub jest nieprawidłowy.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Nowe hasło')).not.toBeInTheDocument()
    expect(pw.setNewPassword).not.toHaveBeenCalled()
  })
})
