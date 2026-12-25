import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { CabinetModel } from '../../src/admin/cabinets/model/cabinetModel'

const cabinetsApi = vi.hoisted(() => ({
  listCabinets: vi.fn(),
  createCabinet: vi.fn(),
  setCabinetActive: vi.fn(),
  deleteCabinet: vi.fn(),
  updateCabinetLabels: vi.fn(),
}))
const drawersApi = vi.hoisted(() => ({ listDrawers: vi.fn() }))
const accessoriesApi = vi.hoisted(() => ({ listAccessories: vi.fn() }))
const platesApi = vi.hoisted(() => ({ listPlateCategories: vi.fn() }))
vi.mock('../../src/admin/plates/api', () => platesApi)
vi.mock('../../src/admin/cabinets/api', () => cabinetsApi)
vi.mock('../../src/admin/drawers/api', () => drawersApi)
vi.mock('../../src/admin/accessories/api', () => accessoriesApi)
vi.mock('../../src/admin/cabinets/preview/CabinetPreview', () => ({
  default: ({ model, label, plate, cabinet }: { model: CabinetModel; label: string; plate?: { name: string } | null; cabinet?: { accessories: unknown[] } }) => (
    <div data-testid="preview" aria-label={label} data-plate={plate?.name ?? ''} data-accessories={cabinet ? cabinet.accessories.length : ''}>
      {`${model.height_mm}: ${model.zones.map((z) => `${z.kind} ${Math.round(z.height)}`).join(', ')}`}
      {model.warnings.map((w) => ` ${w}`)}
    </div>
  ),
}))

const { default: CabinetsPage } = await import('../../src/admin/cabinets/CabinetsPage')
const { materialSummary } = await import('../../src/admin/cabinets/model/materialSummary')
const { buildCabinetModel } = await import('../../src/admin/cabinets/model/cabinetModel')
const { cabinetSpec } = await import('../../src/admin/cabinets/cabinetLib')

const hinge = { accessory_id: 'a1', name: 'Zawias', price: 12, quantity: 2 }
const legs = { accessory_id: 'a3', name: 'Nóżka', price: 4, quantity: 4 }
const runner = { accessory_id: 'a2', name: 'Prowadnica', price: 140, quantity: 1 }
const lowDrawer = { id: 'd1', name: 'Niska Blum', back_height_mm: 84, is_active: true, accessories: [runner] }
const highDrawer = { id: 'd2', name: 'Wysoka Blum', back_height_mm: 199, is_active: true, accessories: [runner] }
const oldDrawer = { id: 'd3', name: 'Stara szuflada', back_height_mm: 84, is_active: false, accessories: [] }

const section = (d: typeof lowDrawer) => ({ kind: 'drawer' as const, drawer_id: d.id, drawer_name: d.name, back_height_mm: d.back_height_mm, accessories: d.accessories })
const d60 = {
  id: 'c1',
  name: 'D60 szuflada + drzwi',
  cabinet_type: 'lower' as const,
  width_mm: 600,
  depth_mm: 510,
  assembly_minutes: 15,
  height_mm: null,
  is_active: true,
  listed: true,
  sections: [section(lowDrawer), { kind: 'door' as const, leaf_count: 1 as const, items: [{ kind: 'shelf' as const, shelf_count: 1 }] }],
  accessories: [hinge, legs],
}
const old = {
  ...d60,
  id: 'c2',
  name: 'Stara szafka',
  is_active: false,
  sections: [section(oldDrawer), { kind: 'door' as const, leaf_count: 1 as const, items: [] }],
  accessories: [{ accessory_id: 'a9', name: 'Wycofany zawias', price: 5, quantity: 2 }, hinge],
}

const rowOf = (name: string) => screen.getByText(name).closest('tr')!

const quoteOnly = { ...d60, id: 'c7', name: 'Tylko w wycenie', listed: false }

async function renderPage(rows = [d60, old, quoteOnly]) {
  cabinetsApi.listCabinets.mockResolvedValue(rows)
  render(<CabinetsPage />)
  await screen.findByText('D60 szuflada + drzwi')
}

