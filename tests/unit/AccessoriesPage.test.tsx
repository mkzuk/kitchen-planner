import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Accessory } from '../../src/admin/accessories/api'

const api = vi.hoisted(() => ({
  listAccessories: vi.fn(),
  createAccessory: vi.fn(),
  updateAccessory: vi.fn(),
  deleteAccessory: vi.fn(),
}))
vi.mock('../../src/admin/accessories/api', () => api)
const types = vi.hoisted(() => ({
  listAccessoryTypes: vi.fn().mockResolvedValue([
    { id: 't-legs', code: 'legs', name: 'Nogi' },
    { id: 't-hinge', code: null, name: 'Zawias' },
    { id: 't-handle', code: null, name: 'Uchwyt' },
  ]),
}))
vi.mock('../../src/admin/accessories/types', () => types)
const prices = vi.hoisted(() => ({ listPrices: vi.fn(), addPrice: vi.fn(), setPriceActive: vi.fn() }))
vi.mock('../../src/admin/dictionary/prices', async (importOriginal) => ({ ...(await importOriginal<object>()), ...prices }))
vi.mock('../../src/admin/plates/api', () => ({
  getFurnitureSettings: vi.fn().mockResolvedValue({ vat_accessories: 23, vat_plates: 8 }),
}))

const { default: AccessoriesPage } = await import('../../src/admin/accessories/AccessoriesPage')

const zawias: Accessory = { id: 'z', name: 'Zawias Blum B', price: 18, vat_rate: 23, is_active: true, type_id: 't-hinge' }
const nozka: Accessory = { id: 'n', name: 'Nóżka', price: 4, vat_rate: 23, is_active: true, type_id: 't-legs' }
const stary: Accessory = { id: 's', name: 'Stary uchwyt', price: 9, vat_rate: 23, is_active: false, type_id: 't-handle' }

const rowNames = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent)
const normalized = (text: string, tag = 'TD') => (_: string, el: Element | null) =>
  el?.tagName === tag && (el.textContent ?? '').replace(/\s/g, ' ') === text

async function renderPage(rows: Accessory[] = [zawias, nozka, stary]) {
  api.listAccessories.mockResolvedValue(rows)
  render(<AccessoriesPage />)
  await screen.findByRole('heading', { name: 'Słownik akcesoriów' })
  await waitFor(() => expect(api.listAccessories).toHaveBeenCalled())
}

