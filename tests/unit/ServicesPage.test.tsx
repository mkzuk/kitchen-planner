import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { PermissionKey } from '../../src/permissions/catalog'

const settings = vi.hoisted(() => ({ getFurnitureSettings: vi.fn(), updateFurnitureSettings: vi.fn() }))
vi.mock('../../src/admin/plates/api', () => settings)
const api = vi.hoisted(() => ({ listServices: vi.fn(), createService: vi.fn(), updateService: vi.fn(), deleteService: vi.fn() }))
vi.mock('../../src/admin/services/api', () => api)
const prices = vi.hoisted(() => ({ listPrices: vi.fn(), addPrice: vi.fn(), setPriceActive: vi.fn() }))
vi.mock('../../src/admin/dictionary/prices', async (importOriginal) => ({ ...(await importOriginal<object>()), ...prices }))
const permissions = vi.hoisted(() => ({ fetchMyPermissions: vi.fn(), fetchEnabledModules: vi.fn() }))
vi.mock('../../src/permissions/api', () => permissions)

const { default: ServicesPage } = await import('../../src/admin/services/ServicesPage')
const { GrantsProvider } = await import('../../src/permissions/GrantsProvider')

const SHARED = { vat_services: 23, edge_banding_price: 0, panel_cutting_price: 0, pvc_edge_price: 0, thick_banding_price: 9, panel_gluing_price: 50, worktop_joint_price: 100 }
const kratka = { id: 'k', name: 'Frezowanie kratki', description: 'Kratka wentylacyjna w cokole', unit: 'szt', price: 150, vat_rate: 23, minutes_per_unit: 30, is_active: true }

const renderPage = (admin: boolean, keys: PermissionKey[] = []) => {
  permissions.fetchMyPermissions.mockResolvedValue(keys)
  return render(
    <GrantsProvider admin={admin} email="u@x.pl">
      <ServicesPage />
    </GrantsProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  permissions.fetchEnabledModules.mockResolvedValue([])
  settings.getFurnitureSettings.mockResolvedValue({ ...SHARED })
  api.listServices.mockResolvedValue([kratka])
  prices.listPrices.mockResolvedValue([])
})