describe('CabinetsPage', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    drawersApi.listDrawers.mockResolvedValue([lowDrawer, highDrawer, oldDrawer])
    platesApi.listPlateCategories.mockResolvedValue([
      { id: 'p0', name: 'Stara płyta', price: 50, vat_rate: 23, is_active: false },
      { id: 'p1', name: 'Płyta biała', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 },
      { id: 'p2', name: 'Płyta dąb', price: 110, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 },
      { id: 'f1', name: 'Front: akryl mat', price: 350, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 1300, kind: 'front' },
      { id: 'h1', name: 'HDF 3 mm', price: 12, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'hdf' },
    ])
    accessoriesApi.listAccessories.mockResolvedValue([
      { id: 'a1', name: 'Zawias', price: 12, vat_rate: 23, is_active: true, type_id: 't1', type_name: 'Zawiasy', type_code: null },
      { id: 'a9', name: 'Wycofany zawias', price: 5, vat_rate: 23, is_active: false, type_id: 't1', type_name: 'Zawiasy', type_code: null },
      { id: 'a3', name: 'Nóżka', price: 4, vat_rate: 23, is_active: true, type_id: 't2', type_name: 'Nogi', type_code: 'legs' },
      { id: 'a4', name: 'Nóżka chrom', price: 9, vat_rate: 23, is_active: true, type_id: 't2', type_name: 'Nogi', type_code: 'legs' },
      { id: 'a8', name: 'Stara nóżka', price: 3, vat_rate: 23, is_active: false, type_id: 't2', type_name: 'Nogi', type_code: 'legs' },
      { id: 'a5', name: 'Zawieszka', price: 6, vat_rate: 23, is_active: true, type_id: 't3', type_name: 'Zawieszki', type_code: 'hanger' },
    ])
  })

  test('lists cabinets with type, size, layout, accessory cost and the material they need; inactive at the end', async () => {
    await renderPage()
    expect(screen.getByRole('heading', { name: 'Słownik szafek' })).toBeInTheDocument()
    const row = rowOf('D60 szuflada + drzwi')
    expect(within(row).getByText('Dolna')).toBeInTheDocument()
    expect(within(row).getByText('600 × 510')).toBeInTheDocument()
    expect(within(row).getByText('Niska Blum, drzwi (1 półka)')).toBeInTheDocument()
    const m = materialSummary(buildCabinetModel(cabinetSpec(d60), 720))
    const n = (v: number) => v.toFixed(2).replace('.', ',')
    const cost = () => within(rowOf('D60 szuflada + drzwi')).getByTestId('cabinet-cost').textContent!.replace(/\s/g, ' ')
    expect(screen.getByRole('columnheader', { name: 'Akcesoria i materiał' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Płyta do podglądu kosztów')).toBeNull()
    expect(cost()).toBe(`akcesoria 221,40 zł brutto netto 180,00 złkorpus ${n(m.carcass_m2)} m² · plecy ${n(m.back_m2)} m² · fronty ${n(m.front_m2)} m²${m.cut_count} formatek · okleina ${n(m.banding_m)} mb`)
    expect(rowOf('Stara szafka')).toHaveAttribute('data-inactive', 'true')
    expect(screen.getAllByRole('row').at(-1)).toBe(rowOf('Stara szafka'))
    await userEvent.click(screen.getByLabelText('Ukryj wycofane'))
    expect(screen.queryByText('Stara szafka')).toBeNull()
  })

  test('the list can be narrowed to one cabinet type', async () => {
    await renderPage([d60, { ...d60, id: 'c8', name: 'G60 górna', cabinet_type: 'upper', depth_mm: 350 }])
    const types = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[1].textContent)
    expect(new Set(types()).size).toBeGreaterThan(1)
    await userEvent.selectOptions(screen.getByLabelText('Filtruj po typie'), 'Górna')
    expect(new Set(types())).toEqual(new Set(['Górna']))
    await userEvent.selectOptions(screen.getByLabelText('Filtruj po typie'), 'Wszystkie typy')
    expect(new Set(types()).size).toBeGreaterThan(1)
  })

  test('builds a cabinet layout from the top with move, duplicate and remove, with a live preview', async () => {
    cabinetsApi.createCabinet.mockResolvedValue({ ...d60, id: 'c9', name: 'Słupek 60' })
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    expect(screen.getByTestId('preview')).toHaveTextContent('720: door 720')

    await userEvent.type(screen.getByLabelText('Nazwa'), 'Słupek 60')
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Słupek')
    await userEvent.clear(screen.getByLabelText('Głębokość (mm)'))
    await userEvent.type(screen.getByLabelText('Głębokość (mm)'), '560')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę' }))
    const drawerPicker = screen.getByLabelText('Szuflada w elemencie 2')
    expect(within(drawerPicker).queryByRole('option', { name: 'Stara szuflada' })).toBeNull()
    await userEvent.selectOptions(drawerPicker, 'Wysoka Blum')
    await userEvent.click(screen.getByRole('button', { name: 'Duplikuj element 2' }))
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj drzwi z półkami' }))
    await userEvent.selectOptions(screen.getByLabelText('Skrzydła w elemencie 4'), '2')
    expect(screen.queryByLabelText('Wysokość (mm)')).toBeNull()
    await userEvent.clear(screen.getByLabelText('Półki w pozycji 1.1'))
    await userEvent.type(screen.getByLabelText('Półki w pozycji 1.1'), '3')
    await userEvent.click(screen.getByRole('button', { name: 'Przesuń w dół element 1' }))
    await userEvent.click(screen.getByRole('button', { name: 'Przesuń w górę element 2' }))

    expect(screen.getByTestId('preview')).toHaveTextContent('2100: door 770, drawer 280, drawer 280, door 770')

    await userEvent.click(screen.getByRole('button', { name: 'Dodaj akcesorium' }))
    const picker = screen.getByLabelText('Akcesorium 1')
    expect(picker).toBeDisabled()
    expect(within(screen.getByLabelText('Typ akcesorium 1')).getAllByRole('option').map((o) => o.textContent)).toEqual(['— typ —', 'Zawiasy'])
    await userEvent.selectOptions(screen.getByLabelText('Typ akcesorium 1'), 'Zawiasy')
    expect(within(picker).getAllByRole('option').map((o) => o.textContent)).toEqual(['— wybierz —', 'Zawias'])
    expect(within(picker).queryByRole('option', { name: 'Wycofany zawias' })).toBeNull()
    expect(within(picker).queryByRole('option', { name: 'Nóżka' })).toBeNull()
    expect(within(picker).queryByRole('option', { name: 'Zawieszka' })).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Nogi'), 'Nóżka chrom')
    await userEvent.selectOptions(screen.getByLabelText('Liczba nóg'), '2')
    await userEvent.selectOptions(picker, 'Zawias')
    await userEvent.clear(screen.getByLabelText('Ilość 1'))
    await userEvent.type(screen.getByLabelText('Ilość 1'), '6')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))

    expect(cabinetsApi.createCabinet).toHaveBeenCalledWith({
      name: 'Słupek 60',
      cabinet_type: 'tall',
      width_mm: 600,
      depth_mm: 560,
      sections: [
        { kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 3 }] },
        { kind: 'drawer', drawer_id: 'd2' },
        { kind: 'drawer', drawer_id: 'd2' },
        { kind: 'door', leaf_count: 2, items: [{ kind: 'shelf', shelf_count: 1 }] },
      ],
      accessories: [{ accessory_id: 'a1', quantity: 6 }, { accessory_id: 'a4', quantity: 2 }],
      edge_banding: {},
      labels: [],
      assembly_minutes: 15,
      sink: false,
      listed: true,
    })
    expect(await screen.findByText('Słupek 60')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Zapisz' })).toBeNull()
  })

  test('a cabinet has an assembly time, 15 minutes by default, kept when duplicating', async () => {
    cabinetsApi.createCabinet.mockImplementation(async (c) => ({ ...d60, ...c, id: 'c9', name: 'Zlewowa' }))
    await renderPage([d60, { ...d60, id: 'c10', name: 'Wysoka', assembly_minutes: 40 }])
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    expect(screen.getByLabelText('Czas skręcania (min)')).toHaveValue('15')
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Zlewowa')
    await userEvent.clear(screen.getByLabelText('Czas skręcania (min)'))
    await userEvent.type(screen.getByLabelText('Czas skręcania (min)'), '0')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Czas skręcania musi być liczbą od 1 do 1440 minut')
    expect(cabinetsApi.createCabinet).not.toHaveBeenCalled()
    await userEvent.clear(screen.getByLabelText('Czas skręcania (min)'))
    await userEvent.type(screen.getByLabelText('Czas skręcania (min)'), '25')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenCalledWith(expect.objectContaining({ assembly_minutes: 25 }))
    expect(await screen.findByText('25 min')).toBeInTheDocument()

    await userEvent.click(within(rowOf('Wysoka')).getByRole('button', { name: 'Duplikuj' }))
    expect(screen.getByLabelText('Czas skręcania (min)')).toHaveValue('40')
  })

  test('removing and validating sections', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Podaj nazwę')
    await userEvent.type(screen.getByLabelText('Nazwa'), 'X')
    await userEvent.clear(screen.getByLabelText('Szerokość (mm)'))
    await userEvent.type(screen.getByLabelText('Szerokość (mm)'), '90')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Szerokość musi być liczbą od 150 do 1200 mm')
    expect(screen.getByText('Podaj wymiary, aby zobaczyć podgląd')).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('Szerokość (mm)'))
    await userEvent.type(screen.getByLabelText('Szerokość (mm)'), '600')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę' }))
    expect(screen.getByTestId('preview')).toHaveTextContent('720: door 720')
    expect(screen.getByText('Wybierz szufladę, aby pokazać ją w podglądzie.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Wybierz szufladę w elemencie 2')
    await userEvent.click(screen.getByRole('button', { name: 'Usuń element 2' }))
    await userEvent.click(screen.getByRole('button', { name: 'Usuń element 1' }))
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Dodaj co najmniej jeden element')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj drzwi z półkami' }))
    expect(cabinetsApi.createCabinet).not.toHaveBeenCalled()
  })

  test('a drawer can be placed behind the door, between shelves', async () => {
    cabinetsApi.createCabinet.mockResolvedValue({ ...d60, id: 'c9', name: 'Za drzwiami' })
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Za drzwiami')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę za drzwiami do elementu 1' }))
    await userEvent.selectOptions(screen.getByLabelText('Szuflada w pozycji 1.2'), 'Niska Blum')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj półki do elementu 1' }))
    await userEvent.click(screen.getByRole('button', { name: 'Przesuń w górę pozycję 1.2' }))
    await userEvent.clear(screen.getByLabelText('Półki w pozycji 1.3'))
    await userEvent.type(screen.getByLabelText('Półki w pozycji 1.3'), '2')
    await userEvent.click(screen.getByRole('button', { name: 'Duplikuj pozycję 1.2' }))
    await userEvent.click(screen.getByRole('button', { name: 'Usuń pozycję 1.3' }))
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenCalledWith(
      expect.objectContaining({
        sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', drawer_id: 'd1' }, { kind: 'shelf', shelf_count: 1 }, { kind: 'shelf', shelf_count: 2 }] }],
      }),
    )
  })

  test('wooden box drawers get a front of their own but are not offered behind a door', async () => {
    const wooden = { id: 'd4', name: 'Skrzynkowa Tandem', kind: 'wooden', slide: 'tandem', back_height_mm: 199, is_active: true, accessories: [] }
    drawersApi.listDrawers.mockResolvedValue([lowDrawer, highDrawer, wooden])
    cabinetsApi.createCabinet.mockResolvedValue({ ...d60, id: 'c9', name: 'Skrzynkowe' })
    await renderPage()
    const options = (label: string) => within(screen.getByLabelText(label)).getAllByRole('option').map((o) => o.textContent)
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Skrzynkowe')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę' }))
    expect(options('Szuflada w elemencie 2')).toEqual(['— wybierz szufladę —', 'Niska Blum', 'Skrzynkowa Tandem', 'Wysoka Blum'])
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę za drzwiami do elementu 1' }))
    expect(options('Szuflada w pozycji 1.2')).toEqual(['— wybierz szufladę —', 'Niska Blum', 'Wysoka Blum'])
    await userEvent.click(screen.getByRole('button', { name: 'Usuń pozycję 1.2' }))
    await userEvent.selectOptions(screen.getByLabelText('Szuflada w elemencie 2'), 'Skrzynkowa Tandem')
    expect(screen.getByLabelText('Bok skrzynki — góra / dół (długość)')).toHaveValue('2')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenCalledWith(expect.objectContaining({ sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }] }, { kind: 'drawer', drawer_id: 'd4' }] }))
  })

  test('a drawer with a front of its own can have the front height set, 60 to 1200 mm: previewed, listed, saved and kept when duplicating', async () => {
    cabinetsApi.createCabinet.mockImplementation(async (c) => ({ ...d60, id: `new-${c.name}`, name: c.name }))
    const stack = { ...d60, id: 'c11', name: 'Trzy szuflady', sections: [{ ...section(lowDrawer), front_height_mm: 140 }, { ...section(highDrawer), front_height_mm: 284 }, section(highDrawer)] }
    await renderPage([d60, stack])
    expect(within(rowOf('Trzy szuflady')).getByText('Niska Blum (front 140), Wysoka Blum (front 284), Wysoka Blum')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Z frontem')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę' }))
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę za drzwiami do elementu 1' }))
    expect(screen.getAllByLabelText(/Wysokość frontu/)).toHaveLength(1)
    const field = screen.getByLabelText('Wysokość frontu (mm) w elemencie 2')
    expect(field).toHaveValue('')
    expect(field).toHaveAttribute('placeholder', 'auto')
    expect(field).toHaveAccessibleDescription('Puste = z wysokości szuflady.')
    await userEvent.click(screen.getByRole('button', { name: 'Usuń pozycję 1.2' }))
    await userEvent.selectOptions(screen.getByLabelText('Szuflada w elemencie 2'), 'Niska Blum')
    expect(screen.getByTestId('preview')).toHaveTextContent('720: door 580, drawer 140')
    await userEvent.type(field, '296')
    expect(screen.getByTestId('preview')).toHaveTextContent('720: door 420, drawer 300')

    for (const wrong of ['59', '1201', '12,5', 'x']) {
      await userEvent.clear(field)
      await userEvent.type(field, wrong)
      await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
      expect(screen.getByRole('alert'), wrong).toHaveTextContent('Wysokość frontu w elemencie 2 musi być od 60 do 1200 mm')
    }
    expect(cabinetsApi.createCabinet).not.toHaveBeenCalled()
    await userEvent.clear(field)
    await userEvent.type(field, '300')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenLastCalledWith(
      expect.objectContaining({ sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }] }, { kind: 'drawer', drawer_id: 'd1', front_height_mm: 300 }] }),
    )

    await userEvent.click(within(rowOf('Trzy szuflady')).getByRole('button', { name: 'Duplikuj' }))
    expect([1, 2, 3].map((n) => (screen.getByLabelText(`Wysokość frontu (mm) w elemencie ${n}`) as HTMLInputElement).value)).toEqual(['140', '284', ''])
    expect(screen.getByTestId('preview')).toHaveTextContent('720: drawer 146, drawer 291, drawer 283')
    await userEvent.click(screen.getByRole('button', { name: 'Duplikuj element 2' }))
    expect(screen.getByLabelText('Wysokość frontu (mm) w elemencie 3')).toHaveValue('284')
    await userEvent.click(screen.getByRole('button', { name: 'Usuń element 4' }))
    expect(screen.getByTestId('preview')).toHaveTextContent('720: drawer 144, drawer 288, drawer 288')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenLastCalledWith(
      expect.objectContaining({
        name: 'Trzy szuflady (kopia)',
        sections: [{ kind: 'drawer', drawer_id: 'd1', front_height_mm: 140 }, { kind: 'drawer', drawer_id: 'd2', front_height_mm: 284 }, { kind: 'drawer', drawer_id: 'd2', front_height_mm: 284 }],
      }),
    )
  })

  test('drawers behind doors are validated', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'X')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę za drzwiami do elementu 1' }))
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Wybierz szufladę w pozycji 1.2')
    await userEvent.clear(screen.getByLabelText('Półki w pozycji 1.1'))
    await userEvent.type(screen.getByLabelText('Półki w pozycji 1.1'), '0')
    await userEvent.selectOptions(screen.getByLabelText('Szuflada w pozycji 1.2'), 'Niska Blum')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Liczba półek w pozycji 1.1 musi być od 1 do 10')
  })

  test('upper cabinets may have drawers, also behind the door', async () => {
    type Saved = { kind: string; drawer_id?: string; items?: Saved[] }
    const stored = (s: Saved): Saved =>
      s.drawer_id ? section([lowDrawer, highDrawer].find((d) => d.id === s.drawer_id)!) : { ...s, ...(s.items ? { items: s.items.map(stored) } : {}) }
    cabinetsApi.createCabinet.mockImplementation(async (c) => ({ ...d60, ...c, id: 'c9', sections: c.sections.map(stored) }))
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Górna z szufladą')
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Górna')
    expect(screen.getByLabelText('Głębokość (mm)')).toHaveValue('350')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę' }))
    await userEvent.selectOptions(screen.getByLabelText('Szuflada w elemencie 2'), 'Niska Blum')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę za drzwiami do elementu 1' }))
    await userEvent.selectOptions(screen.getByLabelText('Szuflada w pozycji 1.2'), 'Niska Blum')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenCalledWith(
      expect.objectContaining({
        cabinet_type: 'upper',
        sections: [
          { kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }, { kind: 'drawer', drawer_id: 'd1' }] },
          { kind: 'drawer', drawer_id: 'd1' },
        ],
      }),
    )
  })

  test('an appliance niche takes the default height and front of its appliance, both changeable', async () => {
    cabinetsApi.createCabinet.mockImplementation(async (c) => ({ ...d60, ...c, id: 'c9' }))
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Słupek z piekarnikiem')
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Słupek')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj niszę AGD' }))
    expect(screen.getByLabelText('Urządzenie w elemencie 2')).toHaveDisplayValue('Piekarnik')
    expect(screen.getByLabelText('Wysokość niszy w elemencie 2')).toHaveValue('595')
    expect(screen.getByLabelText('Front w elemencie 2')).not.toBeChecked()
    await userEvent.selectOptions(screen.getByLabelText('Urządzenie w elemencie 2'), 'Lodówka do zabudowy')
    expect(screen.getByLabelText('Wysokość niszy w elemencie 2')).toHaveValue('1780')
    expect(screen.getByLabelText('Front w elemencie 2')).toBeChecked()
    await userEvent.clear(screen.getByLabelText('Wysokość niszy w elemencie 2'))
    await userEvent.type(screen.getByLabelText('Wysokość niszy w elemencie 2'), '50')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Wysokość niszy w elemencie 2 musi być od 100 do 2400 mm')
    await userEvent.clear(screen.getByLabelText('Wysokość niszy w elemencie 2'))
    await userEvent.type(screen.getByLabelText('Wysokość niszy w elemencie 2'), '1700')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenCalledWith(
      expect.objectContaining({
        cabinet_type: 'tall',
        sections: [expect.objectContaining({ kind: 'door' }), { kind: 'niche', appliance: 'fridge', niche_height_mm: 1700, has_front: true }],
      }),
    )
    expect(await screen.findByText(/nisza: lodówka do zabudowy 1700 mm z frontem/)).toBeInTheDocument()
  })

  test('functional labels are set when creating, shown in the list, filterable and changeable later', async () => {
    cabinetsApi.createCabinet.mockImplementation(async (c) => ({ ...d60, ...c, id: 'c9' }))
    cabinetsApi.updateCabinetLabels.mockImplementation(async (_id: string, labels: string[]) => ({ ...d60, id: 'c9', name: 'Zlewowa', labels }))
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Zlewowa')
    const labels = screen.getByRole('group', { name: 'Etykiety' })
    await userEvent.click(within(labels).getByRole('checkbox', { name: 'Zlew' }))
    await userEvent.click(within(labels).getByRole('checkbox', { name: 'Szuflady' }))
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenLastCalledWith(expect.objectContaining({ labels: ['Zlew', 'Szuflady'] }))
    expect(within(rowOf('Zlewowa')).getByText('Zlew')).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('Filtruj po etykiecie'), 'Zlew')
    expect(screen.queryByText('D60 szuflada + drzwi')).toBeNull()
    expect(screen.getByText('Zlewowa')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Filtruj po etykiecie'), '')

    await userEvent.click(within(rowOf('Zlewowa')).getByRole('button', { name: 'Etykiety' }))
    const dialog = screen.getByRole('dialog', { name: 'Etykiety: Zlewowa' })
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Szuflady' }))
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Narożna' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.updateCabinetLabels).toHaveBeenCalledWith('c9', ['Zlew', 'Narożna'])
    expect(within(rowOf('Zlewowa')).getByText('Narożna')).toBeInTheDocument()
    expect(within(rowOf('Zlewowa')).queryByText('Szuflady')).toBeNull()
  })

  test('warns when drawers leave too little room for doors', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    for (const n of [2, 3]) {
      await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę' }))
      await userEvent.selectOptions(screen.getByLabelText(`Szuflada w elemencie ${n}`), 'Wysoka Blum')
    }
    expect(screen.getByRole('status')).toHaveTextContent('Drzwi mają w podglądzie mniej niż 200 mm')
    for (const n of [4, 5, 6]) {
      await userEvent.click(screen.getByRole('button', { name: 'Dodaj szufladę' }))
      await userEvent.selectOptions(screen.getByLabelText(`Szuflada w elemencie ${n}`), 'Wysoka Blum')
    }
    expect(screen.getByRole('status')).toHaveTextContent('Szuflady nie mieszczą się w wysokości szafki')
  })

  test('a name already in the dictionary is flagged while typing, also for withdrawn cabinets', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), '  stara SZAFKA ')
    expect(screen.getByText('Taka nazwa już jest w słowniku')).toBeInTheDocument()
    expect(screen.getByLabelText('Nazwa')).toHaveAttribute('aria-invalid', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Szafka o tej nazwie już istnieje')
    expect(cabinetsApi.createCabinet).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('Nazwa'), '2')
    expect(screen.queryByText('Taka nazwa już jest w słowniku')).toBeNull()
  })

  test('a taken name keeps the form open with the error', async () => {
    cabinetsApi.createCabinet.mockRejectedValue(new Error('Szafka o tej nazwie już istnieje'))
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Nowa szafka')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Szafka o tej nazwie już istnieje')
    expect(screen.getByLabelText('Nazwa')).toHaveValue('Nowa szafka')
  })

  test('adding and duplicating wait for drawers and accessories; a load failure is shown', async () => {
    drawersApi.listDrawers.mockReturnValue(new Promise(() => {}))
    await renderPage()
    expect(screen.getByRole('button', { name: 'Dodaj szafkę' })).toBeDisabled()
    expect(within(rowOf('D60 szuflada + drzwi')).getByRole('button', { name: 'Duplikuj' })).toBeDisabled()
  })

  test('a failed drawer load is reported instead of silently emptying the form', async () => {
    drawersApi.listDrawers.mockRejectedValue(new Error('x'))
    await renderPage()
    expect(await screen.findByText('Nie udało się wczytać szuflad lub akcesoriów. Odśwież stronę.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dodaj szafkę' })).toBeDisabled()
  })

  test('duplicate copies the layout, skipping withdrawn drawers and accessories', async () => {
    await renderPage()
    await userEvent.click(within(rowOf('Stara szafka')).getByRole('button', { name: 'Duplikuj' }))
    expect(screen.getByLabelText('Nazwa')).toHaveValue('Stara szafka (kopia)')
    expect(screen.getByText('Pominięto wycofane: Stara szuflada, Wycofany zawias')).toBeInTheDocument()
    expect(screen.queryByLabelText('Szuflada w elemencie 1')).toBeNull()
    expect(screen.getByLabelText('Skrzydła w elemencie 1')).toHaveValue('1')
    expect(screen.queryByLabelText('Półki w pozycji 1.1')).toBeNull()
    expect(screen.getByLabelText('Akcesorium 1')).toHaveValue('a1')
    expect(screen.queryByLabelText('Akcesorium 2')).toBeNull()
    expect(screen.getByLabelText('Nogi')).toHaveValue('a3')
  })

  test('a copy keeps the leg count even when its legs were withdrawn', async () => {
    const withdrawnLegs = { accessory_id: 'a8', name: 'Stara nóżka', price: 3, quantity: 2 }
    await renderPage([{ ...d60, accessories: [hinge, withdrawnLegs] }])
    await userEvent.click(within(rowOf('D60 szuflada + drzwi')).getByRole('button', { name: 'Duplikuj' }))
    expect(screen.getByText('Pominięto wycofane: Stara nóżka')).toBeInTheDocument()
    expect(screen.getByLabelText('Nogi')).toHaveValue('a3')
    expect(screen.getByLabelText('Liczba nóg')).toHaveValue('2')
  })

  test('the type sits left of the name; lower and tall need 2 or 4 legs, upper and pawlacz one set of hangers, a topper neither', async () => {
    cabinetsApi.createCabinet.mockImplementation(async (c) => ({ ...d60, ...c, id: 'c9' }))
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    const type = screen.getByLabelText('Typ')
    expect(type.compareDocumentPosition(screen.getByLabelText('Nazwa')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(type).getAllByRole('option').map((o) => o.textContent)).toEqual(['Dolna', 'Górna', 'Słupek', 'Nadstawka', 'Pawlacz', 'Zmywarka'])
    await userEvent.type(screen.getByLabelText('Nazwa'), 'D40')

    const legsPicker = screen.getByLabelText('Nogi')
    expect(legsPicker).toHaveValue('a3')
    expect(within(legsPicker).getAllByRole('option').map((o) => o.textContent)).toEqual(['— wybierz —', 'Nóżka', 'Nóżka chrom'])
    expect(within(screen.getByLabelText('Liczba nóg')).getAllByRole('option').map((o) => o.textContent)).toEqual(['2', '4'])
    expect(screen.getByLabelText('Liczba nóg')).toHaveValue('4')
    expect(screen.queryByLabelText('Zawieszki')).toBeNull()
    await userEvent.selectOptions(legsPicker, '')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Wybierz nogi szafki')

    await userEvent.selectOptions(type, 'Górna')
    expect(screen.queryByLabelText('Nogi')).toBeNull()
    expect(screen.getByLabelText('Zawieszki')).toHaveValue('a5')
    expect(screen.getByText('× 1 komplet')).toBeInTheDocument()

    await userEvent.selectOptions(type, 'Pawlacz')
    expect(screen.queryByLabelText('Nogi')).toBeNull()
    expect(screen.getByLabelText('Zawieszki')).toHaveValue('a5')
    expect(screen.getByLabelText('Głębokość (mm)')).toHaveValue('560')

    await userEvent.selectOptions(type, 'Nadstawka')
    expect(screen.queryByLabelText('Nogi')).toBeNull()
    expect(screen.queryByLabelText('Zawieszki')).toBeNull()
    expect(screen.getByLabelText('Głębokość (mm)')).toHaveValue('350')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenLastCalledWith(expect.objectContaining({ cabinet_type: 'topper', accessories: [] }))
    expect(within(rowOf('D40')).getByText('Nadstawka')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'G40')
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Górna')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenLastCalledWith(expect.objectContaining({ cabinet_type: 'upper', accessories: [{ accessory_id: 'a5', quantity: 1 }] }))
  })

  test('cabinets kept only in quotes are not part of the dictionary', async () => {
    await renderPage()
    expect(screen.queryByText('Tylko w wycenie')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Tylko w wycenie')
    expect(screen.queryByText('Taka nazwa już jest w słowniku')).toBeNull()
  })

  test('preview of an existing cabinet expands under its row, with its accessories and no assumed board', async () => {
    await renderPage()
    await userEvent.click(within(rowOf('D60 szuflada + drzwi')).getByRole('button', { name: 'Podgląd' }))
    const preview = screen.getByLabelText('Podgląd: D60 szuflada + drzwi')
    expect(preview).toHaveTextContent('720: drawer 140, door 580')
    expect(preview).toHaveAttribute('data-plate', '')
    expect(preview).toHaveAttribute('data-accessories', '2')
    await userEvent.click(within(rowOf('D60 szuflada + drzwi')).getByRole('button', { name: 'Ukryj podgląd' }))
    expect(screen.queryByTestId('preview')).toBeNull()
    expect(within(rowOf('D60 szuflada + drzwi')).getByRole('button', { name: 'Podgląd' })).toHaveAttribute('aria-expanded', 'false')
  })

  test('withdrawing needs the typed word; delete errors are shown', async () => {
    cabinetsApi.setCabinetActive.mockResolvedValue({ ...d60, is_active: false })
    cabinetsApi.deleteCabinet.mockRejectedValue(new Error('Używa tego projekt „Kuchnia Nowak”'))
    await renderPage()
    await userEvent.click(within(rowOf('D60 szuflada + drzwi')).getByRole('button', { name: 'Wycofaj' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Wycofaj')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Wycofaj' }))
    expect(cabinetsApi.setCabinetActive).toHaveBeenCalledWith('c1', false)
    await userEvent.click(within(rowOf('Stara szafka')).getByRole('button', { name: 'Usuń' }))
    const del = screen.getByRole('dialog')
    expect(del).toHaveTextContent('Przenieść do kosza?')
    expect(del).toHaveTextContent('Pozycję można przywrócić w koszu.')
    await userEvent.type(within(del).getByRole('textbox'), 'Usuń')
    await userEvent.click(within(del).getByRole('button', { name: 'Usuń' }))
    expect(await screen.findByText('Używa tego projekt „Kuchnia Nowak”')).toBeInTheDocument()
  })

  test('the edges of each part are banded by the default rules and can be changed per cabinet', async () => {
    cabinetsApi.createCabinet.mockImplementation(async (c) => ({ ...d60, ...c, id: 'c9' }))
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'D60 okleiny')
    const okleiny = screen.getByRole('group', { name: 'Okleiny' })
    expect(within(okleiny).getByLabelText('Bok — przód / tył (wysokość)')).toHaveValue('1')
    expect(within(okleiny).getByLabelText('Bok — góra / dół (głębokość)')).toHaveValue('1')
    expect(within(okleiny).getByLabelText('Szpros — przód / tył (szerokość)')).toHaveValue('1')
    expect(within(okleiny).getByLabelText('Plecy — góra / dół (szerokość)')).toHaveValue('0')
    expect(within(okleiny).getByText('razem 4,72 mb')).toBeInTheDocument()
    await userEvent.selectOptions(within(okleiny).getByLabelText('Bok — góra / dół (głębokość)'), '2')
    expect(within(okleiny).getByText('razem 5,74 mb')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Górna')
    expect(within(okleiny).getByLabelText('Bok — góra / dół (głębokość)')).toHaveValue('2')
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Dolna')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenLastCalledWith(expect.objectContaining({ edge_banding: { bok: [1, 2] } }))

    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'G60')
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Górna')
    expect(within(screen.getByRole('group', { name: 'Okleiny' })).getByLabelText('Bok — góra / dół (głębokość)')).toHaveValue('2')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenLastCalledWith(expect.objectContaining({ edge_banding: {} }))
  })

  test('a lower cabinet can be created under a sink', async () => {
    cabinetsApi.createCabinet.mockImplementation(async (c) => ({ ...d60, ...c, id: 'c9' }))
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Zlewowa 80')
    await userEvent.click(screen.getByLabelText('Pod zlewozmywak'))
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenLastCalledWith(expect.objectContaining({ cabinet_type: 'lower', sink: true }))

    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'G80')
    await userEvent.click(screen.getByLabelText('Pod zlewozmywak'))
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Górna')
    expect(screen.queryByLabelText('Pod zlewozmywak')).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Dolna')
    expect(screen.getByLabelText('Pod zlewozmywak')).not.toBeChecked()
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Górna')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenLastCalledWith(expect.objectContaining({ cabinet_type: 'upper', sink: false }))
  })

  test('hung cabinets have a hanger setback of the top and bottom panels, 15 mm by default, validated 0 to 50 and kept when duplicating', async () => {
    cabinetsApi.createCabinet.mockImplementation(async (c) => ({ ...d60, ...c, id: 'c9' }))
    await renderPage([d60, { ...d60, id: 'c12', name: 'G60 zawieszka', cabinet_type: 'upper', depth_mm: 350, hanger_setback_mm: 22 }])
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    const label = 'Odsunięcie wieńców od tyłu (mm)'
    expect(screen.queryByLabelText(label)).toBeNull()
    await userEvent.type(screen.getByLabelText('Nazwa'), 'G70')
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Górna')
    expect(screen.getByLabelText(label)).toHaveValue('15')
    expect(screen.getByText('Miejsce na zawieszkę, zwykle 15–25 mm.')).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText(label))
    await userEvent.type(screen.getByLabelText(label), '51')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Odsunięcie wieńców musi być liczbą od 0 do 50 mm')
    expect(cabinetsApi.createCabinet).not.toHaveBeenCalled()
    await userEvent.clear(screen.getByLabelText(label))
    await userEvent.type(screen.getByLabelText(label), '25')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenLastCalledWith(expect.objectContaining({ cabinet_type: 'upper', hanger_setback_mm: 25 }))

    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'D70')
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Górna')
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Dolna')
    expect(screen.queryByLabelText(label)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet.mock.lastCall![0]).not.toHaveProperty('hanger_setback_mm')

    await userEvent.click(within(rowOf('G60 zawieszka')).getByRole('button', { name: 'Duplikuj' }))
    expect(screen.getByLabelText(label)).toHaveValue('22')
  })

  test('a dishwasher row explains that its front comes from the project instead of counting 0 panels', async () => {
    const dishwasher = { ...d60, id: 'z1', name: 'Zmywarka 60', cabinet_type: 'dishwasher', sections: [], accessories: [] }
    await renderPage([d60, dishwasher])
    const cost = within(rowOf('Zmywarka 60')).getByTestId('cabinet-cost').textContent!
    expect(cost).toContain('Front zmywarki — wymiar i płyta wynikają z projektu (płyta frontów).')
    expect(cost).not.toMatch(/formatek|korpus/)
  })

  test('a dishwasher is created without sections or legs', async () => {
    cabinetsApi.createCabinet.mockImplementation(async (c) => ({ ...d60, ...c, id: 'c9' }))
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Zmywarka 60')
    await userEvent.clear(screen.getByLabelText('Głębokość (mm)'))
    await userEvent.type(screen.getByLabelText('Głębokość (mm)'), '600')
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Zmywarka')
    expect(screen.queryByRole('group', { name: 'Układ od góry' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Dodaj szufladę' })).toBeNull()
    expect(screen.queryByRole('group', { name: /Akcesoria szafki/ })).toBeNull()
    expect(screen.queryByLabelText('Nogi')).toBeNull()
    expect(screen.queryByLabelText('Głębokość (mm)')).toBeNull()
    expect(screen.queryByLabelText('Pod zlewozmywak')).toBeNull()
    expect(screen.getByLabelText('Szerokość (mm)')).toBeInTheDocument()
    expect(screen.getByLabelText('Czas skręcania (min)')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Etykiety' })).toBeInTheDocument()
    expect(screen.getByTestId('preview')).toHaveTextContent('720: door 720')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenLastCalledWith(
      expect.objectContaining({ cabinet_type: 'dishwasher', depth_mm: 510, sections: [], accessories: [], sink: false }),
    )

    await userEvent.click(screen.getByRole('button', { name: 'Dodaj szafkę' }))
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Zmywarka 45')
    await userEvent.selectOptions(screen.getByLabelText('Bok — góra / dół (głębokość)'), '2')
    await userEvent.selectOptions(screen.getByLabelText('Typ'), 'Zmywarka')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(cabinetsApi.createCabinet).toHaveBeenLastCalledWith(expect.objectContaining({ cabinet_type: 'dishwasher', edge_banding: {} }))
  })

  test('the list marks sink cabinets', async () => {
    await renderPage([d60, { ...d60, id: 'c11', name: 'Zlewowa 80', sink: true }])
    expect(within(rowOf('Zlewowa 80')).getByText('zlew')).toBeInTheDocument()
    expect(within(rowOf('D60 szuflada + drzwi')).queryByText('zlew')).toBeNull()
  })

  test('pages the list with a configurable page size', async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ ...d60, id: `m${i}`, name: `Szafka ${String(i).padStart(2, '0')}` }))
    cabinetsApi.listCabinets.mockResolvedValue(many)
    render(<CabinetsPage />)
    await screen.findByText('Szafka 00')
    const bodyRows = () => screen.getAllByRole('row').length - 1
    expect(bodyRows()).toBe(100)
    expect(screen.getByText('Strona 1 z 2')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Następna' }))
    expect(bodyRows()).toBe(20)
    cabinetsApi.deleteCabinet.mockResolvedValue(undefined)
    await userEvent.click(within(rowOf('Szafka 99')).getByRole('button', { name: 'Usuń' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Usuń')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    expect(await screen.findByText('Strona 2 z 2')).toBeInTheDocument()
    expect(bodyRows()).toBe(19)
    const size = screen.getByLabelText('Na stronie')
    await userEvent.clear(size)
    await userEvent.type(size, '25')
    expect(bodyRows()).toBe(25)
    expect(screen.getByText('Strona 1 z 5')).toBeInTheDocument()
    expect(localStorage.getItem('cabinets.pageSize')).toBe('25')
    await userEvent.click(screen.getByRole('button', { name: 'Następna' }))
    await userEvent.type(screen.getByPlaceholderText('Szukaj po nazwie'), 'Szafka 11')
    expect(screen.getByText('Strona 1 z 1')).toBeInTheDocument()
  })
})
