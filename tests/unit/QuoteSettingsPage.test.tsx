import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getFurnitureSettings: vi.fn(),
  updateFurnitureSettings: vi.fn(),
}))
vi.mock('../../src/admin/plates/api', () => api)

const permissions = vi.hoisted(() => ({ fetchMyPermissions: vi.fn(), fetchEnabledModules: vi.fn() }))
vi.mock('../../src/permissions/api', () => permissions)
const own = vi.hoisted(() => ({ getOwnDefaults: vi.fn(), saveOwnDefaults: vi.fn(), clearOwnDefaults: vi.fn() }))
vi.mock('../../src/admin/settings/ownDefaultsApi', () => own)

const { default: QuoteSettingsPage } = await import('../../src/admin/settings/QuoteSettingsPage')
const { GrantsProvider } = await import('../../src/permissions/GrantsProvider')

const renderPage = (admin = true) =>
  render(
    <MemoryRouter>
      <GrantsProvider admin={admin} email="u@x.pl">
        <QuoteSettingsPage />
      </GrantsProvider>
    </MemoryRouter>,
  )

beforeEach(() => {
  vi.clearAllMocks()
  permissions.fetchMyPermissions.mockResolvedValue(['settings.view'])
  permissions.fetchEnabledModules.mockResolvedValue(['production'])
  own.getOwnDefaults.mockResolvedValue({})
  own.saveOwnDefaults.mockResolvedValue(undefined)
  own.clearOwnDefaults.mockResolvedValue(undefined)
  api.getFurnitureSettings.mockResolvedValue({ vat_accessories: 23, vat_plates: 23, vat_worktops: 23, quote_coefficient: 2.5, lower_height_mm: 720, upper_height_mm: 720, edge_banding_price: 0, panel_cutting_price: 0, pvc_edge_price: 0, vat_services: 23, thick_banding_price: 9, panel_gluing_price: 50, worktop_joint_price: 100, plate_waste_pct: 20, architect_commission_pct: 0, factory_discount_pct: 32, installation_pct: 12, customer_service_pct: 20 })
  api.updateFurnitureSettings.mockResolvedValue({ vat_accessories: 23, vat_plates: 23, vat_worktops: 23, quote_coefficient: 2.75, lower_height_mm: 760, upper_height_mm: 720, edge_banding_price: 0, panel_cutting_price: 0, pvc_edge_price: 0, vat_services: 23, thick_banding_price: 9, panel_gluing_price: 50, worktop_joint_price: 100, plate_waste_pct: 20, architect_commission_pct: 0, factory_discount_pct: 32, installation_pct: 12, customer_service_pct: 20 })
})

test('saves quote coefficient with comma', async () => {
  renderPage()
  expect(await screen.findByRole('heading', { name: 'Parametry domyślne projektów' })).toBeInTheDocument()
  const field = await screen.findByDisplayValue('2,5')
  await userEvent.clear(field)
  await userEvent.type(field, '2,75')
  await userEvent.clear(screen.getByLabelText('Wysokość szafek dolnych (mm)'))
  await userEvent.type(screen.getByLabelText('Wysokość szafek dolnych (mm)'), '760')
  expect(screen.getByLabelText('Wysokość szafek górnych (mm)')).toHaveValue('720')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.updateFurnitureSettings).toHaveBeenCalledWith({ quote_coefficient: 2.75, lower_height_mm: 760, upper_height_mm: 720, architect_commission_pct: 0 })
  expect(await screen.findByText('Zapisano')).toBeInTheDocument()
})

test.each(['0', '-1', 'abc', '', '1,234'])('rejects coefficient %j', async (input) => {
  renderPage()
  const field = await screen.findByLabelText('Współczynnik projektu')
  await screen.findByDisplayValue('2,5')
  await userEvent.clear(field)
  if (input) await userEvent.type(field, input)
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(screen.getByText('Podaj liczbę większą od 0 (np. 2,5)')).toBeInTheDocument()
  expect(api.updateFurnitureSettings).not.toHaveBeenCalled()
})

test('rejects cabinet heights outside the allowed range', async () => {
  renderPage()
  const lower = await screen.findByLabelText('Wysokość szafek dolnych (mm)')
  await screen.findByDisplayValue('2,5')
  await userEvent.clear(lower)
  await userEvent.type(lower, '200')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(screen.getByText('Wysokość szafek dolnych: od 300 do 1200 mm')).toBeInTheDocument()
  await userEvent.clear(lower)
  await userEvent.type(lower, '720')
  await userEvent.clear(screen.getByLabelText('Wysokość szafek górnych (mm)'))
  await userEvent.type(screen.getByLabelText('Wysokość szafek górnych (mm)'), '1500')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(screen.getByText('Wysokość szafek górnych: od 200 do 1200 mm')).toBeInTheDocument()
  expect(api.updateFurnitureSettings).not.toHaveBeenCalled()
})