describe('ServicesPage', () => {
  test('an administrator sees the built-in prices first, then the extra services', async () => {
    renderPage(true)
    expect(await screen.findByRole('heading', { level: 1, name: 'Cennik usług' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Usługi stałe', 'Usługi dodatkowe'])
    expect(await screen.findByText('Frezowanie kratki')).toBeInTheDocument()
  })

  test('the built-in service prices edit the shared defaults', async () => {
    settings.updateFurnitureSettings.mockResolvedValue({ ...SHARED, edge_banding_price: 3.5, panel_cutting_price: 2, pvc_edge_price: 1.2, panel_gluing_price: 55, worktop_joint_price: 120, vat_services: 8 })
    renderPage(true)
    const builtIn = within(await screen.findByRole('region', { name: 'Usługi stałe' }))
    const banding = await builtIn.findByLabelText('Oklejanie – usługa (zł netto za metr bieżący)')
    expect(banding).toHaveValue('0,00')
    await userEvent.clear(banding)
    await userEvent.type(banding, 'abc')
    await userEvent.click(builtIn.getByRole('button', { name: 'Zapisz' }))
    expect(builtIn.getByRole('alert')).toHaveTextContent('Oklejanie – usługa: podaj cenę, np. 3,50')
    await userEvent.clear(banding)
    await userEvent.type(banding, '3,5')
    await userEvent.clear(builtIn.getByLabelText('Cięcie formatki (zł netto za sztukę)'))
    await userEvent.type(builtIn.getByLabelText('Cięcie formatki (zł netto za sztukę)'), '2')
    await userEvent.clear(builtIn.getByLabelText('Obrzeże PCV (zł netto za metr bieżący)'))
    await userEvent.type(builtIn.getByLabelText('Obrzeże PCV (zł netto za metr bieżący)'), '1,2')
    expect(builtIn.getByLabelText('Oklejanie 36 mm (zł netto za metr bieżący)')).toHaveValue('9,00')
    await userEvent.clear(builtIn.getByLabelText('Sklejanie formatek (zł netto za m²)'))
    await userEvent.type(builtIn.getByLabelText('Sklejanie formatek (zł netto za m²)'), '55')
    const joint = builtIn.getByLabelText('Łączenie blatów — pasówka (zł netto za sztukę)')
    await userEvent.clear(joint)
    await userEvent.type(joint, '120')
    const vat = builtIn.getByLabelText('VAT usług (%)')
    await userEvent.clear(vat)
    await userEvent.type(vat, '101')
    await userEvent.click(builtIn.getByRole('button', { name: 'Zapisz' }))
    expect(builtIn.getByRole('alert')).toHaveTextContent('VAT usług: podaj stawkę od 0 do 100')
    await userEvent.clear(vat)
    await userEvent.type(vat, '8')
    await userEvent.click(builtIn.getByRole('button', { name: 'Zapisz' }))
    expect(settings.updateFurnitureSettings).toHaveBeenCalledWith({ edge_banding_price: 3.5, panel_cutting_price: 2, pvc_edge_price: 1.2, thick_banding_price: 9, panel_gluing_price: 55, worktop_joint_price: 120, vat_services: 8 })
    expect(await builtIn.findByText('Zapisano')).toBeInTheDocument()
    expect(builtIn.getByLabelText('Oklejanie – usługa (zł netto za metr bieżący)')).toHaveValue('3,50')
  })

  test('an extra service shows its unit, time and description and is added with them', async () => {
    api.createService.mockResolvedValue({ id: 'g', name: 'Gięty element', description: 'Front gięty', unit: 'mb', price: 400, vat_rate: 23, minutes_per_unit: 120, is_active: true })
    renderPage(true)
    const extra = within(await screen.findByRole('region', { name: 'Usługi dodatkowe' }))
    const row = (await extra.findByText('Frezowanie kratki')).closest('tr')!
    expect(row).toHaveTextContent('szt.')
    expect(row).toHaveTextContent('30 min na jednostkę')
    expect(row).toHaveTextContent('Kratka wentylacyjna w cokole')
    await userEvent.click(extra.getByRole('button', { name: 'Dodaj usługę' }))
    await userEvent.type(await extra.findByLabelText('Nazwa'), 'Gięty element')
    await userEvent.type(extra.getByLabelText('Opis'), 'Front gięty')
    expect(extra.getByLabelText('Jednostka').querySelectorAll('option')).toHaveLength(4)
    expect([...extra.getByLabelText('Jednostka').querySelectorAll('option')].map((o) => o.textContent)).toEqual(['szt.', 'mb', 'm²', 'godz.'])
    await userEvent.selectOptions(extra.getByLabelText('Jednostka'), 'mb')
    await userEvent.type(extra.getByLabelText('Cena netto za jednostkę (zł)'), '400')
    const minutes = extra.getByLabelText('Czas (min na jednostkę)')
    await userEvent.clear(minutes)
    await userEvent.type(minutes, '1441')
    await userEvent.click(extra.getByRole('button', { name: 'Zapisz' }))
    expect(extra.getByRole('alert')).toHaveTextContent('Czas: od 0 do 1440 min')
    await userEvent.clear(minutes)
    await userEvent.type(minutes, '120')
    expect(extra.getByLabelText('Stawka VAT (%)')).toHaveValue('23')
    await userEvent.click(extra.getByRole('button', { name: 'Zapisz' }))
    expect(api.createService).toHaveBeenCalledWith({ name: 'Gięty element', description: 'Front gięty', unit: 'mb', price: 400, vat_rate: 23, minutes_per_unit: 120 })
    expect(await extra.findByText('Gięty element')).toBeInTheDocument()
  })

  test('editing an extra service changes its description without touching the price', async () => {
    api.updateService.mockResolvedValue({ ...kratka, description: '' })
    renderPage(true)
    const extra = within(await screen.findByRole('region', { name: 'Usługi dodatkowe' }))
    const row = (await extra.findByText('Frezowanie kratki')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Edytuj' }))
    expect(extra.getByLabelText('Opis')).toHaveValue('Kratka wentylacyjna w cokole')
    await userEvent.clear(extra.getByLabelText('Opis'))
    await userEvent.click(extra.getByRole('button', { name: 'Zapisz' }))
    expect(api.updateService).toHaveBeenCalledWith('k', { name: 'Frezowanie kratki', description: '', unit: 'szt', vat_rate: 23, minutes_per_unit: 30 })
  })

  test('services.edit alone edits only the extra services', async () => {
    renderPage(false, ['services.edit'])
    expect(await screen.findByRole('region', { name: 'Usługi dodatkowe' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Usługi stałe' })).toBeNull()
    expect(settings.updateFurnitureSettings).not.toHaveBeenCalled()
  })

  test('settings.edit edits only the built-in prices; the extra services are read-only', async () => {
    renderPage(false, ['settings.view', 'settings.edit'])
    const builtIn = within(await screen.findByRole('region', { name: 'Usługi stałe' }))
    expect(await builtIn.findByLabelText('VAT usług (%)')).toBeEnabled()
    const extra = within(screen.getByRole('region', { name: 'Usługi dodatkowe' }))
    const row = (await extra.findByText('Frezowanie kratki')).closest('tr')!
    expect(within(row).getAllByRole('button').map((b) => b.textContent)).toEqual(['Historia cen'])
    expect(extra.queryByRole('button', { name: 'Dodaj usługę' })).toBeNull()
  })

  test('a default carpenter with settings.view sees both sections read-only', async () => {
    renderPage(false, ['settings.view', 'quotes.own'])
    const builtIn = within(await screen.findByRole('region', { name: 'Usługi stałe' }))
    expect(await builtIn.findByLabelText('VAT usług (%)')).toBeDisabled()
    expect(builtIn.queryByRole('button', { name: 'Zapisz' })).toBeNull()
    const extra = within(screen.getByRole('region', { name: 'Usługi dodatkowe' }))
    const row = (await extra.findByText('Frezowanie kratki')).closest('tr')!
    expect(within(row).queryByRole('button', { name: 'Edytuj' })).toBeNull()
    expect(within(row).queryByRole('button', { name: 'Usuń' })).toBeNull()
    expect(extra.queryByRole('button', { name: 'Dodaj usługę' })).toBeNull()
    await userEvent.click(within(row).getByRole('button', { name: 'Historia cen' }))
    expect(screen.getByRole('table', { name: 'Historia cen: Frezowanie kratki' })).toBeInTheDocument()
  })

  test('each built-in price shows its gross at the services VAT, live', async () => {
    const hint = (label: string) => screen.getByLabelText(label).closest('[data-testid="setting-row"]')!.textContent!.replace(/\s/g, ' ')
    renderPage(true)
    await screen.findByLabelText('VAT usług (%)')
    expect(hint('Oklejanie 36 mm (zł netto za metr bieżący)')).toContain('brutto 11,07 zł')
    expect(hint('Łączenie blatów — pasówka (zł netto za sztukę)')).toContain('brutto 123,00 zł')
    await userEvent.clear(screen.getByLabelText('VAT usług (%)'))
    await userEvent.type(screen.getByLabelText('VAT usług (%)'), '8')
    expect(hint('Łączenie blatów — pasówka (zł netto za sztukę)')).toContain('brutto 108,00 zł')
    await userEvent.type(screen.getByLabelText('Sklejanie formatek (zł netto za m²)'), 'x')
    expect(hint('Sklejanie formatek (zł netto za m²)')).not.toContain('brutto')
  })

  test('with services.edit and only the view of settings the built-in prices are read-only', async () => {
    renderPage(false, ['services.edit', 'settings.view'])
    const builtIn = within(await screen.findByRole('region', { name: 'Usługi stałe' }))
    expect(await builtIn.findByLabelText('VAT usług (%)')).toBeDisabled()
    expect(builtIn.queryByRole('button', { name: 'Zapisz' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Usługi dodatkowe' })).toBeInTheDocument()
  })
})
