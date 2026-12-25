import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { ColorPick } from '../../src/admin/quotes/MaterialPickers'

beforeEach(() => localStorage.clear())

const renderPick = (onChange = vi.fn()) => {
  render(<ColorPick label="Korpus" role="carcass" value={undefined} onChange={onChange} />)
  return onChange
}

const openSwatches = () => userEvent.click(screen.getByRole('button', { name: 'Próbki kolorów: Korpus' }))

test('standard furniture colours are one click away', async () => {
  const onChange = renderPick()
  expect(screen.getByRole('button', { name: 'Próbki kolorów: Korpus' })).toHaveTextContent('próbki')
  await openSwatches()
  const panel = screen.getByRole('group', { name: 'Próbki kolorów: Korpus' })
  expect(within(panel).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
    'biały', 'kremowy', 'jasnoszary', 'szary', 'antracyt', 'czarny', 'dąb jasny', 'dąb naturalny', 'orzech', 'wenge',
  ])
  await userEvent.click(within(panel).getByRole('button', { name: 'orzech' }))
  expect(onChange).toHaveBeenCalledWith('#7a5136')
  expect(screen.queryByRole('group', { name: 'Próbki kolorów: Korpus' })).toBeNull()
})

test('a colour picked from the palette joins the recent swatches, newest first, at most six, no repeats', async () => {
  renderPick()
  const input = screen.getByLabelText('Kolor: Korpus')
  for (const c of ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666', '#777777', '#333333', '#ffffff']) {
    fireEvent.change(input, { target: { value: c } })
    fireEvent.blur(input)
  }
  await openSwatches()
  const recent = screen.getByRole('group', { name: 'Ostatnio użyte' })
  expect(within(recent).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['#333333', '#777777', '#666666', '#555555', '#444444', '#222222'])
})

test('recent colours are shared between pickers and survive a storage failure', async () => {
  localStorage.setItem('colors.recent', JSON.stringify(['#abcdef']))
  const onChange = renderPick()
  await openSwatches()
  await userEvent.click(within(screen.getByRole('group', { name: 'Ostatnio użyte' })).getByRole('button', { name: '#abcdef' }))
  expect(onChange).toHaveBeenCalledWith('#abcdef')
  localStorage.setItem('colors.recent', 'not json')
  await openSwatches()
  expect(screen.queryByRole('group', { name: 'Ostatnio użyte' })).toBeNull()
})