test('each setting has its own row, with the save button below them', async () => {
  renderPage()
  const rows = await screen.findAllByTestId('setting-row')
  expect(rows.map((r) => within(r).getByRole('textbox').id)).toEqual(['quote-coefficient', 'quote-lower-height', 'quote-upper-height', 'setting-architect_commission_pct'])
  expect(rows.at(-1)!.compareDocumentPosition(screen.getByRole('button', { name: 'Zapisz' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(rows.at(-1)!.contains(screen.getByRole('button', { name: 'Zapisz' }))).toBe(false)
})

test('the shared defaults have no services tab: the built-in service prices live on the services price list', async () => {
  renderPage()
  await screen.findByDisplayValue('2,5')
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Ogólne', 'Materiały'])
  expect(screen.queryByLabelText('VAT usług (%)')).toBeNull()
  expect(screen.getByText(/Ceny usług są teraz w/)).toHaveTextContent('Ceny usług są teraz w Słowniki › Cennik usług.')
  expect(screen.getByRole('link', { name: 'Słowniki › Cennik usług' })).toHaveAttribute('href', '/admin/slowniki/uslugi')
})

test('in the own-defaults mode a carpenter keeps own prices of external services, 36 mm banding and panel gluing included', async () => {
  permissions.fetchMyPermissions.mockResolvedValue(['settings.own'])
  own.getOwnDefaults.mockResolvedValue({ edge_banding_price: 4 })
  renderPage(false)
  await screen.findByRole('heading', { name: 'Moje parametry domyślne projektów' })
  await screen.findByDisplayValue('2,5')
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Ogólne', 'Materiały', 'Usługi zewnętrzne'])
  await userEvent.click(screen.getByRole('tab', { name: 'Usługi zewnętrzne' }))
  expect(screen.queryByLabelText('Współczynnik projektu')).toBeNull()
  const banding = screen.getByLabelText('Oklejanie – usługa (zł netto za metr bieżący)')
  expect(banding).toHaveValue('4,00')
  await userEvent.clear(banding)
  await userEvent.type(banding, 'abc')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Oklejanie – usługa: podaj cenę, np. 3,50')
  await userEvent.clear(banding)
  await userEvent.type(banding, '3,5')
  expect(screen.getByLabelText('Oklejanie 36 mm (zł netto za metr bieżący)')).toHaveValue('9,00')
  await userEvent.clear(screen.getByLabelText('Sklejanie formatek (zł netto za m²)'))
  await userEvent.type(screen.getByLabelText('Sklejanie formatek (zł netto za m²)'), '55')
  const joint = screen.getByLabelText('Łączenie blatów — pasówka (zł netto za sztukę)')
  expect(joint).toHaveValue('100,00')
  await userEvent.clear(joint)
  await userEvent.type(joint, '-1')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Łączenie blatów — pasówka: podaj cenę, np. 3,50')
  await userEvent.clear(joint)
  await userEvent.type(joint, '120')
  await userEvent.clear(screen.getByLabelText('VAT usług (%)'))
  await userEvent.type(screen.getByLabelText('VAT usług (%)'), '8')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(own.saveOwnDefaults).toHaveBeenCalledWith({ edge_banding_price: 3.5, panel_cutting_price: null, pvc_edge_price: null, thick_banding_price: null, panel_gluing_price: 55, worktop_joint_price: 120, vat_services: 8 })
  expect(api.updateFurnitureSettings).not.toHaveBeenCalled()
})

test('in the own-defaults mode each service price shows its gross at the services VAT', async () => {
  const hint = (label: string) => screen.getByLabelText(label).closest('[data-testid="setting-row"]')!.textContent!.replace(/\s/g, ' ')
  permissions.fetchMyPermissions.mockResolvedValue(['settings.own'])
  own.getOwnDefaults.mockResolvedValue({ worktop_joint_price: 200 })
  renderPage(false)
  await screen.findByRole('heading', { name: 'Moje parametry domyślne projektów' })
  await userEvent.click(await screen.findByRole('tab', { name: 'Usługi zewnętrzne' }))
  expect(hint('Łączenie blatów — pasówka (zł netto za sztukę)')).toContain('brutto 246,00 zł')
})

test('the default plate waste allowance is set on the Materiały tab, from 0 to 100 %', async () => {
  api.updateFurnitureSettings.mockResolvedValue({ quote_coefficient: 2.5, lower_height_mm: 720, upper_height_mm: 720, plate_waste_pct: 15 })
  renderPage()
  await screen.findByDisplayValue('2,5')
  await userEvent.click(screen.getByRole('tab', { name: 'Materiały' }))
  const waste = screen.getByLabelText('Zapas płyty (%)')
  expect(waste).toHaveValue('20')
  await userEvent.clear(waste)
  await userEvent.type(waste, '101')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Zapas płyty: od 0 do 100 %')
  expect(api.updateFurnitureSettings).not.toHaveBeenCalled()
  await userEvent.clear(waste)
  await userEvent.type(waste, '15')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.updateFurnitureSettings).toHaveBeenCalledWith({ plate_waste_pct: 15 })
  expect(await screen.findByDisplayValue('15')).toBeInTheDocument()
})

test('the form appears only once the settings have loaded', async () => {
  const defaults = await api.getFurnitureSettings()
  let resolve: (v: unknown) => void = () => {}
  api.getFurnitureSettings.mockReturnValueOnce(new Promise((r) => (resolve = r)))
  renderPage()
  await screen.findByRole('heading', { name: 'Parametry domyślne projektów' })
  expect(screen.getByText('Ładowanie…')).toBeInTheDocument()
  expect(screen.queryByLabelText('Prowizja architekta (%)')).toBeNull()
  resolve(defaults)
  expect(await screen.findByLabelText('Prowizja architekta (%)')).toHaveValue('0')
})

test('the default architect commission is set in Ogólne, without informational share percentages', async () => {
  renderPage()
  expect(await screen.findByLabelText('Prowizja architekta (%)')).toHaveValue('0')
  for (const label of [/Cena fabryczna/, /Montaż/, /Obsługa klienta/]) expect(screen.queryByLabelText(label)).toBeNull()
  await userEvent.clear(screen.getByLabelText('Prowizja architekta (%)'))
  await userEvent.type(screen.getByLabelText('Prowizja architekta (%)'), '150')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Prowizja architekta: od 0 do 100 %')
  await userEvent.clear(screen.getByLabelText('Prowizja architekta (%)'))
  await userEvent.type(screen.getByLabelText('Prowizja architekta (%)'), '5')
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(api.updateFurnitureSettings).toHaveBeenLastCalledWith({ quote_coefficient: 2.5, lower_height_mm: 720, upper_height_mm: 720, architect_commission_pct: 5 })
})

test('with only the view permission the defaults are shown read-only', async () => {
  renderPage(false)
  expect(await screen.findByDisplayValue('2,5')).toBeDisabled()
  expect(screen.getByLabelText('Wysokość szafek dolnych (mm)')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Zapisz' })).toBeNull()
})

test('with settings.own a carpenter keeps own defaults over the shared ones and can go back to the shared ones', async () => {
  permissions.fetchMyPermissions.mockResolvedValue(['settings.own'])
  own.getOwnDefaults.mockResolvedValue({ quote_coefficient: 3.1 })
  renderPage(false)
  expect(await screen.findByRole('heading', { name: 'Moje parametry domyślne projektów' })).toBeInTheDocument()
  expect(await screen.findByDisplayValue('3,1')).toBeEnabled()
  expect(screen.getByLabelText('Wysokość szafek dolnych (mm)')).toHaveValue('720')
  await userEvent.clear(screen.getByLabelText('Wysokość szafek dolnych (mm)'))
  await userEvent.type(screen.getByLabelText('Wysokość szafek dolnych (mm)'), '760')
  own.getOwnDefaults.mockResolvedValue({ quote_coefficient: 3.1, lower_height_mm: 760 })
  await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  expect(own.saveOwnDefaults).toHaveBeenCalledWith(expect.objectContaining({ quote_coefficient: 3.1, lower_height_mm: 760, upper_height_mm: null, architect_commission_pct: null }))
  expect(api.updateFurnitureSettings).not.toHaveBeenCalled()
  expect(await screen.findByText('Zapisano')).toBeInTheDocument()
  own.getOwnDefaults.mockResolvedValue({})
  await userEvent.click(screen.getByRole('button', { name: 'Przywróć wspólne parametry' }))
  const dialog = screen.getByRole('dialog')
  await userEvent.type(within(dialog).getByRole('textbox'), 'Przywróć')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Przywróć' }))
  expect(own.clearOwnDefaults).toHaveBeenCalled()
  expect(await screen.findByDisplayValue('2,5')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Przywróć wspólne parametry' })).toBeNull()
})
