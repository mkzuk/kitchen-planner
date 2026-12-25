import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  listPlateCategories: vi.fn().mockResolvedValue([]),
  createPlateCategory: vi.fn(),
  updatePlateCategory: vi.fn(),
  deletePlateCategory: vi.fn(),
  getFurnitureSettings: vi.fn().mockResolvedValue({ vat_accessories: 23, vat_plates: 23 }),
}))
vi.mock('../../src/admin/plates/api', () => api)

vi.mock('../../src/admin/dictionary/prices', async (importOriginal) => ({ ...(await importOriginal<object>()), listPrices: vi.fn().mockResolvedValue([]) }))

const { default: PlateCategories } = await import('../../src/admin/plates/PlateCategories')

test('plates are priced per m² net, keep their sheet size, and are boards, front boards or HDF for backs', async () => {
  api.createPlateCategory.mockResolvedValue({ id: 'p', name: 'Płyta X', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'board' })
  api.updatePlateCategory.mockResolvedValue({ id: 'p', name: 'Płyta X', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 1300, kind: 'hdf' })
  render(<PlateCategories />)
  expect(await screen.findByRole('heading', { name: 'Kategorie płyt' })).toBeInTheDocument()
  expect(screen.getByRole('columnheader', { name: 'Cena brutto / m²' })).toBeInTheDocument()
  expect(await screen.findByText('Brak kategorii płyt')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Dodaj płytę' }))
  await userEvent.type(screen.getByLabelText('Typ'), 'Płyta X')
  await userEvent.type(screen.getByLabelText('Cena netto za m² (zł)'), '80')
  expect(screen.getByLabelText('Długość arkusza (mm)')).toHaveValue('2800')
  expect(screen.getByLabelText('Szerokość arkusza (mm)')).toHaveValue('2070')
  expect(screen.getByLabelText('Rodzaj')).toHaveValue('board')
  expect(within(screen.getByLabelText('Rodzaj')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Płyta', 'Płyta frontowa', 'HDF (plecy)'])
  await screen.findByDisplayValue('23')
  await userEvent.clear(screen.getByLabelText('Szerokość arkusza (mm)'))
  await userEvent.type(screen.getByLabelText('Szerokość arkusza (mm)'), '50')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Wymiary arkusza: od 100 do 6000 mm')
  await userEvent.clear(screen.getByLabelText('Szerokość arkusza (mm)'))
  await userEvent.type(screen.getByLabelText('Szerokość arkusza (mm)'), '2070')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.createPlateCategory).toHaveBeenCalledWith({ name: 'Płyta X', price: 80, vat_rate: 23, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'board', needs_lacquer: false, no_banding: false })
  const row = (await screen.findByText('Płyta X')).closest('tr')!
  expect(within(row).getByText('arkusz 2800 × 2070')).toBeInTheDocument()

  await userEvent.click(within(row).getByRole('button', { name: 'Edytuj' }))
  expect(screen.getByLabelText('Szerokość arkusza (mm)')).toHaveValue('2070')
  await userEvent.clear(screen.getByLabelText('Szerokość arkusza (mm)'))
  await userEvent.type(screen.getByLabelText('Szerokość arkusza (mm)'), '1300')
  await userEvent.selectOptions(screen.getByLabelText('Rodzaj'), 'HDF (plecy)')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.updatePlateCategory).toHaveBeenCalledWith('p', { name: 'Płyta X', vat_rate: 23, sheet_length_mm: 2800, sheet_width_mm: 1300, kind: 'hdf', needs_lacquer: false, no_banding: false })
  expect(within(screen.getByText('Płyta X').closest('tr')!).getByText('HDF (plecy)')).toBeInTheDocument()
  expect(await screen.findByText('arkusz 2800 × 1300')).toBeInTheDocument()
  await userEvent.click(within(screen.getByText('Płyta X').closest('tr')!).getByRole('button', { name: 'Zmień cenę' }))
  expect(screen.getByLabelText('Nowa cena netto za m² (zł)')).toBeInTheDocument()
})

test('a front plate can need lacquering or be glass or mirror ordered to size, shown as badges; other plates have no such flags', async () => {
  api.createPlateCategory.mockResolvedValue({ id: 'g', name: 'Szkło', price: 200, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'front', needs_lacquer: false, no_banding: true })
  api.updatePlateCategory.mockResolvedValue({ id: 'g', name: 'Szkło', price: 200, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'front', needs_lacquer: true, no_banding: true })
  render(<PlateCategories />)
  await screen.findByText('Brak kategorii płyt')
  await userEvent.click(screen.getByRole('button', { name: 'Dodaj płytę' }))
  expect(screen.queryByLabelText('Wymaga lakierowania')).toBeNull()
  expect(screen.queryByLabelText('Szkło / lustro (na wymiar, bez cięcia i okleiny)')).toBeNull()
  await userEvent.type(screen.getByLabelText('Typ'), 'Szkło')
  await userEvent.type(screen.getByLabelText('Cena netto za m² (zł)'), '200')
  await userEvent.selectOptions(screen.getByLabelText('Rodzaj'), 'Płyta frontowa')
  await userEvent.click(screen.getByLabelText('Szkło / lustro (na wymiar, bez cięcia i okleiny)'))
  await screen.findByDisplayValue('23')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.createPlateCategory).toHaveBeenCalledWith({ name: 'Szkło', price: 200, vat_rate: 23, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'front', needs_lacquer: false, no_banding: true })
  const row = () => screen.getByText('Szkło').closest('tr')!
  await screen.findByText('szkło / lustro na wymiar')
  expect(within(row()).getByText('szkło / lustro na wymiar')).toBeInTheDocument()
  expect(within(row()).queryByText('lakierowanie')).toBeNull()

  await userEvent.click(within(row()).getByRole('button', { name: 'Edytuj' }))
  expect(screen.getByLabelText('Szkło / lustro (na wymiar, bez cięcia i okleiny)')).toBeChecked()
  await userEvent.click(screen.getByLabelText('Wymaga lakierowania'))
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.updatePlateCategory).toHaveBeenCalledWith('g', { name: 'Szkło', vat_rate: 23, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'front', needs_lacquer: true, no_banding: true })
  await screen.findByText('lakierowanie')
  expect(within(row()).getByText('szkło / lustro na wymiar')).toBeInTheDocument()

  await userEvent.click(within(row()).getByRole('button', { name: 'Edytuj' }))
  await userEvent.selectOptions(screen.getByLabelText('Rodzaj'), 'Płyta')
  expect(screen.queryByLabelText('Wymaga lakierowania')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.updatePlateCategory).toHaveBeenLastCalledWith('g', expect.objectContaining({ kind: 'board', needs_lacquer: false, no_banding: false }))
})

test('a plate is moved to the trash after typing the word, and what blocks it is shown', async () => {
  api.listPlateCategories.mockResolvedValueOnce([{ id: 'p1', name: 'Płyta Y', price: 400, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'board' }])
  api.deletePlateCategory.mockRejectedValue(new Error('Używa tego szafka „D60”'))
  render(<PlateCategories />)
  const row = (await screen.findByText('Płyta Y')).closest('tr')!
  await userEvent.click(within(row).getByRole('button', { name: 'Usuń' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('Przenieść do kosza?')
  expect(dialog).toHaveTextContent('Pozycję można przywrócić w koszu.')
  await userEvent.type(within(dialog).getByRole('textbox'), 'Usuń')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
  expect(api.deletePlateCategory).toHaveBeenCalledWith('p1')
  expect(await screen.findByText('Używa tego szafka „D60”')).toBeInTheDocument()
})

test('plates are not paged', async () => {
  render(<PlateCategories />)
  await screen.findByText('Brak kategorii płyt')
  expect(screen.queryByLabelText('Na stronie')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Następna' })).not.toBeInTheDocument()
})
