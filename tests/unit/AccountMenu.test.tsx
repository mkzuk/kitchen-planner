import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { expect, test, vi } from 'vitest'

const signOut = vi.fn().mockResolvedValue(undefined)
vi.mock('../../src/auth/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signedIn', email: 'ja@x.pl', rola: 'admin', theme: 'stolarz', active: true }, signOut, setTheme: vi.fn() }),
}))

const { default: AccountMenu } = await import('../../src/auth/AccountMenu')

test('account menu opens from the e-mail and holds settings, theme and sign-out', async () => {
  render(<MemoryRouter><AccountMenu /></MemoryRouter>)
  const button = screen.getByRole('button', { name: /ja@x\.pl/ })
  expect(button).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('link', { name: 'Ustawienia konta' })).toBeNull()
  await userEvent.click(button)
  expect(button).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('link', { name: 'Ustawienia konta' })).toHaveAttribute('href', '/konto')
  expect(screen.getByLabelText('Motyw')).toBeInTheDocument()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('link', { name: 'Ustawienia konta' })).toBeNull()
  await userEvent.click(button)
  await userEvent.click(screen.getByRole('button', { name: 'Wyloguj' }))
  expect(signOut).toHaveBeenCalled()
})
