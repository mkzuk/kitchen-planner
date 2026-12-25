import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const drawersApi = vi.hoisted(() => ({
  listDrawers: vi.fn(),
  createDrawer: vi.fn(),
  setDrawerActive: vi.fn(),
  deleteDrawer: vi.fn(),
  drawerAccessoriesCost: (d: { accessories: { price: number; quantity: number }[] }) =>
    d.accessories.reduce((sum, a) => sum + a.price * a.quantity, 0),
}))
const accessoriesApi = vi.hoisted(() => ({ listAccessories: vi.fn() }))
vi.mock('../../src/admin/drawers/api', () => drawersApi)
vi.mock('../../src/admin/accessories/api', () => accessoriesApi)

const { default: DrawersPage } = await import('../../src/admin/drawers/DrawersPage')

const runner = { accessory_id: 'a1', name: 'Prowadnica Blum 1', price: 140, quantity: 1 }
const low = { id: 'd1', name: 'Szuflada niska', back_height_mm: 84, is_active: true, accessories: [runner] }
const old = { id: 'd2', name: 'Stara szuflada', back_height_mm: 199, is_active: false, accessories: [] }

const normalized = (text: string) => (_: string, el: Element | null) =>
  el?.tagName === 'TD' && (el.textContent ?? '').replace(/\s/g, ' ') === text

async function renderPage(rows = [low, old]) {
  drawersApi.listDrawers.mockResolvedValue(rows)
  render(<DrawersPage />)
  await screen.findByRole('heading', { name: 'Słownik szuflad' })
}

