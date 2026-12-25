import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { auth, setAuth, useMockAuth } from './authMock'

vi.mock('../../src/auth/AuthProvider', () => ({ useAuth: () => useMockAuth() }))

const { default: App } = await import('../../src/App')
const { default: AdminLoginPage } = await import('../../src/pages/AdminLoginPage')

async function fillAndSubmit(email: string, password = 'haslo') {
  render(<App router="memory" initialPath="/admin/logowanie" />)
  await userEvent.type(screen.getByLabelText('E-mail'), email)
  await userEvent.type(screen.getByLabelText('Hasło'), password)
  await userEvent.click(screen.getByRole('button', { name: 'Zaloguj' }))
}

describe('AdminLoginPage', () => {
  beforeEach(() => {
    setAuth({ status: 'signedOut' })
    auth.signIn.mockReset()
  })

  test('shows error message from signIn', async () => {
    auth.signIn.mockResolvedValue('Nieprawidłowy e-mail lub hasło')
    await fillAndSubmit('admin@x.pl')
    expect(await screen.findByText('Nieprawidłowy e-mail lub hasło')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Zaloguj' })).toBeEnabled()
  })

  test('trims email before signIn', async () => {
    auth.signIn.mockResolvedValue(null)
    await fillAndSubmit('  admin@x.pl ')
    expect(auth.signIn).toHaveBeenCalledWith('admin@x.pl', 'haslo')
  })

  test('prevents double submit', async () => {
    auth.signIn.mockReturnValue(new Promise(() => {}))
    await fillAndSubmit('admin@x.pl')
    const button = screen.getByRole('button', { name: 'Logowanie…' })
    expect(button).toBeDisabled()
    await userEvent.click(button)
    expect(auth.signIn).toHaveBeenCalledTimes(1)
  })
  test('shows loading instead of form while auth is loading', () => {
    setAuth({ status: 'loading' })
    render(<App router="memory" initialPath="/admin/logowanie" />)
    expect(screen.getByText('Ładowanie…')).toBeInTheDocument()
    expect(screen.queryByLabelText('E-mail')).toBeNull()
  })

  test('keeps button disabled after successful signIn', async () => {
    auth.signIn.mockResolvedValue(null)
    await fillAndSubmit('admin@x.pl')
    expect(screen.getByRole('button', { name: 'Logowanie…' })).toBeDisabled()
  })

  test('shows the notice passed by the previous page', () => {
    render(
      <MemoryRouter initialEntries={[{ pathname: '/admin/logowanie', state: { notice: 'Hasło zostało zmienione. Zaloguj się nowym hasłem.' } }]}>
        <AdminLoginPage />
      </MemoryRouter>,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Hasło zostało zmienione. Zaloguj się nowym hasłem.')
  })
})
