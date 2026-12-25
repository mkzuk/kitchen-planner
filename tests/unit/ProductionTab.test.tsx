import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getFurnitureSettings: vi.fn(),
  updateFurnitureSettings: vi.fn(),
}))
vi.mock('../../src/admin/plates/api', () => api)
vi.mock('../../src/admin/production/api', () => ({ loadDaysOff: vi.fn().mockResolvedValue([]) }))
const permissions = vi.hoisted(() => ({ fetchMyPermissions: vi.fn(), fetchEnabledModules: vi.fn() }))
vi.mock('../../src/permissions/api', () => permissions)

const { default: ProductionTab } = await import('../../src/admin/settings/ProductionTab')
const { GrantsProvider } = await import('../../src/permissions/GrantsProvider')

const norms = {
  cutting_minutes: 2,
  drilling_minutes: 2,
  banding_m_per_hour: 80,
  assembly_hours_per_day: 8,
  custom_assembly_minutes: 15,
  packing_minutes: 5,
  external_banding_days: 10,
  lacquer_days: 10,
  material_delivery_days: 4,
  stage_offset_days: 1,
  banding_external_default: false,
}

const renderTab = (admin = true) =>
  render(
    <GrantsProvider admin={admin} email="u@x.pl">
      <ProductionTab />
    </GrantsProvider>,
  )

beforeEach(() => {
  vi.clearAllMocks()
  permissions.fetchMyPermissions.mockResolvedValue(['settings.view'])
  permissions.fetchEnabledModules.mockResolvedValue(['production'])
  api.getFurnitureSettings.mockResolvedValue({ ...norms, quote_coefficient: 2.5 })
  api.updateFurnitureSettings.mockImplementation(async (patch) => ({ ...norms, ...patch }))
})

test('the production norms are shown with the shared defaults and saved', async () => {
  renderTab()
  const cutting = await screen.findByLabelText('Cięcie: minuty na formatkę')
  expect(screen.queryByRole('heading', { name: 'Dni wolne' })).toBeNull()
  await screen.findByDisplayValue('80')
  expect(cutting).toHaveValue('2')
  expect(screen.getByLabelText('Wiercenie: minuty na formatkę')).toHaveValue('2')
  expect(screen.getByLabelText('Oklejanie: metry na godzinę')).toHaveValue('80')
  expect(screen.getByLabelText('Godziny pracy dziennie')).toHaveValue('8')
  expect(screen.getByLabelText('Czas skręcania elementu dodatkowego (min)')).toHaveValue('15')
  expect(screen.getByLabelText('Pakowanie: minuty na szafkę')).toHaveValue('5')
  expect(screen.getByLabelText('Czas zamówienia w hurtowni: pocięte i oklejone (dni robocze)')).toHaveValue('10')
  expect(screen.getByLabelText('Domyślny czas lakierowania (dni robocze)')).toHaveValue('10')
  expect(screen.getByLabelText('Typowy czas dostawy materiału (dni robocze)')).toHaveValue('4')
  expect(screen.queryByLabelText('Ile realizacji naraz w warsztacie')).toBeNull()
  expect(screen.getAllByRole('textbox')).toHaveLength(10)
  expect(screen.getByLabelText('Przesunięcie startu kolejnego etapu (dni robocze)')).toHaveValue('1')
  expect(screen.getByLabelText('Cięcie i oklejanie domyślnie')).toHaveValue('workshop')
  expect(Array.from(screen.getByLabelText<HTMLSelectElement>('Cięcie i oklejanie domyślnie').options).map((o) => o.textContent)).toEqual(['Warsztat', 'Hurtownia (pocięte i oklejone)'])
  expect(screen.getAllByRole<HTMLInputElement>('textbox').slice(0, 7).map((i) => i.labels?.[0].textContent)).toEqual([
    'Cięcie: minuty na formatkę',
    'Oklejanie: metry na godzinę',
    'Wiercenie: minuty na formatkę',
    'Godziny pracy dziennie',
    'Czas skręcania elementu dodatkowego (min)',
    'Pakowanie: minuty na szafkę',
    'Typowy czas dostawy materiału (dni robocze)',
  ])
  expect(screen.queryByLabelText(/na dzień/)).toBeNull()

  await userEvent.clear(cutting)
  await userEvent.type(cutting, '1,5')
  await userEvent.clear(screen.getByLabelText('Oklejanie: metry na godzinę'))
  await userEvent.type(screen.getByLabelText('Oklejanie: metry na godzinę'), '72,25')
  await userEvent.clear(screen.getByLabelText('Wiercenie: minuty na formatkę'))
  await userEvent.type(screen.getByLabelText('Wiercenie: minuty na formatkę'), '2.5')
  await userEvent.clear(screen.getByLabelText('Godziny pracy dziennie'))
  await userEvent.type(screen.getByLabelText('Godziny pracy dziennie'), '7,5')
  await userEvent.clear(screen.getByLabelText('Pakowanie: minuty na szafkę'))
  await userEvent.type(screen.getByLabelText('Pakowanie: minuty na szafkę'), '7,5')
  await userEvent.selectOptions(screen.getByLabelText('Cięcie i oklejanie domyślnie'), 'Hurtownia (pocięte i oklejone)')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.updateFurnitureSettings).toHaveBeenCalledWith({ ...norms, cutting_minutes: 1.5, banding_m_per_hour: 72.25, drilling_minutes: 2.5, assembly_hours_per_day: 7.5, packing_minutes: 7.5, banding_external_default: true })
  expect(await screen.findByText('Zapisano')).toBeInTheDocument()
})