describe('DrawersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    accessoriesApi.listAccessories.mockResolvedValue([
      { id: 'a1', name: 'Prowadnica Blum 1', price: 140, vat_rate: 23, is_active: true, type_id: 't1', type_name: 'Prowadnice' },
      { id: 'a2', name: 'Uchwyt', price: 12, vat_rate: 23, is_active: true, type_id: 't2', type_name: 'Uchwyty' },
      { id: 'a3', name: 'Wycofany zawias', price: 5, vat_rate: 23, is_active: false, type_id: 't3', type_name: 'Zawiasy' },
    ])
  })

  test('lists drawers with height, accessories and cost; inactive at the end', async () => {
    await renderPage()
    const row = (await screen.findByText('Szuflada niska')).closest('tr')!
    expect(within(row).getByText('M (84 mm)')).toBeInTheDocument()
    expect(within(row).getByText('Prowadnica Blum 1 × 1')).toBeInTheDocument()
    expect(within(row).getByText(normalized('172,20 zł netto 140,00 zł'))).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Koszt akcesoriów brutto' })).toBeInTheDocument()
    const inactive = screen.getByText('Stara szuflada').closest('tr')!
    expect(inactive).toHaveAttribute('data-inactive', 'true')
    expect(within(inactive).getByText('Wycofane')).toBeInTheDocument()
  })

  test('adds a drawer with accessories, offering only active ones', async () => {
    drawersApi.createDrawer.mockResolvedValue({ id: 'd3', name: 'Szuflada wysoka', back_height_mm: 199, is_active: true, accessories: [] })
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Szuflada wysoka')
    await userEvent.selectOptions(screen.getByLabelText('Wysokość'), 'D (199 mm)')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj akcesorium' }))
    const type = await screen.findByLabelText('Typ akcesorium 1')
    expect(within(type).getAllByRole('option').map((o) => o.textContent)).toEqual(['— typ —', 'Prowadnice', 'Uchwyty'])
    const picker = screen.getByLabelText('Akcesorium 1')
    expect(picker).toBeDisabled()
    await userEvent.selectOptions(type, 'Prowadnice')
    expect(within(picker).getAllByRole('option').map((o) => o.textContent)).toEqual(['— wybierz —', 'Prowadnica Blum 1'])
    await userEvent.selectOptions(picker, 'Prowadnica Blum 1')
    const qty = screen.getByLabelText('Ilość 1')
    await userEvent.clear(qty)
    await userEvent.type(qty, '2')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(drawersApi.createDrawer).toHaveBeenCalledWith({
      name: 'Szuflada wysoka',
      kind: 'box',
      back_height_mm: 199,
      accessories: [{ accessory_id: 'a1', quantity: 2 }],
    })
    expect(await screen.findByText('Szuflada wysoka')).toBeInTheDocument()
  })

  test('a wooden box drawer has a slide and a front size instead of a box height and is listed by its kind', async () => {
    const wooden = { id: 'd5', name: 'Skrzynkowa Tandem', kind: 'wooden', slide: 'tandem', back_height_mm: 199, is_active: true, accessories: [] }
    drawersApi.createDrawer.mockResolvedValue({ ...wooden, id: 'd6', name: 'Skrzynkowa kulkowa', slide: 'ball', back_height_mm: 84 })
    await renderPage([{ ...low, kind: 'box', slide: null }, wooden] as never)
    const options = (label: string) => within(screen.getByLabelText(label)).getAllByRole('option').map((o) => o.textContent)
    const woodenRow = (await screen.findByText('Skrzynkowa Tandem')).closest('tr')!
    expect(within(woodenRow).getByText('Skrzynkowa · Tandem · front wysoki')).toBeInTheDocument()
    expect(within(screen.getByText('Szuflada niska').closest('tr')!).getByText('M (84 mm)')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę' }))
    expect(options('Rodzaj')).toEqual(['BOX (metalowe boki)', 'Skrzynkowa (z płyty)'])
    expect(screen.getByLabelText('Rodzaj')).toHaveValue('box')
    expect(screen.queryByLabelText('Prowadnica')).toBeNull()
    expect(screen.queryByLabelText('Front')).toBeNull()
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Skrzynkowa kulkowa')
    await userEvent.selectOptions(screen.getByLabelText('Wysokość'), 'K (116 mm)')
    await userEvent.selectOptions(screen.getByLabelText('Rodzaj'), 'Skrzynkowa (z płyty)')
    expect(screen.queryByLabelText('Wysokość')).toBeNull()
    expect(options('Prowadnica')).toEqual(['Tandem', 'Movento', 'Kulkowa', 'Rolkowa'])
    expect(options('Front')).toEqual(['Niski', 'Wysoki'])
    expect(screen.getByLabelText('Front')).toHaveValue('199')
    await userEvent.selectOptions(screen.getByLabelText('Prowadnica'), 'Kulkowa')
    await userEvent.selectOptions(screen.getByLabelText('Front'), 'Niski')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(drawersApi.createDrawer).toHaveBeenCalledWith({ name: 'Skrzynkowa kulkowa', kind: 'wooden', slide: 'ball', back_height_mm: 84, accessories: [] })
    expect(await screen.findByText('Skrzynkowa · Kulkowa · front niski')).toBeInTheDocument()
    await userEvent.click(within(woodenRow).getByRole('button', { name: 'Duplikuj' }))
    expect(screen.getByLabelText('Rodzaj')).toHaveValue('wooden')
    expect(screen.getByLabelText('Prowadnica')).toHaveValue('tandem')
    expect(screen.getByLabelText('Front')).toHaveValue('199')
  })

  test('validates name, accessory choice, quantity and duplicates', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę' }))
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByText('Podaj nazwę')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Nazwa'), 'X')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj akcesorium' }))
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByText('Wybierz akcesorium')).toBeInTheDocument()
    await userEvent.selectOptions(await screen.findByLabelText('Typ akcesorium 1'), 'Uchwyty')
    await userEvent.selectOptions(screen.getByLabelText('Akcesorium 1'), 'Uchwyt')
    const qty = screen.getByLabelText('Ilość 1')
    await userEvent.clear(qty)
    await userEvent.type(qty, '0')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByText('Ilość musi być liczbą całkowitą ≥ 1')).toBeInTheDocument()
    await userEvent.clear(qty)
    await userEvent.type(qty, '1')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj akcesorium' }))
    await userEvent.selectOptions(screen.getByLabelText('Typ akcesorium 2'), 'Uchwyty')
    await userEvent.selectOptions(screen.getByLabelText('Akcesorium 2'), 'Uchwyt')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByText('To akcesorium jest już na liście')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Usuń wiersz 2' }))
    expect(screen.queryByLabelText('Akcesorium 2')).toBeNull()
    expect(drawersApi.createDrawer).not.toHaveBeenCalled()
  })

  test('duplicate prefills the form as a new drawer', async () => {
    drawersApi.createDrawer.mockResolvedValue({ ...low, id: 'd9', name: 'Szuflada niska (kopia)' })
    await renderPage()
    const row = (await screen.findByText('Szuflada niska')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Duplikuj' }))
    expect(screen.getByLabelText('Nazwa')).toHaveValue('Szuflada niska (kopia)')
    expect(screen.getByLabelText('Wysokość')).toHaveValue('84')
    await waitFor(() => expect(screen.getByLabelText('Akcesorium 1')).toHaveValue('a1'))
    expect(screen.getByLabelText('Typ akcesorium 1')).toHaveDisplayValue('Prowadnice')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(drawersApi.createDrawer).toHaveBeenCalledWith({
      name: 'Szuflada niska (kopia)',
      kind: 'box',
      back_height_mm: 84,
      accessories: [{ accessory_id: 'a1', quantity: 1 }],
    })
  })

  test('deactivate and delete require typing the word', async () => {
    drawersApi.setDrawerActive.mockResolvedValue({ ...low, is_active: false })
    drawersApi.deleteDrawer.mockResolvedValue(undefined)
    await renderPage()
    let row = (await screen.findByText('Szuflada niska')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Wycofaj' }))
    let dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Wycofaj')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Wycofaj' }))
    expect(drawersApi.setDrawerActive).toHaveBeenCalledWith('d1', false)
    row = (await screen.findByText('Szuflada niska')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Usuń' }))
    dialog = screen.getByRole('dialog')
    expect(screen.getByRole('dialog')).toHaveTextContent('Przenieść do kosza?')
    expect(screen.getByRole('dialog')).toHaveTextContent('Pozycję można przywrócić w koszu.')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Usuń')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    expect(drawersApi.deleteDrawer).toHaveBeenCalledWith('d1')
    await waitFor(() => expect(screen.queryByText('Szuflada niska')).toBeNull())
  })

  test('shows load error', async () => {
    drawersApi.listDrawers.mockRejectedValue(new Error('x'))
    render(<DrawersPage />)
    expect(await screen.findByText('Nie udało się wczytać szuflad. Spróbuj ponownie.')).toBeInTheDocument()
  })
  test('duplicate skips withdrawn accessories and says which', async () => {
    const withdrawn = { accessory_id: 'a3', name: 'Wycofany zawias', price: 5, quantity: 2 }
    drawersApi.createDrawer.mockResolvedValue({ ...low, id: 'd8', name: 'Szuflada niska (kopia)' })
    await renderPage([{ ...low, accessories: [runner, withdrawn] }])
    const row = (await screen.findByText('Szuflada niska')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Duplikuj' }))
    expect(await screen.findByText('Pominięto wycofane akcesoria: Wycofany zawias')).toBeInTheDocument()
    expect(screen.queryByLabelText('Akcesorium 2')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(drawersApi.createDrawer).toHaveBeenCalledWith({
      name: 'Szuflada niska (kopia)',
      kind: 'box',
      back_height_mm: 84,
      accessories: [{ accessory_id: 'a1', quantity: 1 }],
    })
  })
  test('action buttons of inactive rows are not greyed out', async () => {
    await renderPage()
    const row = (await screen.findByText('Stara szuflada')).closest('tr')!
    const restore = within(row).getByRole('button', { name: 'Przywróć' })
    expect(restore.closest('[class*="opacity"]')).toBeNull()
    expect(screen.getByText('Stara szuflada').closest('[class*="opacity"]')).not.toBeNull()
  })
})
