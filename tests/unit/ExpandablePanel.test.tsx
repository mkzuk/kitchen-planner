import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import ExpandablePanel from '../../src/admin/ExpandablePanel'

test('the panel grows into a dialog over the page and comes back with Zamknij, Escape or a click outside', async () => {
  render(<ExpandablePanel label="Widok 3D pomieszczenia" className="h-80"><p>scena</p></ExpandablePanel>)
  expect(screen.queryByRole('dialog')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Powiększ' }))
  const dialog = screen.getByRole('dialog', { name: 'Widok 3D pomieszczenia' })
  expect(dialog).toHaveTextContent('scena')
  expect(document.body.style.overflow).toBe('hidden')
  await userEvent.click(screen.getByRole('button', { name: 'Zamknij' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.body.style.overflow).toBe('')
  await userEvent.click(screen.getByRole('button', { name: 'Powiększ' }))
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Powiększ' }))
  await userEvent.click(screen.getByTestId('expandable-backdrop'))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('the scene stays mounted while the panel grows, so the camera is kept', async () => {
  render(<ExpandablePanel label="Podgląd" className="h-60"><input aria-label="stan" defaultValue="x" /></ExpandablePanel>)
  await userEvent.type(screen.getByLabelText('stan'), 'yz')
  await userEvent.click(screen.getByRole('button', { name: 'Powiększ' }))
  expect(screen.getByLabelText('stan')).toHaveValue('xyz')
})