describe('AccessoriesPage', () => {
  beforeEach(() => {
    localStorage.clear()
    api.listAccessories.mockReset()
    api.createAccessory.mockReset()
    api.updateAccessory.mockReset()
    api.deleteAccessory.mockReset()
    prices.listPrices.mockReset().mockResolvedValue([])
    prices.addPrice.mockReset()
    prices.setPriceActive.mockReset()
  })

  test('lists accessories sorted with formatted prices', async () => {
    await renderPage()
    await waitFor(() => expect(rowNames()).toEqual(['Nóżka', 'Zawias Blum B', 'Stary uchwyt']))
    expect(screen.getByText(normalized('4,92 zł', 'SPAN'))).toBeInTheDocument()
  })

  test('search is case-insensitive', async () => {
    await renderPage()
    await screen.findByText('Nóżka')
    await userEvent.type(screen.getByPlaceholderText('Szukaj po nazwie'), 'zawias')
    expect(rowNames()).toEqual(['Zawias Blum B'])
  })

  test('inactive rows stay visible, greyed at the end, until hidden', async () => {
    await renderPage()
    const row = (await screen.findByText('Stary uchwyt')).closest('tr')!
    expect(within(row).getByText('Wycofane')).toBeInTheDocument()
    expect(row).toHaveAttribute('data-inactive', 'true')
    expect(rowNames().at(-1)).toBe('Stary uchwyt')
    await userEvent.click(screen.getByLabelText('Ukryj wycofane'))
    expect(screen.queryByText('Stary uchwyt')).toBeNull()
  })

  test('adds accessory with comma price', async () => {
    api.createAccessory.mockResolvedValue({ id: 'c', name: 'Zawias C', price: 12.5, vat_rate: 23, is_active: true, type_id: 't-hinge' })
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj akcesorium' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Zawias C')
    await userEvent.type(screen.getByLabelText('Cena netto (zł)'), '12,50')
    await screen.findByDisplayValue('23')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Wybierz typ akcesorium')
    expect(api.createAccessory).not.toHaveBeenCalled()
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Zawias')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(api.createAccessory).toHaveBeenCalledWith({ name: 'Zawias C', price: 12.5, vat_rate: 23, type_id: 't-hinge', assembly_minutes: 0 })
    expect(await screen.findByText('Zawias C')).toBeInTheDocument()
  })

  test('an accessory has an assembly time: entered when adding, shown in the list when above zero, editable and validated', async () => {
    api.createAccessory.mockResolvedValue({ id: 'c', name: 'Zawias C', price: 12.5, vat_rate: 23, is_active: true, type_id: 't-hinge', assembly_minutes: 5 })
    api.updateAccessory.mockResolvedValue({ ...nozka, assembly_minutes: 0 })
    await renderPage([{ ...nozka, assembly_minutes: 3 }, { ...zawias, assembly_minutes: 0 }])
    expect(within((await screen.findByText('Nóżka')).closest('tr')!).getByText('montaż 3 min')).toBeInTheDocument()
    expect(within(screen.getByText('Zawias Blum B').closest('tr')!).queryByText(/montaż/)).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Dodaj akcesorium' }))
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Zawias')
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Zawias C')
    await userEvent.type(screen.getByLabelText('Cena netto (zł)'), '12,50')
    const minutes = screen.getByLabelText('Czas montażu (min)')
    expect(minutes).toHaveValue('0')
    for (const wrong of ['601', '-1', '2,5', 'abc']) {
      await userEvent.clear(minutes)
      await userEvent.type(minutes, wrong)
      await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
      expect(screen.getByRole('alert')).toHaveTextContent('Czas montażu: od 0 do 600 min')
    }
    expect(api.createAccessory).not.toHaveBeenCalled()
    await userEvent.clear(minutes)
    await userEvent.type(minutes, '5')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(api.createAccessory).toHaveBeenCalledWith({ name: 'Zawias C', price: 12.5, vat_rate: 23, type_id: 't-hinge', assembly_minutes: 5 })
    expect(within((await screen.findByText('Zawias C')).closest('tr')!).getByText('montaż 5 min')).toBeInTheDocument()

    await userEvent.click(within(screen.getByText('Nóżka').closest('tr')!).getByRole('button', { name: 'Edytuj' }))
    expect(screen.getByLabelText('Czas montażu (min)')).toHaveValue('3')
    await userEvent.clear(screen.getByLabelText('Czas montażu (min)'))
    await userEvent.type(screen.getByLabelText('Czas montażu (min)'), '0')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(api.updateAccessory).toHaveBeenCalledWith('n', { name: 'Nóżka', vat_rate: 23, type_id: 't-legs', assembly_minutes: 0 })
    await waitFor(() => expect(within(screen.getByText('Nóżka').closest('tr')!).queryByText(/montaż/)).toBeNull())
  })

  test('rejects invalid price', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj akcesorium' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Zawias C')
    await userEvent.type(screen.getByLabelText('Cena netto (zł)'), 'abc')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByText('Podaj poprawną cenę (np. 12,50)')).toBeInTheDocument()
    expect(api.createAccessory).not.toHaveBeenCalled()
  })

  test('shows duplicate error and keeps edit open', async () => {
    api.updateAccessory.mockRejectedValue(new Error('Akcesorium o tej nazwie już istnieje'))
    await renderPage()
    const row = (await screen.findByText('Nóżka')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Edytuj' }))
    const name = screen.getByLabelText('Nazwa')
    expect(screen.queryByLabelText('Cena netto (zł)')).toBeNull()
    await userEvent.clear(name)
    await userEvent.type(name, 'Zawias Blum B')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(await screen.findByText('Akcesorium o tej nazwie już istnieje')).toBeInTheDocument()
    expect(screen.getByLabelText('Nazwa')).toBeInTheDocument()
  })

  test('deactivation requires typing Wycofaj', async () => {
    api.updateAccessory.mockResolvedValue({ ...nozka, is_active: false })
    await renderPage()
    const row = (await screen.findByText('Nóżka')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Wycofaj' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/Aby wycofać „Nóżka”, wpisz/)).toBeInTheDocument()
    const confirm = within(dialog).getByRole('button', { name: 'Wycofaj' })
    expect(confirm).toBeDisabled()
    await userEvent.type(within(dialog).getByRole('textbox'), 'wycofa')
    expect(confirm).toBeDisabled()
    await userEvent.type(within(dialog).getByRole('textbox'), 'j ')
    expect(confirm).toBeEnabled()
    await userEvent.click(confirm)
    expect(api.updateAccessory).toHaveBeenCalledWith('n', { is_active: false })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const updated = screen.getByText('Nóżka').closest('tr')!
    expect(within(updated).getByText('Wycofane')).toBeInTheDocument()
  })

  test('cancelling the dialog changes nothing', async () => {
    await renderPage()
    const row = (await screen.findByText('Nóżka')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Wycofaj' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Anuluj' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.updateAccessory).not.toHaveBeenCalled()
  })

  test('restoring needs no confirmation', async () => {
    api.updateAccessory.mockResolvedValue({ ...stary, is_active: true })
    await renderPage()
    const row = (await screen.findByText('Stary uchwyt')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Przywróć' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.updateAccessory).toHaveBeenCalledWith('s', { is_active: true })
  })

  test('deletion requires typing Usuń', async () => {
    api.deleteAccessory.mockResolvedValue(undefined)
    await renderPage()
    const row = (await screen.findByText('Nóżka')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Usuń' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/Pozycję można przywrócić w koszu/)).toBeInTheDocument()
    const confirm = within(dialog).getByRole('button', { name: 'Usuń' })
    await userEvent.type(within(dialog).getByRole('textbox'), 'Wycofaj')
    expect(confirm).toBeDisabled()
    await userEvent.clear(within(dialog).getByRole('textbox'))
    await userEvent.type(within(dialog).getByRole('textbox'), 'Usuń')
    await userEvent.click(confirm)
    expect(api.deleteAccessory).toHaveBeenCalledWith('n')
    await waitFor(() => expect(screen.queryByText('Nóżka')).toBeNull())
  })

  test('shows load error', async () => {
    api.listAccessories.mockRejectedValue(new Error('boom'))
    render(<AccessoriesPage />)
    expect(await screen.findByText('Nie udało się wczytać akcesoriów. Spróbuj ponownie.')).toBeInTheDocument()
  })

  test('shows empty state', async () => {
    await renderPage([])
    expect(await screen.findByText('Brak akcesoriów')).toBeInTheDocument()
  })
  test('prefills default VAT when adding', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj akcesorium' }))
    expect(await screen.findByDisplayValue('23')).toBe(screen.getByLabelText('Stawka VAT (%)'))
  })

  test('the gross price is the main price, with net and VAT beneath it', async () => {
    await renderPage([{ id: 'x', name: 'Zawias X', price: 12.5, vat_rate: 23, is_active: true }])
    const row = (await screen.findByText('Zawias X')).closest('tr')!
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Nazwa', 'Typ', 'Cena brutto', 'Status', ''])
    expect(within(row).getByText(normalized('15,38 zł', 'SPAN'))).toHaveClass('font-semibold')
    expect(within(row).getByText(normalized('netto 12,50 zł · VAT 23%', 'SPAN'))).toBeInTheDocument()
  })

  test('the net price field shows its gross live, with the VAT typed in the form', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj akcesorium' }))
    const vat = await screen.findByDisplayValue('23')
    expect(screen.queryByText(/^= /)).toBeNull()
    await userEvent.type(screen.getByLabelText('Cena netto (zł)'), '12,50')
    expect(screen.getByText('= 15,38 zł brutto')).toBeInTheDocument()
    await userEvent.clear(vat)
    await userEvent.type(vat, '8')
    expect(screen.getByText('= 13,50 zł brutto')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Cena netto (zł)'), 'x')
    expect(screen.queryByText(/^= /)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Anuluj' }))

    await userEvent.click(within(screen.getByText('Nóżka').closest('tr')!).getByRole('button', { name: 'Edytuj' }))
    expect(screen.getByText('= 4,92 zł brutto')).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('Stawka VAT (%)'))
    await userEvent.type(screen.getByLabelText('Stawka VAT (%)'), '8')
    expect(screen.getByText('= 4,32 zł brutto')).toBeInTheDocument()
  })

  test('rejects invalid VAT', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj akcesorium' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Zawias C')
    await userEvent.type(screen.getByLabelText('Cena netto (zł)'), '10')
    const vat = await screen.findByLabelText('Stawka VAT (%)')
    await userEvent.clear(vat)
    await userEvent.type(vat, '101')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByText('Podaj stawkę od 0 do 100')).toBeInTheDocument()
    expect(api.createAccessory).not.toHaveBeenCalled()
  })
  test('action buttons of inactive rows are not greyed out', async () => {
    await renderPage()
    const row = (await screen.findByText('Stary uchwyt')).closest('tr')!
    const restore = within(row).getByRole('button', { name: 'Przywróć' })
    expect(restore.closest('[class*="opacity"]')).toBeNull()
    expect(screen.getByText('Stary uchwyt').closest('[class*="opacity"]')).not.toBeNull()
  })

  test('a price change is added with its start date and a planned change is shown', async () => {
    prices.addPrice.mockResolvedValue({ id: 'e2', item_id: 'n', price: 5.5, valid_from: '2099-01-01', is_active: true })
    await renderPage()
    const row = (await screen.findByText('Nóżka')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Zmień cenę' }))
    const date = screen.getByLabelText('Obowiązuje od')
    expect(date).toHaveValue(new Date().toLocaleDateString('sv-SE'))
    await userEvent.type(screen.getByLabelText('Nowa cena netto (zł)'), 'abc')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz cenę' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Podaj poprawną cenę (np. 12,50)')
    await userEvent.clear(screen.getByLabelText('Nowa cena netto (zł)'))
    await userEvent.type(screen.getByLabelText('Nowa cena netto (zł)'), '5,50')
    expect(screen.getByText('= 6,77 zł brutto')).toBeInTheDocument()
    await userEvent.clear(date)
    await userEvent.type(date, '2099-01-01')
    prices.listPrices.mockResolvedValue([
      { id: 'e1', item_id: 'n', price: 4, valid_from: '2000-01-01', is_active: true },
      { id: 'e2', item_id: 'n', price: 5.5, valid_from: '2099-01-01', is_active: true },
    ])
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz cenę' }))
    expect(prices.addPrice).toHaveBeenCalledWith('accessories', 'n', 5.5, '2099-01-01')
    expect(await screen.findByText('od 01.01.2099: 6,77 zł brutto (netto 5,50 zł)')).toBeInTheDocument()
    expect(screen.queryByLabelText('Nowa cena netto (zł)')).toBeNull()
  })

  test('price history labels entries automatically; only a planned price can be called off', async () => {
    prices.listPrices.mockResolvedValue([
      { id: 'e1', item_id: 'n', price: 4, valid_from: '2000-01-01', is_active: true },
      { id: 'e2', item_id: 'n', price: 3, valid_from: '2025-01-01', is_active: false },
      { id: 'e3', item_id: 'n', price: 5, valid_from: '2025-03-01', is_active: true },
      { id: 'e4', item_id: 'n', price: 6, valid_from: '2099-01-01', is_active: true },
    ])
    prices.setPriceActive.mockResolvedValue({})
    await renderPage()
    const row = (await screen.findByText('Nóżka')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Historia cen' }))
    const history = screen.getByRole('table', { name: 'Historia cen: Nóżka' })
    const rows = within(history).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell')[2].textContent)).toEqual([
      'Zaplanowana',
      'Obowiązuje dziś',
      'Zastąpiona',
      'Archiwalna · do 28.02.2025',
    ])
    expect(within(rows[0]).getAllByRole('cell')[1].textContent?.replace(/\s/g, ' ')).toBe('7,38 złnetto 6,00 zł')
    expect(within(history).getAllByRole('button')).toHaveLength(1)
    await userEvent.click(within(rows[0]).getByRole('button', { name: 'Odwołaj' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Odwołaj')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Odwołaj' }))
    expect(prices.setPriceActive).toHaveBeenCalledWith('accessories', 'e4', false)
    await userEvent.click(within(row).getByRole('button', { name: 'Ukryj historię cen' }))
    expect(screen.queryByRole('table', { name: 'Historia cen: Nóżka' })).toBeNull()
  })

  test('each accessory shows its type, the list filters by type and editing can change it', async () => {
    api.updateAccessory.mockImplementation(async (id, patch) => ({ ...nozka, ...patch, id }))
    await renderPage()
    const row = (await screen.findByText('Nóżka')).closest('tr')!
    expect(await within(row).findByText('Nogi')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Filtruj po typie'), 'Zawias')
    expect(rowNames()).toEqual(['Zawias Blum B'])
    await userEvent.selectOptions(screen.getByLabelText('Filtruj po typie'), '')
    await userEvent.click(within(screen.getByText('Nóżka').closest('tr')!).getByRole('button', { name: 'Edytuj' }))
    expect(screen.getByLabelText('Typ')).toHaveValue('t-legs')
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Uchwyt')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(api.updateAccessory).toHaveBeenCalledWith('n', { name: 'Nóżka', vat_rate: 23, type_id: 't-handle', assembly_minutes: 0 })
  })

  test('adding waits for the accessory types, and a failed type load is reported', async () => {
    let resolve: (v: unknown) => void = () => {}
    types.listAccessoryTypes.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await renderPage()
    expect(screen.getByRole('button', { name: 'Dodaj akcesorium' })).toBeDisabled()
    resolve([{ id: 't-hinge', code: null, name: 'Zawias' }])
    await waitFor(() => expect(screen.getByRole('button', { name: 'Dodaj akcesorium' })).toBeEnabled())
  })

  test('a failed type load blocks adding and says so', async () => {
    types.listAccessoryTypes.mockRejectedValueOnce(new Error('x'))
    await renderPage()
    expect(await screen.findByText('Nie udało się wczytać typów akcesoriów. Odśwież stronę.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dodaj akcesorium' })).toBeDisabled()
  })

  test('pages the list with a configurable page size', async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ ...zawias, id: `a${i}`, name: `Akcesorium ${String(i).padStart(2, '0')}` }))
    await renderPage(many)
    await waitFor(() => expect(rowNames()).toHaveLength(100))
    expect(screen.getByText('Strona 1 z 2')).toBeInTheDocument()
    expect(screen.getByText('Pozycje 1–100 z 120')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Następna' }))
    expect(rowNames()).toHaveLength(20)
    expect(screen.getByRole('button', { name: 'Następna' })).toBeDisabled()
    const size = screen.getByLabelText('Na stronie')
    await userEvent.clear(size)
    await userEvent.type(size, '25')
    expect(rowNames()).toHaveLength(25)
    expect(screen.getByText('Strona 1 z 5')).toBeInTheDocument()
    expect(localStorage.getItem('accessories.pageSize')).toBe('25')
    await userEvent.click(screen.getByRole('button', { name: 'Następna' }))
    await userEvent.type(screen.getByPlaceholderText('Szukaj po nazwie'), '5')
    expect(screen.getByText(/^Strona 1 z /)).toBeInTheDocument()
  })
})
