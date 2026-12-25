import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { SceneBoundary } from '../../src/admin/cabinets/preview/webgl'

function Boom({ message }: { message: string }): never {
  throw new Error(message)
}

afterEach(() => vi.restoreAllMocks())

test('a 3D chunk missing after an update asks to save and reload instead of blaming the browser', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const reload = vi.fn()
  vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload })
  render(
    <SceneBoundary fallback={<p>niedostępny</p>}>
      <Boom message="Failed to fetch dynamically imported module: https://x/assets/RoomScene-abc.js" />
    </SceneBoundary>,
  )
  expect(screen.getByRole('alert')).toHaveTextContent('Aplikacja została zaktualizowana — zapisz zmiany i odśwież stronę, aby wczytać widok 3D.')
  expect(screen.queryByText('niedostępny')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Odśwież stronę' }))
  expect(reload).toHaveBeenCalled()
})

test('other 3D failures keep the given fallback', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  render(
    <SceneBoundary fallback={<p>niedostępny</p>}>
      <Boom message="WebGL context lost" />
    </SceneBoundary>,
  )
  expect(screen.getByText('niedostępny')).toBeInTheDocument()
})
