import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import StartupErrorPage from '../../src/pages/StartupErrorPage'

test('explains the failed start in Polish and retries on click', async () => {
  const onRetry = vi.fn()
  render(<StartupErrorPage onRetry={onRetry} />)
  expect(screen.getByRole('alert')).toHaveTextContent('Nie udało się uruchomić aplikacji')
  await userEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }))
  expect(onRetry).toHaveBeenCalledOnce()
})
