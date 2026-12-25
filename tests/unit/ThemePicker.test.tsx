import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

const setTheme = vi.fn().mockResolvedValue(undefined)
vi.mock('../../src/auth/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signedIn', email: 'a@x.pl', rola: 'admin', theme: 'stolarz' }, setTheme }),
}))

const { default: ThemePicker } = await import('../../src/theme/ThemePicker')

test('ThemePicker shows current theme and changes it', async () => {
  render(<ThemePicker />)
  const select = screen.getByLabelText('Motyw') as HTMLSelectElement
  expect(select.value).toBe('stolarz')
  expect(screen.getByRole('option', { name: 'Classical' })).toBeInTheDocument()
  await userEvent.selectOptions(select, 'Dark')
  expect(setTheme).toHaveBeenCalledWith('dark')
})
