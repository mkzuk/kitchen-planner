import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import CabinetAccessoriesDialog from '../../src/admin/quotes/CabinetAccessoriesDialog'

const accessories = [
  { id: 'h1', name: 'Zawias', is_active: true, type_id: 'th', type_name: 'Zawiasy' },
  { id: 'h0', name: 'Zawias stary', is_active: false, type_id: 'th', type_name: 'Zawiasy' },
  { id: 'r1', name: 'Prowadnica', is_active: true, type_id: 'tr', type_name: 'Prowadnice' },
  { id: 'r0', name: 'Prowadnica stara', is_active: false, type_id: 'tr', type_name: 'Prowadnice' },
]

const renderDialog = () =>
  render(
    <CabinetAccessoriesDialog
      name="S60"
      initial={[{ accessory_id: 'h0', quantity: 2 }]}
      dictionary={[{ accessory_id: 'h0', quantity: 2 }]}
      drawers={{ initial: [{ accessory_id: 'r0', quantity: 2 }], dictionary: [{ accessory_id: 'r0', quantity: 2 }] }}
      accessories={accessories}
      onSave={vi.fn()}
      onClose={vi.fn()}
    />,
  )

const options = (label: string) => within(screen.getByLabelText(label)).getAllByRole('option').map((o) => o.textContent)

test('a withdrawn accessory is offered only in the section whose list or dictionary already has it', async () => {
  renderDialog()
  await userEvent.click(screen.getByRole('button', { name: 'Dodaj akcesorium' }))
  expect(options('Typ akcesorium 2')).toEqual(['— typ —', 'Prowadnice', 'Zawiasy'])
  await userEvent.selectOptions(screen.getByLabelText('Typ akcesorium 2'), 'Prowadnice')
  expect(options('Akcesorium 2')).toEqual(['— wybierz —', 'Prowadnica'])
  await userEvent.selectOptions(screen.getByLabelText('Typ akcesorium 2'), 'Zawiasy')
  expect(options('Akcesorium 2')).toEqual(['— wybierz —', 'Zawias', 'Zawias stary'])

  await userEvent.click(screen.getByRole('button', { name: 'Dodaj akcesorium szuflad' }))
  await userEvent.selectOptions(screen.getByLabelText('Typ akcesorium szuflad 2'), 'Zawiasy')
  expect(options('Akcesorium szuflad 2')).toEqual(['— wybierz —', 'Zawias'])
  await userEvent.selectOptions(screen.getByLabelText('Typ akcesorium szuflad 2'), 'Prowadnice')
  expect(options('Akcesorium szuflad 2')).toEqual(['— wybierz —', 'Prowadnica', 'Prowadnica stara'])
})

test('each section has its own restore button name', () => {
  renderDialog()
  expect(screen.getByRole('button', { name: 'Przywróć akcesoria szafki ze słownika' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Przywróć akcesoria szuflad ze słownika' })).toBeInTheDocument()
})