test('decimal norms load with a comma', async () => {
  api.getFurnitureSettings.mockResolvedValue({ ...norms, cutting_minutes: 1.5, drilling_minutes: 2.25, banding_m_per_hour: 62.5, assembly_hours_per_day: 7.5, packing_minutes: 4.5 })
  renderTab()
  await screen.findByDisplayValue('1,5')
  expect(screen.getByLabelText('Cięcie: minuty na formatkę')).toHaveValue('1,5')
  expect(screen.getByLabelText('Wiercenie: minuty na formatkę')).toHaveValue('2,25')
  expect(screen.getByLabelText('Oklejanie: metry na godzinę')).toHaveValue('62,5')
  expect(screen.getByLabelText('Godziny pracy dziennie')).toHaveValue('7,5')
  expect(screen.getByLabelText('Pakowanie: minuty na szafkę')).toHaveValue('4,5')
})

test('minutes per panel must be from 0,1 to 120 and metres per hour from 1 to 2000', async () => {
  renderTab()
  await screen.findByDisplayValue('80')
  const cases = [
    ['Cięcie: minuty na formatkę', ['0', '0,05', '120,5', '-2', 'dwa', ''], ['0,1', '120'], 'podaj liczbę od 0,1 do 120', 'cutting_minutes'],
    ['Wiercenie: minuty na formatkę', ['0', '0,09', '121', '1,234'], ['0,1', '120'], 'podaj liczbę od 0,1 do 120', 'drilling_minutes'],
    ['Oklejanie: metry na godzinę', ['0', '0,99', '2000,01', '-80'], ['1', '2000'], 'podaj liczbę od 1 do 2000', 'banding_m_per_hour'],
    ['Pakowanie: minuty na szafkę', ['0', '0,05', '120,5', '-5', 'pięć', ''], ['0,1', '120', '2,5'], 'podaj liczbę od 0,1 do 120', 'packing_minutes'],
  ] as const
  for (const [label, bad, good, hint, key] of cases) {
    const input = screen.getByLabelText(label)
    for (const value of bad) {
      await userEvent.clear(input)
      if (value) await userEvent.type(input, value)
      await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
      expect(screen.getByRole('alert'), `${label} ${value}`).toHaveTextContent(`${label}: ${hint}`)
    }
    expect(api.updateFurnitureSettings).not.toHaveBeenCalled()
    for (const value of good) {
      await userEvent.clear(input)
      await userEvent.type(input, value)
      await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
      expect(api.updateFurnitureSettings).toHaveBeenLastCalledWith(expect.objectContaining({ [key]: Number(value.replace(',', '.')) }))
    }
    api.updateFurnitureSettings.mockClear()
  }
})

test('the norms are validated: days are whole numbers above 0, the hours are above 0, the start offset may be 0 to 30', async () => {
  renderTab()
  const offset = await screen.findByLabelText('Przesunięcie startu kolejnego etapu (dni robocze)')
  await screen.findByDisplayValue('80')
  await userEvent.clear(offset)
  await userEvent.type(offset, '-1')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Przesunięcie startu kolejnego etapu: podaj liczbę od 0 do 30')
  expect(api.updateFurnitureSettings).not.toHaveBeenCalled()

  await userEvent.clear(offset)
  await userEvent.type(offset, '0')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.updateFurnitureSettings).toHaveBeenCalledWith(expect.objectContaining({ stage_offset_days: 0 }))

  const lacquer = screen.getByLabelText('Domyślny czas lakierowania (dni robocze)')
  await userEvent.clear(lacquer)
  await userEvent.type(lacquer, '2,5')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Domyślny czas lakierowania (dni robocze): podaj liczbę całkowitą większą od 0')

  await userEvent.clear(lacquer)
  await userEvent.type(lacquer, '7')
  const hours = screen.getByLabelText('Godziny pracy dziennie')
  await userEvent.clear(hours)
  await userEvent.type(hours, '0')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Godziny pracy dziennie: podaj liczbę większą od 0')
})

test('the number of realizations at once is neither shown nor saved, even when the settings still carry it', async () => {
  api.getFurnitureSettings.mockResolvedValue({ ...norms, max_concurrent_productions: 2 })
  renderTab()
  await screen.findByDisplayValue('80')
  expect(screen.queryByLabelText(/realizacji naraz/)).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.updateFurnitureSettings).toHaveBeenCalledWith(norms)
  expect(api.updateFurnitureSettings.mock.calls[0][0]).not.toHaveProperty('max_concurrent_productions')
  expect(await screen.findByText('Zapisano')).toBeInTheDocument()
})

test('without settings.edit the norms are read-only', async () => {
  renderTab(false)
  expect(await screen.findByLabelText('Cięcie: minuty na formatkę')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Zapisz' })).toBeNull()
})
