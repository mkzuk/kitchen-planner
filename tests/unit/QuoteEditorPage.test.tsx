import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const quotesApi = vi.hoisted(() => ({ getQuote: vi.fn(), saveQuote: vi.fn(), archiveQuote: vi.fn(), copyQuote: vi.fn(), completeQuote: vi.fn(), reopenQuote: vi.fn() }))
const refs = vi.hoisted(() => ({
  listCabinets: vi.fn(),
  createCabinet: vi.fn(),
  listDrawers: vi.fn(),
  listAccessories: vi.fn(),
  listPlateCategories: vi.fn(),
  listWorktopCategories: vi.fn(),
}))
const permission = vi.hoisted(() => ({ granted: true, denied: new Set<string>() }))
const permissionsApi = vi.hoisted(() => ({ fetchMyPermissions: vi.fn(), fetchEnabledModules: vi.fn() }))
vi.mock('../../src/permissions/api', () => permissionsApi)
vi.mock('../../src/admin/quotes/api', () => quotesApi)
vi.mock('../../src/permissions/usePermission', () => ({ usePermission: (key: string) => permission.granted && !permission.denied.has(key) }))
vi.mock('../../src/admin/cabinets/api', () => ({ listCabinets: refs.listCabinets, createCabinet: refs.createCabinet }))
vi.mock('../../src/admin/drawers/api', () => ({ listDrawers: refs.listDrawers }))
vi.mock('../../src/admin/accessories/api', () => ({ listAccessories: refs.listAccessories }))
const settings = vi.hoisted(() => ({ getFurnitureSettings: vi.fn() }))
vi.mock('../../src/admin/plates/api', () => ({ listPlateCategories: refs.listPlateCategories, getFurnitureSettings: settings.getFurnitureSettings }))
const productionApi = vi.hoisted(() => ({ startProduction: vi.fn(), loadDaysOff: vi.fn().mockResolvedValue([]), listOpenProductions: vi.fn().mockResolvedValue([]) }))
vi.mock('../../src/admin/production/api', () => productionApi)
vi.mock('../../src/admin/worktops/api', () => ({ listWorktopCategories: refs.listWorktopCategories }))
const offerFronts = vi.hoisted(() => ({ listOfferFronts: vi.fn() }))
vi.mock('../../src/admin/offerFronts/api', () => offerFronts)
const servicesApi = vi.hoisted(() => ({ listServices: vi.fn() }))
vi.mock('../../src/admin/services/api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...servicesApi }))
const clientsApi = vi.hoisted(() => ({ listClients: vi.fn().mockResolvedValue([]), createClient: vi.fn() }))
vi.mock('../../src/admin/clients/api', () => clientsApi)
const prices = vi.hoisted(() => ({ listPrices: vi.fn() }))
vi.mock('../../src/admin/dictionary/prices', async (importOriginal) => ({ ...(await importOriginal<object>()), ...prices }))
vi.mock('../../src/admin/cabinets/preview/CabinetPreview', () => ({
  default: ({ label, panels, cabinet, model, slideControl, inQuote }: {
    label: string
    panels?: { name: string; plate_name: string; quantity: number }[]
    cabinet?: { sections: { kind: string; accessories?: { name: string }[]; items?: { kind: string; accessories?: { name: string }[] }[] }[] }
    model: { slide_mm?: number; height_mm: number }
    slideControl?: React.ReactNode
    inQuote?: boolean
  }) => (
    <div aria-label={label} data-slide-mm={model.slide_mm} data-height-mm={model.height_mm} data-in-quote={inQuote ? 'true' : undefined}>
      {slideControl}
      {panels?.map((p, i) => <span key={i} data-panel>{`${p.name} · ${p.plate_name} · ${p.quantity}`}</span>)}
      <ul aria-label="Akcesoria szuflad">
        {[...new Set((cabinet?.sections ?? []).flatMap((s) => [s, ...(s.items ?? [])]).filter((d) => d.kind === 'drawer').flatMap((d) => (d.accessories ?? []).map((a) => a.name)))].map((n) => <li key={n}>{n}</li>)}
      </ul>
    </div>
  ),
}))
vi.mock('../../src/admin/quotes/room/RoomScene', () => ({
  default: ({ items, onMove, onHover, onSelect }: {
    items: { key: number; bottom_mm?: number; colors?: (string | undefined)[] }[]
    onMove?: (key: number, point: [number, number]) => void
    onHover: (key: number | null) => void
    onSelect: (key: number | null) => void
  }) => (
    <div>
      scena 3D
      {onMove && items.map((i) => <button key={i.key} onClick={() => onMove(i.key, [3550, 1500])}>{`przeciągnij w 3D ${i.key}`}</button>)}
      {items.map((i) => (
        <button key={`h${i.key}`} data-bottom-mm={i.bottom_mm} data-colors={[...new Set(i.colors?.filter(Boolean))].sort().join(' ')} onMouseEnter={() => onHover(i.key)} onMouseLeave={() => onHover(null)} onClick={() => onSelect(i.key)}>{`szafka w 3D ${i.key}`}</button>
      ))}
    </div>
  ),
}))
vi.mock('../../src/admin/cabinets/preview/webgl', () => ({ hasWebGL: () => true, SceneBoundary: ({ children }: { children: React.ReactNode }) => children }))

const { default: QuoteEditorPage } = await import('../../src/admin/quotes/QuoteEditorPage')
const { GrantsProvider } = await import('../../src/permissions/GrantsProvider')

beforeAll(() => {
  if (!('PointerEvent' in window)) Object.defineProperty(window, 'PointerEvent', { value: class extends MouseEvent {} })
})

const d60 = {
  id: 'c1',
  name: 'D60',
  cabinet_type: 'lower',
  width_mm: 600,
  depth_mm: 510,
  height_mm: null,
  is_active: true,
  listed: true,
  sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }] }],
  accessories: [{ accessory_id: 'a1', name: 'Zawias', price: 12, quantity: 2 }],
}
const g60 = { ...d60, id: 'c2', name: 'G60', cabinet_type: 'upper', depth_mm: 350 }
const old = { ...d60, id: 'c3', name: 'Stara', is_active: false }
const quoteOnly = { ...d60, id: 'c4', name: 'Z innej wyceny', listed: false }
const topper = { ...d60, id: 'c5t', name: 'Nadstawka 60', cabinet_type: 'topper', depth_mm: 350 }
const runner = { accessory_id: 'a2', name: 'Prowadnica', price: 50, quantity: 1 }
const niska = { drawer_id: 'd1', drawer_name: 'Niska', back_height_mm: 84, accessories: [runner] }
const s60 = {
  ...d60,
  id: 'c5',
  name: 'S60',
  sections: [
    { kind: 'drawer', ...niska },
    { kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', ...niska }] },
  ],
}

const withRunner = [
  { id: 'a1', name: 'Zawias', price: 12, vat_rate: 23, is_active: true, type_id: 't1', type_name: 'Zawiasy', type_code: null },
  { id: 'a2', name: 'Prowadnica', price: 50, vat_rate: 23, is_active: true, type_id: 't3', type_name: 'Prowadnice', type_code: null },
  { id: 'a3', name: 'Nóżka', price: 4, vat_rate: 23, is_active: true, type_id: 't2', type_name: 'Nogi', type_code: 'legs' },
]

const kratka = { id: 'k', name: 'Frezowanie kratki', description: '', unit: 'szt', price: 200, vat_rate: 23, minutes_per_unit: 30, is_active: true }
const giecie = { id: 'g', name: 'Gięty element', description: '', unit: 'mb', price: 90, vat_rate: 8, minutes_per_unit: 60, is_active: true }
const wycofana = { id: 'w', name: 'Stara usługa', description: '', unit: 'godz', price: 50, vat_rate: 23, minutes_per_unit: 0, is_active: false }

const quote = {
  id: 'q1',
  name: 'Kuchnia Kowalski',
  client_name: 'Jan Kowalski',
  client_phone: '',
  client_address: '',
  status: 'active',
  created_at: '2026-10-15T10:00:00Z',
  archived_at: null,
  author: 'admin@x.pl',
  plate_category_id: 'p1',
  worktop_category_id: 'w1',
  worktop_m: 2,
  coefficient: 2,
  lower_height_mm: 720,
  upper_height_mm: 720,
  room_width_mm: 3600,
  room_length_mm: 3000,
  room_height_mm: 2600,
  price_date: '2025-06-01',
  island_x_mm: null,
  island_y_mm: null,
  island_rotation: 0,
  frozen_prices: null,
  items: [{ cabinet_id: 'c1', wall: 'north', offset_mm: 0, island_side: null, height_mm: null }],
}

function CopyTarget() {
  return <p>{`Edytor ${useParams().id}`}</p>
}

function ProductionTarget() {
  return <p>{`Realizacja ${useParams().id}`}</p>
}

async function cabinetAction(label: string, n: number) {
  await userEvent.click(await screen.findByRole('button', { name: `Edytuj szafkę ${n}` }))
  await userEvent.click(screen.getByRole('menuitem', { name: `${label} szafki ${n}` }))
}

async function cabinetActions(n: number) {
  await userEvent.click(await screen.findByRole('button', { name: `Edytuj szafkę ${n}` }))
  const labels = screen.getAllByRole('menuitem').map((m) => m.textContent)
  await userEvent.keyboard('{Escape}')
  return labels
}

async function renderEditor(q: Record<string, unknown> = quote, me = 'someone@x.pl', search = '') {
  quotesApi.getQuote.mockResolvedValue(q)
  render(
    <GrantsProvider admin email={me}>
      <MemoryRouter initialEntries={[`/admin/projekty/${q.id}${search}`]}>
        <Routes>
          <Route path="/admin/projekty/:id" element={<QuoteEditorPage />} />
          <Route path="/kopia/:id" element={<CopyTarget />} />
          <Route path="/admin/realizacje/:id" element={<ProductionTarget />} />
        </Routes>
      </MemoryRouter>
    </GrantsProvider>,
  )
  await screen.findByDisplayValue(q.name as string)
}

const cellText = (el: Element) => el.textContent!.replace(/\s+/g, ' ').trim()
const summaryRow = (name: string) => {
  const row = within(screen.getByRole('table', { name: 'Podsumowanie projektu' })).getByRole('rowheader', { name }).closest('tr')!
  const [details, gross, net] = within(row).getAllByRole('cell').map(cellText)
  return { details, net, gross }
}
const clientPrice = () => summaryRow('Cena dla klienta (× współczynnik)')
const itemRow = (n: number) => within(screen.getByRole('table', { name: 'Szafki w projekcie' })).getAllByRole('row')[n]
const topBar = () => within(screen.getByRole('region', { name: 'Akcje projektu' }))

describe('QuoteEditorPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.removeItem('editor.collapsed')
    permissionsApi.fetchEnabledModules.mockResolvedValue(['production'])
    permission.granted = true
    permission.denied.clear()
    refs.listCabinets.mockResolvedValue([d60, g60, old, quoteOnly, topper])
    refs.listDrawers.mockResolvedValue([])
    refs.listAccessories.mockResolvedValue([
      { id: 'a1', name: 'Zawias', price: 12, vat_rate: 23, is_active: true, type_id: 't1', type_name: 'Zawiasy', type_code: null },
      { id: 'a3', name: 'Nóżka', price: 4, vat_rate: 23, is_active: true, type_id: 't2', type_name: 'Nogi', type_code: 'legs' },
    ])
    refs.listPlateCategories.mockResolvedValue([{ id: 'p1', name: 'Płyta biała', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 }])
    refs.listWorktopCategories.mockResolvedValue([{ id: 'w1', name: 'Blat dąb', price: 250, vat_rate: 23, is_active: true }])
    offerFronts.listOfferFronts.mockResolvedValue([
      { id: 'f1', name: 'Akryl mat', price: 2400, vat_rate: 23, is_active: true },
      { id: 'f2', name: 'Laminat EGGER', price: 1800, vat_rate: 23, is_active: true },
    ])
    servicesApi.listServices.mockResolvedValue([kratka, giecie, wycofana])
    prices.listPrices.mockImplementation(async (kind: string) =>
      kind === 'services'
        ? [
            { id: 'z1', item_id: 'k', price: 120, valid_from: '2000-01-01', is_active: true },
            { id: 'z2', item_id: 'k', price: 150, valid_from: '2025-01-01', is_active: true },
            { id: 'z3', item_id: 'k', price: 200, valid_from: '2026-01-01', is_active: true },
          ]
        : kind === 'accessories'
        ? [
            { id: 'x1', item_id: 'a1', price: 12, valid_from: '2000-01-01', is_active: true },
            { id: 'x2', item_id: 'a1', price: 20, valid_from: '2026-01-01', is_active: true },
          ]
        : kind === 'plates'
          ? [
              { id: 'y1', item_id: 'p1', price: 80, valid_from: '2000-01-01', is_active: true },
              { id: 'y2', item_id: 'p1', price: 100, valid_from: '2026-01-01', is_active: true },
            ]
          : [],
    )
  })

  test('shows the quote, its settings and a live summary; saving sends fields and items', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    expect(screen.getByLabelText('Klient')).toHaveValue('Jan Kowalski')
    expect(screen.getByLabelText('Korpus')).toHaveValue('p1')
    expect(await screen.findByText('Ściana A')).toBeInTheDocument()
    expect(summaryRow('Korpus')).toEqual({ details: '6 szt. · 1,42 m² × 80,00 zł/m² netto Płyta biała · ≈ 1 arkusz (2800 × 2070) Pokaż formatki', net: '113,60 zł', gross: '139,73 zł' })
    expect(screen.queryByRole('table', { name: 'Formatki w projekcie' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Pokaż formatki' }))
    const panels = within(screen.getByRole('table', { name: 'Formatki w projekcie' })).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map(cellText))
    expect(panels[0]).toEqual(['Bok', '720 × 510', '18', '2', '0,73', '1', '72,26 zł', '58,75 zł'])
    expect(panels.at(-1)).toEqual(['Plecy', expect.any(String), '3', '1', expect.any(String), '1', '—', '—'])
    expect(panels.reduce((n, r) => n + Number(r[3]), 0)).toBe(7)
    expect(summaryRow('Akcesoria').details).toContain('w tym akcesoria szuflad: 0,00 zł netto')
    expect(summaryRow('Akcesoria')).toMatchObject({ net: '24,00 zł', gross: '29,52 zł' })
    expect(summaryRow('Blat')).toEqual({ details: 'Blat dąb · 2 mb × 250,00 zł/mb netto', net: '500,00 zł', gross: '615,00 zł' })
    expect(summaryRow('Suma kosztów')).toMatchObject({ net: '637,60 zł', gross: '784,25 zł' })
    expect(clientPrice()).toMatchObject({ net: '1275,20 zł', gross: '1568,50 zł' })
    expect(topBar().getByRole('button', { name: 'Zapisz zmiany' })).toBeDisabled()

    await userEvent.clear(screen.getByLabelText('Współczynnik projektu'))
    await userEvent.type(screen.getByLabelText('Współczynnik projektu'), '3')
    expect(clientPrice().net).toBe('1912,80 zł')
    await userEvent.clear(screen.getByLabelText('Blat (m bieżące)'))
    await userEvent.type(screen.getByLabelText('Blat (m bieżące)'), '3,6')
    expect(topBar().getByText('Niezapisane zmiany')).toBeInTheDocument()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenCalledWith(
      'q1',
      expect.objectContaining({ name: 'Kuchnia Kowalski', coefficient: 3, worktop_m: 3.6, plate_category_id: 'p1', lower_height_mm: 720 }),
      [{ cabinet_id: 'c1', wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null }],
      [],
      [],
      [],
    )
    expect(await screen.findByText('Zapisano')).toBeInTheDocument()
  })

  test('cabinets from the dictionary are placed on the first free spot; list can be reordered and trimmed', async () => {
    await renderEditor()
    const picker = await screen.findByLabelText('Szafka ze słownika')
    expect(within(picker).queryByRole('option', { name: 'Stara' })).toBeNull()
    expect(within(picker).queryByRole('option', { name: 'Z innej wyceny' })).toBeNull()
    await userEvent.selectOptions(picker, 'D60')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj do projektu' }))
    expect(within(itemRow(2)).getByText('Ściana A')).toHaveAttribute('data-offset-mm', '600')
    await userEvent.selectOptions(picker, 'G60')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj do projektu' }))
    expect(within(itemRow(3)).getByText('Ściana A')).toHaveAttribute('data-offset-mm', '0')
    expect(within(itemRow(3)).getByLabelText('Szerokość szafki 3')).toHaveAttribute('placeholder', '600')
    expect(within(itemRow(3)).getByLabelText('Głębokość szafki 3')).toHaveAttribute('placeholder', '350')
    expect(within(itemRow(3)).getByLabelText('Wysokość szafki 3')).toHaveAttribute('placeholder', '720')
    await userEvent.click(screen.getByRole('button', { name: 'Przesuń w górę szafkę 3' }))
    expect(within(itemRow(2)).getByText('G60')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Usuń szafkę 1' }))
    expect(within(screen.getByRole('table', { name: 'Szafki w projekcie' })).getAllByRole('row')).toHaveLength(3)
  })

  test('a new cabinet made in the quote is saved to the dictionary and added', async () => {
    refs.createCabinet.mockResolvedValue({ ...d60, id: 'c9', name: 'Specjalna 45', width_mm: 450 })
    await renderEditor()
    await userEvent.click(await screen.findByRole('button', { name: 'Nowa szafka' }))
    const dialog = screen.getByRole('dialog', { name: 'Nowa szafka' })
    await userEvent.type(within(dialog).getByLabelText('Nazwa'), 'd60')
    expect(within(dialog).getByText('Taka nazwa już jest w słowniku')).toBeInTheDocument()
    await userEvent.clear(within(dialog).getByLabelText('Nazwa'))
    await userEvent.type(within(dialog).getByLabelText('Nazwa'), 'Specjalna 45')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(refs.createCabinet).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Specjalna 45', listed: true, accessories: [{ accessory_id: 'a3', quantity: 4 }] }),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(within(itemRow(2)).getByText('Specjalna 45')).toBeInTheDocument()
    expect(screen.getByText('Szafka „Specjalna 45” zapisana w słowniku i dodana do projektu.')).toBeInTheDocument()
  })

  test('a new cabinet made in the quote is previewed at the height it will get in this project', async () => {
    await renderEditor({ ...quote, lower_height_mm: 800, upper_height_mm: 600, plinth_height_mm: 100, items: [quote.items[0], { cabinet_id: 'c5t', wall: null, offset_mm: null, island_side: null, height_mm: 420, host_position: 1 }] })
    await userEvent.click(await screen.findByRole('button', { name: 'Nowa szafka' }))
    const dialog = screen.getByRole('dialog', { name: 'Nowa szafka' })
    const preview = () => within(dialog).getByLabelText('Podgląd szafki')
    expect(preview()).toHaveAttribute('data-height-mm', '800')
    expect(preview()).toHaveAttribute('data-in-quote', 'true')
    const type = within(dialog).getByLabelText('Typ')
    for (const [label, height] of [['Górna', '600'], ['Zmywarka', '900'], ['Słupek', '2100'], ['Nadstawka', '420']]) {
      await userEvent.selectOptions(type, label)
      expect(preview(), label).toHaveAttribute('data-height-mm', height)
    }
  })

  test('a new cabinet can stay only in this quote, without taking a dictionary name', async () => {
    refs.createCabinet.mockResolvedValue({ ...d60, id: 'c8', name: 'D60', listed: false })
    await renderEditor()
    await userEvent.click(await screen.findByRole('button', { name: 'Nowa szafka' }))
    const dialog = screen.getByRole('dialog', { name: 'Nowa szafka' })
    const toDictionary = within(dialog).getByLabelText('Zapisz do słownika')
    expect(toDictionary).toBeChecked()
    await userEvent.click(toDictionary)
    await userEvent.type(within(dialog).getByLabelText('Nazwa'), 'D60')
    expect(within(dialog).queryByText('Taka nazwa już jest w słowniku')).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(refs.createCabinet).toHaveBeenCalledWith(expect.objectContaining({ name: 'D60', listed: false }))
    expect(within(itemRow(2)).getByText('tylko w projekcie')).toBeInTheDocument()
    expect(screen.getByText('Szafka „D60” dodana tylko do tego projektu.')).toBeInTheDocument()
  })

  test('dragging on the room plan snaps the cabinet to the nearest wall; arrows nudge it', async () => {
    await renderEditor()
    const plan = await screen.findByRole('group', { name: 'Plan pomieszczenia' })
    const svg = plan.querySelector('svg')!
    svg.getBoundingClientRect = () => ({ left: -200, top: -200, width: 4000, height: 3400, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) })
    const cabinet = within(plan).getByRole('button', { name: 'Szafka 1: D60' })
    fireEvent.pointerDown(cabinet, { clientX: 300, clientY: 250, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 3750, clientY: 1700, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 3750, clientY: 1700, pointerId: 1 })
    expect(within(itemRow(1)).getByText('Ściana B')).toHaveAttribute('data-offset-mm', '1400')
    cabinet.focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(within(itemRow(1)).getByText('Ściana B')).toHaveAttribute('data-offset-mm', '1450')
    await userEvent.keyboard('{ArrowRight}')
    expect(within(itemRow(1)).getByText('Ściana B')).toHaveAttribute('data-offset-mm', '1450')
  })

  test('overlapping cabinets are flagged', async () => {
    await renderEditor({ ...quote, items: [quote.items[0], { cabinet_id: 'c1', wall: 'north', offset_mm: 300, island_side: null, height_mm: null }] })
    expect(await screen.findByText('Nachodzą na siebie szafki: 1, 2')).toBeInTheDocument()
  })

  test('a cabinet takes its own width and depth: dictionary placeholders, badge, live clamp and overlap, validation and payload', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    const at = (offset_mm: number) => ({ cabinet_id: 'c1', wall: 'north', offset_mm, island_side: null, height_mm: null })
    await renderEditor({ ...quote, items: [at(0), at(600), at(3000)] })
    const width = await screen.findByLabelText('Szerokość szafki 1')
    const depth = screen.getByLabelText('Głębokość szafki 1')
    expect(width).toHaveAttribute('placeholder', '600')
    expect(width).toHaveAttribute('title', 'Puste = wymiar ze słownika')
    expect(depth).toHaveAttribute('placeholder', '510')
    expect(screen.queryByText('własne wymiary')).toBeNull()
    expect(screen.queryByText(/Nachodzą na siebie/)).toBeNull()

    await userEvent.type(width, '700')
    expect(within(itemRow(1)).getByText('własne wymiary')).toBeInTheDocument()
    expect(screen.getByText('Nachodzą na siebie szafki: 1, 2')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Szerokość szafki 3'), '900')
    expect(within(itemRow(3)).getByText('Ściana A')).toHaveAttribute('data-offset-mm', '2700')

    await userEvent.type(depth, '100')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Głębokość szafki 1: od 200 do 800 mm')
    await userEvent.clear(depth)
    await userEvent.type(depth, '330')
    await userEvent.clear(width)
    await userEvent.type(width, '2000')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Szerokość szafki 1: od 150 do 1200 mm')
    await userEvent.clear(width)
    await userEvent.type(width, '450')
    expect(screen.queryByText(/Nachodzą na siebie/)).toBeNull()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    const sent = quotesApi.saveQuote.mock.lastCall![2] as Record<string, unknown>[]
    expect(sent[0]).toMatchObject({ width_mm: 450, depth_mm: 330 })
    expect(sent[1]).not.toHaveProperty('width_mm')
    expect(sent[1]).not.toHaveProperty('depth_mm')
    expect(sent[2]).toMatchObject({ offset_mm: 2700, width_mm: 900 })
    expect(sent[2]).not.toHaveProperty('depth_mm')
    expect(await screen.findByText('Zapisano')).toBeInTheDocument()
    expect(screen.getByLabelText('Szerokość szafki 1')).toHaveValue('450')
    expect(screen.getByLabelText('Głębokość szafki 1')).toHaveValue('330')
  })

  test('an out-of-range cabinet size typed into an empty field marks the project changed and is reported on save', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    const width = await screen.findByLabelText('Szerokość szafki 1')
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()
    await userEvent.type(width, '1300')
    expect(topBar().getByText('Niezapisane zmiany')).toBeInTheDocument()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Szerokość szafki 1: od 150 do 1200 mm')
    expect(quotesApi.saveQuote).not.toHaveBeenCalled()
    await userEvent.clear(width)
    await userEvent.type(width, '900')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenCalledWith('q1', expect.anything(), [expect.objectContaining({ cabinet_id: 'c1', width_mm: 900 })], [], [], [])
  })

  test('invalid values are reported before saving', async () => {
    await renderEditor()
    await screen.findByText('Ściana A')
    await userEvent.clear(screen.getByLabelText('Współczynnik projektu'))
    await userEvent.type(screen.getByLabelText('Współczynnik projektu'), '0')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Współczynnik musi być liczbą większą od 0 (np. 2,5)')
    await userEvent.clear(screen.getByLabelText('Współczynnik projektu'))
    await userEvent.type(screen.getByLabelText('Współczynnik projektu'), '2')
    await userEvent.clear(screen.getByLabelText('Blat (m bieżące)'))
    await userEvent.type(screen.getByLabelText('Blat (m bieżące)'), 'abc')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Blat: podaj liczbę metrów, np. 3,6')
    expect(quotesApi.saveQuote).not.toHaveBeenCalled()
  })

  test('an archived quote is read-only, priced with its frozen prices, and can be copied into a new active one', async () => {
    quotesApi.copyQuote.mockResolvedValue('q7')
    await renderEditor({ ...quote, status: 'archived', archived_at: '2026-10-16T10:00:00Z', price_date: '2026-02-01', frozen_prices: { accessories: { a1: 30 }, plate: 50, worktop: 200 } })
    expect(summaryRow('Akcesoria').net).toBe('60,00 zł')
    expect(summaryRow('Korpus').net).toBe('71,00 zł')
    expect(summaryRow('Blat').net).toBe('400,00 zł')
    await userEvent.click(screen.getByRole('button', { name: 'Pokaż akcesoria' }))
    expect(within(screen.getByRole('table', { name: 'Akcesoria w projekcie' })).getAllByRole('cell').map(cellText)).toEqual(['Zawias', 'Zawiasy', '1', '2', '36,90 zł netto 30,00 zł', '73,80 zł', '60,00 zł'])
    expect(screen.getByText(/Projekt wycofany/)).toBeInTheDocument()
    expect(screen.getByLabelText('Nazwa projektu')).toBeDisabled()
    expect(screen.getByLabelText('Współczynnik projektu')).toBeDisabled()
    expect(topBar().queryByRole('button', { name: 'Zapisz zmiany' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Dodaj do projektu' })).toBeNull()
    quotesApi.getQuote.mockResolvedValue({ ...quote, id: 'q7', name: 'Kuchnia Kowalski (kopia)' })
    await userEvent.click(topBar().getByRole('button', { name: 'Kopiuj jako nowy' }))
    expect(quotesApi.copyQuote).toHaveBeenCalledWith('q1')
    expect(await screen.findByDisplayValue('Kuchnia Kowalski (kopia)')).toBeEnabled()
    expect(quotesApi.getQuote).toHaveBeenLastCalledWith('q7')
    expect(topBar().getByRole('button', { name: 'Zapisz zmiany' })).toBeInTheDocument()
  })

  test('an active quote can be copied into a new one; with unsaved changes the last saved version is copied after confirming', async () => {
    quotesApi.copyQuote.mockResolvedValue('q8')
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await renderEditor()
    await userEvent.type(screen.getByLabelText('Klient'), ' Jr')
    await userEvent.click(topBar().getByRole('button', { name: 'Kopiuj jako nowy' }))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('ostatniej zapisanej wersji'))
    expect(quotesApi.copyQuote).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    await userEvent.click(topBar().getByRole('button', { name: 'Kopiuj jako nowy' }))
    expect(quotesApi.copyQuote).toHaveBeenCalledWith('q1')
    await vi.waitFor(() => expect(quotesApi.getQuote).toHaveBeenLastCalledWith('q8'))
    confirm.mockRestore()
  })

  test('copying is hidden without the permission to base a quote on an existing one', async () => {
    permission.granted = false
    await renderEditor({ ...quote, status: 'archived', archived_at: '2026-10-16T10:00:00Z' })
    expect(topBar().queryByRole('button', { name: 'Kopiuj jako nowy' })).toBeNull()
    expect(topBar().queryByText(/Kopiuj jako nowy/)).toBeNull()
  })

  test('typing a room size does not move cabinets until the value is final', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, items: [{ cabinet_id: 'c1', wall: 'north', offset_mm: 3000, island_side: null, height_mm: null }] })
    const width = screen.getByLabelText('Szerokość (mm)')
    await userEvent.clear(width)
    await userEvent.type(width, '1200')
    expect(within(itemRow(1)).getByText('Ściana A')).toHaveAttribute('data-offset-mm', '600')
    await userEvent.type(width, '0')
    expect(within(itemRow(1)).getByText('Ściana A')).toHaveAttribute('data-offset-mm', '3000')
    await userEvent.clear(width)
    await userEvent.type(width, '3200')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenCalledWith('q1', expect.objectContaining({ room_width_mm: 3200 }), [{ cabinet_id: 'c1', wall: 'north', offset_mm: 2600, island_side: null, height_mm: null, host_position: null }], [], [], [])
  })

  test('leaving with unsaved changes asks first', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await renderEditor()
    await userEvent.type(screen.getByLabelText('Klient'), ' Jr')
    await userEvent.click(topBar().getByRole('link', { name: '← Projekty w realizacji' }))
    expect(confirm).toHaveBeenCalled()
    expect(screen.getByLabelText('Klient')).toHaveValue('Jan Kowalski Jr')
    confirm.mockRestore()
  })

  test('the plate waste allowance is set in the project materials, bought on top of the plate area and saved', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, plate_waste_pct: 0 })
    const waste = await screen.findByLabelText('Zapas płyty (%)')
    expect(waste).toHaveValue('0')
    await userEvent.clear(waste)
    await userEvent.type(waste, '20')
    expect(summaryRow('Korpus')).toMatchObject({ details: '6 szt. · 1,42 m² + 20 % zapasu = 1,70 m² × 80,00 zł/m² netto Płyta biała · ≈ 1 arkusz (2800 × 2070) Pokaż formatki', net: '136,00 zł' })
    await userEvent.clear(waste)
    await userEvent.type(waste, '101')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Zapas płyty: od 0 do 100 %')).toBeInTheDocument()
    expect(quotesApi.saveQuote).not.toHaveBeenCalled()
    await userEvent.clear(waste)
    await userEvent.type(waste, '20')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenCalledWith('q1', expect.objectContaining({ plate_waste_pct: 20 }), expect.anything(), [], [], [])
  })

  test('prices come from the quote price date, which can be moved back or forward', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    const date = screen.getByLabelText('Data cen materiałów')
    expect(date).toHaveValue('2025-06-01')
    expect(clientPrice().net).toBe('1275,20 zł')
    fireEvent.change(date, { target: { value: '2026-02-01' } })
    expect(summaryRow('Akcesoria').net).toBe('40,00 zł')
    expect(summaryRow('Korpus')).toMatchObject({ details: '6 szt. · 1,42 m² × 100,00 zł/m² netto Płyta biała · ≈ 1 arkusz (2800 × 2070) Pokaż formatki', net: '142,00 zł' })
    expect(clientPrice().net).toBe('1364,00 zł')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenCalledWith('q1', expect.objectContaining({ price_date: '2026-02-01' }), expect.anything(), [], [], [])
  })

  test('the accessories row expands into every accessory of the quote, summed across cabinets and drawers', async () => {
    permission.denied.add('quotes.override_accessory_price')
    refs.listCabinets.mockResolvedValue([d60, s60])
    refs.listAccessories.mockResolvedValue([
      { id: 'a1', name: 'Zawias', price: 12, vat_rate: 23, is_active: true },
      { id: 'a2', name: 'Prowadnica', price: 50, vat_rate: 8, is_active: true },
    ])
    await renderEditor({ ...quote, items: [quote.items[0], { cabinet_id: 'c5', wall: 'north', offset_mm: 600, island_side: null, height_mm: null }] })
    expect(summaryRow('Akcesoria')).toEqual({
      details: 'Pozycji: 2 · sztuk: 6 · w tym akcesoria szuflad: 100,00 zł netto Pokaż akcesoria',
      net: '148,00 zł',
      gross: '167,04 zł',
    })
    expect(screen.queryByRole('table', { name: 'Akcesoria w projekcie' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Pokaż akcesoria' }))
    const list = screen.getByRole('table', { name: 'Akcesoria w projekcie' })
    expect(within(list).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map(cellText))).toEqual([
      ['Zawias', '—', '1, 2', '4', '14,76 zł netto 12,00 zł', '59,04 zł', '48,00 zł', ''],
      ['Prowadnica szuflady', '—', '2', '2', '54,00 zł netto 50,00 zł', '108,00 zł', '100,00 zł', ''],
    ])
    await userEvent.click(screen.getByRole('button', { name: 'Ukryj akcesoria' }))
    expect(screen.queryByRole('table', { name: 'Akcesoria w projekcie' })).toBeNull()
  })

  test('a cabinet row keeps preview, move and delete on top and puts the editing dialogs in one Edytuj menu', async () => {
    await renderEditor()
    const row = within(await screen.findByRole('button', { name: 'Edytuj szafkę 1' }).then((b) => b.closest('tr')!))
    expect(row.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Podgląd', 'Edytuj szafkę 1', 'Przesuń w górę szafkę 1', 'Przesuń w dół szafkę 1', 'Usuń szafkę 1'])
    expect(await cabinetActions(1)).toEqual(['Materiały', 'Formatki', 'Akcesoria'])
    await cabinetAction('Materiały', 1)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  test('the place select comes first in its cell, followed by the placement label', async () => {
    await renderEditor()
    const select = await screen.findByLabelText('Miejsce szafki 1')
    expect(select.parentElement!.firstElementChild).toBe(select)
    expect(select.nextElementSibling).toHaveTextContent('Ściana A')
  })

  test('the place label sits next to its select the same way for wall and island cabinets, and dimensions stay on one line', async () => {
    await renderEditor({ ...quote, island_x_mm: 1800, island_y_mm: 1500, items: [quote.items[0], { cabinet_id: 'c1', wall: null, offset_mm: null, island_side: 'a', height_mm: null }] })
    const wall = (await screen.findByLabelText('Miejsce szafki 1')).nextElementSibling!
    const island = screen.getByLabelText('Miejsce szafki 2').nextElementSibling!
    expect(wall).toHaveTextContent('Ściana A')
    expect(island).toHaveTextContent('Wyspa, strona A')
    expect(island.tagName).toBe(wall.tagName)
    expect(island.className).toBe(wall.className)
    expect(island).toHaveClass('whitespace-nowrap')
    expect(island.parentElement!.className).toBe(wall.parentElement!.className)
    expect(wall.parentElement).toHaveClass('md:flex-nowrap')
    const height = screen.getByLabelText('Wysokość szafki 2')
    expect(height.closest('.whitespace-nowrap')).toHaveTextContent('Szer.Gł.Wys.')
  })

  test('missing plate or worktop is called out instead of a silent zero', async () => {
    await renderEditor({ ...quote, plate_category_id: null, worktop_category_id: null })
    expect(await screen.findByText('Nie wybrano płyty — wybierz ją w Ustawieniach projektu.')).toBeInTheDocument()
    expect(screen.getByText('Nie wybrano blatu.')).toBeInTheDocument()
  })

  test('a kitchen island takes lower cabinets on its sides, turns and is saved with the quote', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, items: [quote.items[0], { cabinet_id: 'c2', wall: 'north', offset_mm: 0, island_side: null, height_mm: null }] })
    await userEvent.click(await screen.findByRole('button', { name: 'Dodaj wyspę' }))
    expect(screen.queryByRole('button', { name: 'Dodaj wyspę' })).toBeNull()
    const place = screen.getByLabelText('Miejsce szafki 1')
    await userEvent.selectOptions(place, 'Wyspa – strona A')
    expect(within(itemRow(1)).getByText('Wyspa, strona A')).toBeInTheDocument()
    expect(within(screen.getByLabelText('Miejsce szafki 2')).queryByRole('option', { name: /Wyspa/ })).toBeNull()
    const islandGroup = screen.getByRole('group', { name: 'Wyspa' })
    expect(within(islandGroup).getByText('600 × 510 mm')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Wyspa' })).toBeInTheDocument()
    await userEvent.click(within(islandGroup).getByRole('button', { name: 'Obróć wyspę' }))
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenCalledWith(
      'q1',
      expect.objectContaining({ island_x_mm: 1800, island_y_mm: 1500, island_rotation: 90 }),
      [
        { cabinet_id: 'c1', wall: null, offset_mm: null, island_side: 'a', height_mm: null, host_position: null },
        { cabinet_id: 'c2', wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null },
      ],
      [],
      [],
      [],
    )
  })

  test('dragging a cabinet onto the island docks it; removing the island leaves its cabinets unplaced', async () => {
    await renderEditor({ ...quote, island_x_mm: 1800, island_y_mm: 1500 })
    const plan = await screen.findByRole('group', { name: 'Plan pomieszczenia' })
    const svg = plan.querySelector('svg')!
    svg.getBoundingClientRect = () => ({ left: -200, top: -200, width: 4000, height: 3400, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerDown(within(plan).getByRole('button', { name: 'Szafka 1: D60' }), { clientX: 300, clientY: 250, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 1800, clientY: 1600, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 1800, clientY: 1600, pointerId: 1 })
    expect(within(itemRow(1)).getByText('Wyspa, strona C')).toBeInTheDocument()
    fireEvent.pointerDown(within(plan).getByRole('button', { name: 'Szafka 1: D60' }), { clientX: 1800, clientY: 1700, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 1800, clientY: 1400, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 2150, clientY: 1500, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 2150, clientY: 1500, pointerId: 1 })
    expect(within(itemRow(1)).getByText('Wyspa, strona B')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Usuń wyspę' }))
    expect(within(itemRow(1)).getByText('Nieustawiona')).toBeInTheDocument()
  })

  test('the island moves by its label handle, by its distances from walls D and A, or by centring it', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, island_x_mm: 1800, island_y_mm: 1500 })
    const plan = await screen.findByRole('group', { name: 'Plan pomieszczenia' })
    const svg = plan.querySelector('svg')!
    svg.getBoundingClientRect = () => ({ left: -200, top: -200, width: 4000, height: 3400, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) })
    const fromD = screen.getByLabelText('Od ściany D (mm)')
    const fromA = screen.getByLabelText('Od ściany A (mm)')
    expect(fromD).toHaveValue('1500')
    expect(fromA).toHaveValue('1200')
    const handle = within(plan).getByTestId('island-handle')
    expect(handle).toHaveTextContent('✥ Wyspa')
    expect(handle).toHaveClass('cursor-move')
    fireEvent.pointerDown(handle, { clientX: 1800, clientY: 800, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 1300, clientY: 700, pointerId: 1 })
    expect(fromD).toHaveValue('1000')
    expect(fromA).toHaveValue('1100')
    fireEvent.pointerUp(svg, { clientX: 1300, clientY: 700, pointerId: 1 })
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ island_x_mm: 1300, island_y_mm: 1400 }), expect.anything(), [], [], [])

    await userEvent.clear(fromD)
    await userEvent.type(fromD, '800')
    expect(fromD).toHaveValue('800')
    await userEvent.clear(fromA)
    await userEvent.type(fromA, '5000')
    await userEvent.tab()
    expect(fromA).toHaveValue('2400')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ island_x_mm: 1100, island_y_mm: 2700 }), expect.anything(), [], [], [])

    await userEvent.click(screen.getByRole('button', { name: 'Wyśrodkuj' }))
    expect(fromD).toHaveValue('1500')
    expect(fromA).toHaveValue('1200')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ island_x_mm: 1800, island_y_mm: 1500 }), expect.anything(), [], [], [])
    expect(within(plan).getByText(/Wyspę przesuwasz za napis „Wyspa” albo ramkę; strzałki przesuwają ją o 5 cm\./)).toBeInTheDocument()
  })

  test('dragging the frame around the island moves it, while its cabinets still change sides', async () => {
    await renderEditor({ ...quote, island_x_mm: 1800, island_y_mm: 1500, items: [{ cabinet_id: 'c1', wall: null, offset_mm: null, island_side: 'a', height_mm: null }] })
    const plan = await screen.findByRole('group', { name: 'Plan pomieszczenia' })
    const svg = plan.querySelector('svg')!
    svg.getBoundingClientRect = () => ({ left: -200, top: -200, width: 4000, height: 3400, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) })
    expect(screen.getByLabelText('Od ściany D (mm)')).toHaveValue('1500')
    fireEvent.pointerDown(within(plan).getByRole('button', { name: 'Wyspa' }), { clientX: 1400, clientY: 1500, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 1200, clientY: 1500, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 1200, clientY: 1500, pointerId: 1 })
    expect(screen.getByLabelText('Od ściany D (mm)')).toHaveValue('1300')
    fireEvent.pointerDown(within(plan).getByRole('button', { name: 'Szafka 1: D60' }), { clientX: 1600, clientY: 1400, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 1600, clientY: 1700, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 1600, clientY: 1700, pointerId: 1 })
    expect(within(itemRow(1)).getByText('Wyspa, strona C')).toBeInTheDocument()
    expect(screen.getByLabelText('Od ściany D (mm)')).toHaveValue('1300')
  })

  test('shrinking the room keeps the island inside it', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, island_x_mm: 3000, island_y_mm: 1500 })
    const width = await screen.findByLabelText('Szerokość (mm)')
    await userEvent.clear(width)
    await userEvent.type(width, '2000')
    expect(screen.getByLabelText('Od ściany D (mm)')).toHaveValue('1400')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenCalledWith('q1', expect.objectContaining({ room_width_mm: 2000, island_x_mm: 1700, island_y_mm: 1500 }), expect.anything(), [], [], [])
  })

  test('a read-only project shows where the island is but cannot move it', async () => {
    await renderEditor({ ...quote, status: 'archived', archived_at: '2026-10-16T10:00:00Z', island_x_mm: 1800, island_y_mm: 1500 })
    const fromD = await screen.findByLabelText('Od ściany D (mm)')
    expect(fromD).toHaveValue('1500')
    expect(fromD).toHaveAttribute('readonly')
    expect(screen.getByLabelText('Od ściany A (mm)')).toHaveAttribute('readonly')
    expect(screen.queryByRole('button', { name: 'Wyśrodkuj' })).toBeNull()
    const plan = screen.getByRole('group', { name: 'Plan pomieszczenia' })
    expect(within(plan).queryByTestId('island-handle')).toBeNull()
    expect(within(plan).queryByRole('button', { name: 'Obróć wyspę' })).toBeNull()
    expect(within(plan).queryByText(/Wyspę przesuwasz/)).toBeNull()
    const svg = plan.querySelector('svg')!
    svg.getBoundingClientRect = () => ({ left: -200, top: -200, width: 4000, height: 3400, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerDown(within(plan).getByText('Wyspa'), { clientX: 1800, clientY: 800, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 1300, clientY: 800, pointerId: 1 })
    expect(fromD).toHaveValue('1500')
  })

  test('a narrow passage between the island and the wall cabinets is flagged with where it is', async () => {
    await renderEditor({ ...quote, island_x_mm: 1800, island_y_mm: 1005, items: [{ ...quote.items[0], offset_mm: 1500 }, { cabinet_id: 'c1', wall: null, offset_mm: null, island_side: 'a', height_mm: null }] })
    const passage = await screen.findByText('Przejście 24 cm — między wyspą a szafką 1')
    expect(passage.closest('p')).toHaveClass('text-blad')
    expect(screen.getByText('Zalecane co najmniej 90 cm.')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Wyspa' })).getByText(/Przejście 24 cm/)).toBe(passage)
    expect(screen.queryByText(/Najwęższe przejście/)).toBeNull()
    const line = within(screen.getByRole('group', { name: 'Plan pomieszczenia' })).getByTestId('narrow-passage')
    expect([line.getAttribute('x1'), line.getAttribute('y1'), line.getAttribute('x2'), line.getAttribute('y2')]).toEqual(['1800', '750', '1800', '510'])
  })

  test('every narrow passage gets its own line under the plan and its own red line, narrowest first', async () => {
    await renderEditor({
      ...quote,
      island_x_mm: 1100,
      island_y_mm: 1005,
      items: [{ ...quote.items[0], offset_mm: 1500 }, { ...quote.items[0], wall: 'west', offset_mm: 1500 }, { cabinet_id: 'c1', wall: null, offset_mm: null, island_side: 'a', height_mm: null }],
    })
    const group = await screen.findByRole('group', { name: 'Wyspa' })
    expect(within(group).getAllByText(/^Przejście/).map((p) => p.textContent)).toEqual(['Przejście 24 cm — między wyspą a szafką 1', 'Przejście 29 cm — między wyspą a szafką 2'])
    expect(within(group).getAllByText('Zalecane co najmniej 90 cm.')).toHaveLength(1)
    const lines = within(screen.getByRole('group', { name: 'Plan pomieszczenia' })).getAllByTestId('narrow-passage')
    expect(lines.map((l) => ['x1', 'y1', 'x2', 'y2'].map((a) => l.getAttribute(a)))).toEqual([
      ['1400', '750', '1500', '510'],
      ['800', '1080', '510', '1080'],
    ])
  })

  test('a wide enough passage is shown in grey with the nearest wall and no line on the plan', async () => {
    await renderEditor({ ...quote, island_x_mm: 1800, island_y_mm: 1500, items: [{ cabinet_id: 'c1', wall: null, offset_mm: null, island_side: 'a', height_mm: null }] })
    const passage = await screen.findByText('Najwęższe przejście: 125 cm — między wyspą a ścianą A')
    expect(passage.closest('p')).not.toHaveClass('text-blad')
    expect(screen.queryByText('Zalecane co najmniej 90 cm.')).toBeNull()
    expect(within(screen.getByRole('group', { name: 'Plan pomieszczenia' })).queryByTestId('narrow-passage')).toBeNull()
  })

  test('each editor panel collapses to its header with a hint, keeps unsaved values and stays collapsed after a remount', async () => {
    await renderEditor()
    const panels = ['Dane projektu', 'Ustawienia projektu', 'Szafki', 'Formatki dodatkowe', 'Pomieszczenie', 'Podsumowanie']
    for (const name of panels) {
      const toggle = screen.getByRole('button', { name: `Zwiń ${name}` })
      expect(toggle).toHaveAttribute('aria-expanded', 'true')
      expect(document.getElementById(toggle.getAttribute('aria-controls')!)).toBeVisible()
    }
    await userEvent.clear(screen.getByLabelText('Nazwa projektu'))
    await userEvent.type(screen.getByLabelText('Nazwa projektu'), 'Kuchnia Nowak')
    for (const name of ['Dane projektu', 'Szafki', 'Podsumowanie']) await userEvent.click(screen.getByRole('button', { name: `Zwiń ${name}` }))
    const cabinets = screen.getByRole('button', { name: 'Rozwiń Szafki' })
    expect(cabinets).toHaveAttribute('aria-expanded', 'false')
    expect(document.getElementById(cabinets.getAttribute('aria-controls')!)).not.toBeVisible()
    expect(screen.getByLabelText('Nazwa projektu')).not.toBeVisible()
    expect(screen.getByRole('table', { name: 'Szafki w projekcie', hidden: true })).not.toBeVisible()
    expect(screen.getByText('1 szafka')).toBeVisible()
    expect(screen.getByText(/^Cena dla klienta: .* zł brutto$/)).toBeVisible()
    expect(screen.getByLabelText('Szerokość (mm)')).toBeVisible()
    expect(JSON.parse(localStorage.getItem('editor.collapsed')!)).toEqual(['project', 'cabinets', 'summary'])
    await userEvent.click(screen.getByRole('button', { name: 'Rozwiń Dane projektu' }))
    expect(screen.getByLabelText('Nazwa projektu')).toBeVisible()
    expect(screen.getByLabelText('Nazwa projektu')).toHaveValue('Kuchnia Nowak')
    cleanup()
    await renderEditor()
    expect(screen.getByRole('button', { name: 'Rozwiń Szafki' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rozwiń Podsumowanie' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Zwiń Dane projektu' })).toBeInTheDocument()
  })

  test('without browser storage every panel starts open and still collapses', async () => {
    localStorage.setItem('editor.collapsed', JSON.stringify(['cabinets']))
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const put = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    try {
      await renderEditor()
      for (const name of ['Dane projektu', 'Ustawienia projektu', 'Szafki', 'Pomieszczenie', 'Podsumowanie']) expect(screen.getByRole('button', { name: `Zwiń ${name}` })).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Zwiń Szafki' }))
      expect(screen.getByRole('table', { name: 'Szafki w projekcie', hidden: true })).not.toBeVisible()
    } finally {
      get.mockRestore()
      put.mockRestore()
    }
  })

  test('the plan shows the room width on wall A and its length on wall B', async () => {
    await renderEditor()
    const plan = await screen.findByRole('group', { name: 'Plan pomieszczenia' })
    expect(within(plan).getByText('A · 3600 mm')).toBeInTheDocument()
    expect(within(plan).getByText('B · 3000 mm')).toHaveAttribute('transform', expect.stringContaining('rotate(90'))
    expect(within(plan).getByText('C')).toBeInTheDocument()
    expect(within(plan).getByText('D')).toBeInTheDocument()
  })

  test('the rotate button on the plan turns the island like the toolbar button', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, island_x_mm: 1800, island_y_mm: 1500 })
    const plan = await screen.findByRole('group', { name: 'Plan pomieszczenia' })
    expect(within(plan).getByRole('button', { name: 'Obróć wyspę' })).toHaveTextContent('⟳')
    await userEvent.click(within(plan).getByRole('button', { name: 'Obróć wyspę' }))
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ island_rotation: 90 }), expect.anything(), [], [], [])
    await userEvent.click(within(screen.getByRole('group', { name: 'Plan pomieszczenia' })).getByRole('button', { name: 'Obróć wyspę' }))
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ island_rotation: 0 }), expect.anything(), [], [], [])
  })

  test('all island controls sit in one group', async () => {
    await renderEditor({ ...quote, island_x_mm: 1800, island_y_mm: 1500, items: [{ cabinet_id: 'c1', wall: null, offset_mm: null, island_side: 'a', height_mm: null }] })
    const group = await screen.findByRole('group', { name: 'Wyspa' })
    expect(group.tagName).toBe('FIELDSET')
    for (const name of ['Obróć wyspę', 'Wyśrodkuj', 'Usuń wyspę']) expect(within(group).getByRole('button', { name })).toBeInTheDocument()
    expect(within(group).getByLabelText('Od ściany D (mm)')).toBeInTheDocument()
    expect(within(group).getByLabelText('Od ściany A (mm)')).toBeInTheDocument()
    expect(within(group).getByText('600 × 510 mm')).toBeInTheDocument()
    expect(within(group).getByText(/Najwęższe przejście/)).toBeInTheDocument()
  })

  test('an empty island explains what to do next, and the plan names its sides', async () => {
    await renderEditor()
    await userEvent.click(await screen.findByRole('button', { name: 'Dodaj wyspę' }))
    expect(screen.getByText('Wyspa jest pusta — w kolumnie „Miejsce” wybierz dla szafki dolnej „Wyspa – strona A” (albo B, C, D) albo przeciągnij ją na wyspę.')).toBeInTheDocument()
    const plan = screen.getByRole('group', { name: 'Plan pomieszczenia' })
    expect(within(plan).getByText('Przeciągnij tu szafki dolne')).toBeInTheDocument()
    expect(within(plan).getAllByTestId(/^island-side-/).map((el) => el.textContent)).toEqual(['A', 'B', 'C', 'D'])
    await userEvent.selectOptions(screen.getByLabelText('Miejsce szafki 1'), 'Wyspa – strona A')
    expect(screen.queryByText(/Wyspa jest pusta/)).toBeNull()
    expect(within(plan).queryByText('Przeciągnij tu szafki dolne')).toBeNull()
    expect(screen.getByText('Strony A i C stoją plecami do siebie — po drugiej stronie wyspy możesz ustawić kolejny rząd (strona C).')).toBeInTheDocument()
  })

  test('without lower cabinets the empty island asks for them first', async () => {
    await renderEditor({ ...quote, items: [{ cabinet_id: 'c2', wall: 'north', offset_mm: 0, island_side: null, height_mm: null }] })
    await userEvent.click(await screen.findByRole('button', { name: 'Dodaj wyspę' }))
    expect(screen.getByText('Wyspa jest pusta — dodaj do projektu szafki dolne, a potem ustaw je na wyspie.')).toBeInTheDocument()
  })

  test('a cabinet dragged in the 3D view snaps like on the plan; archived quotes cannot be dragged', async () => {
    await renderEditor()
    await userEvent.click(await screen.findByRole('button', { name: 'Widok 3D' }))
    await userEvent.click(await screen.findByRole('button', { name: /^przeciągnij w 3D/ }))
    expect(within(itemRow(1)).getByText('Ściana B')).toHaveAttribute('data-offset-mm', '1200')
  })

  test('the 3D view of an archived quote is look-only', async () => {
    await renderEditor({ ...quote, status: 'archived', archived_at: '2026-10-16T10:00:00Z' })
    await userEvent.click(await screen.findByRole('button', { name: 'Widok 3D' }))
    expect(await screen.findByText('scena 3D')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^przeciągnij w 3D/ })).toBeNull()
  })

  test('each tall cabinet gets its own height in the quote; a new one repeats the last', async () => {
    const tall = { ...d60, id: 'c5', name: 'S60', cabinet_type: 'tall', depth_mm: 560 }
    refs.listCabinets.mockResolvedValue([d60, g60, old, quoteOnly, tall])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, items: [quote.items[0], { cabinet_id: 'c5', wall: 'north', offset_mm: 600, island_side: null, height_mm: 2350 }] })
    const first = await screen.findByLabelText('Wysokość szafki 2')
    expect(first).toHaveValue('2350')
    expect(screen.getByLabelText('Wysokość szafki 1')).toHaveValue('')
    await userEvent.selectOptions(screen.getByLabelText('Szafka ze słownika'), 'S60')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj do projektu' }))
    expect(screen.getByLabelText('Wysokość szafki 3')).toHaveValue('2350')
    await userEvent.clear(screen.getByLabelText('Wysokość szafki 3'))
    await userEvent.type(screen.getByLabelText('Wysokość szafki 3'), '900')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Wysokość słupka nr 3: od 1200 do 2800 mm')
    await userEvent.clear(screen.getByLabelText('Wysokość szafki 3'))
    await userEvent.type(screen.getByLabelText('Wysokość szafki 3'), '2100')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenCalledWith(
      'q1',
      expect.anything(),
      [
        expect.objectContaining({ cabinet_id: 'c1', height_mm: null }),
        expect.objectContaining({ cabinet_id: 'c5', height_mm: 2350 }),
        expect.objectContaining({ cabinet_id: 'c5', height_mm: 2100 }),
      ],
      [],
      [],
      [],
    )
  })

  test('hovering a cabinet on the plan or in 3D highlights its row; clicking selects it', async () => {
    await renderEditor({ ...quote, items: [quote.items[0], { cabinet_id: 'c1', wall: 'north', offset_mm: 1200, island_side: null, height_mm: null }] })
    const plan = await screen.findByRole('group', { name: 'Plan pomieszczenia' })
    const second = within(plan).getByRole('button', { name: 'Szafka 2: D60' })
    fireEvent.pointerEnter(second)
    expect(itemRow(2)).toHaveAttribute('data-highlighted', 'true')
    expect(itemRow(1)).not.toHaveAttribute('data-highlighted', 'true')
    fireEvent.pointerLeave(second)
    expect(itemRow(2)).not.toHaveAttribute('data-highlighted', 'true')

    fireEvent.pointerDown(second, { clientX: 10, clientY: 10, pointerId: 1 })
    fireEvent.pointerUp(plan.querySelector('svg')!, { clientX: 10, clientY: 10, pointerId: 1 })
    expect(itemRow(2)).toHaveAttribute('aria-selected', 'true')
    expect(second).toHaveAttribute('data-selected', 'true')
    await userEvent.keyboard('{Escape}')
    expect(itemRow(2)).toHaveAttribute('aria-selected', 'false')

    await userEvent.click(within(itemRow(1)).getByText('D60'))
    expect(itemRow(1)).toHaveAttribute('aria-selected', 'true')
    expect(within(plan).getByRole('button', { name: 'Szafka 1: D60' })).toHaveAttribute('data-selected', 'true')
    expect(itemRow(1)).toHaveTextContent('Ściana A')
    expect(itemRow(1)).not.toHaveTextContent('mm', { normalizeWhitespace: true } as never)

    await userEvent.click(await screen.findByRole('button', { name: 'Widok 3D' }))
    const in3d = await screen.findAllByRole('button', { name: /^szafka w 3D/ })
    await userEvent.hover(in3d[1])
    expect(itemRow(2)).toHaveAttribute('data-highlighted', 'true')
    await userEvent.click(in3d[1])
    expect(itemRow(2)).toHaveAttribute('aria-selected', 'true')
  })

  test('an open cabinet preview is closed with a button that says so', async () => {
    await renderEditor()
    await userEvent.click(await within(itemRow(1)).findByRole('button', { name: 'Podgląd' }))
    expect(screen.getByLabelText('Podgląd: D60')).toBeInTheDocument()
    await userEvent.click(within(itemRow(1)).getByRole('button', { name: 'Ukryj podgląd' }))
    expect(screen.queryByLabelText('Podgląd: D60')).toBeNull()
  })

  test('a topper stands on a lower or upper cabinet with its own height, on the plan and in 3D, and is left unplaced when its cabinet goes', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({
      ...quote,
      items: [
        { cabinet_id: 'c1', wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null },
        { cabinet_id: 'c2', wall: 'east', offset_mm: 0, island_side: null, height_mm: null, host_position: null },
      ],
    })
    await userEvent.selectOptions(await screen.findByLabelText('Szafka ze słownika'), 'Nadstawka 60')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj do projektu' }))
    const place = screen.getByLabelText('Miejsce szafki 3')
    expect(within(place).getAllByRole('option').map((o) => o.textContent)).toEqual(['— wybierz —', 'Na szafce 1', 'Na szafce 2'])
    expect(within(itemRow(3)).getByText('Na szafce 2', { selector: 'span' })).toBeInTheDocument()
    expect(within(itemRow(3)).getByText('Nadstawka')).toBeInTheDocument()
    expect(screen.getByLabelText('Wysokość szafki 3')).toHaveValue('360')
    expect(screen.getByRole('button', { name: 'Szafka 3: Nadstawka 60' })).toBeInTheDocument()

    await userEvent.selectOptions(place, 'Na szafce 1')
    expect(within(itemRow(3)).getByText('Na szafce 1', { selector: 'span' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Widok 3D' }))
    const in3d = await screen.findAllByRole('button', { name: /^szafka w 3D/ })
    expect(in3d.map((b) => b.getAttribute('data-bottom-mm'))).toEqual([null, null, '720'])

    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), [
      expect.objectContaining({ cabinet_id: 'c1', host_position: null }),
      expect.objectContaining({ cabinet_id: 'c2', host_position: null }),
      { cabinet_id: 'c5t', wall: null, offset_mm: null, island_side: null, height_mm: 360, host_position: 1 },
    ], [], [], [])

    await userEvent.click(screen.getByRole('button', { name: 'Usuń szafkę 1' }))
    expect(within(itemRow(2)).getByText('Nieustawiona')).toBeInTheDocument()
    expect(screen.getByLabelText('Miejsce szafki 2')).toHaveValue('')
  })

  test('a topper also stands on a tall cabinet, on top of the tall height in 3D', async () => {
    const tall = { ...d60, id: 'c5', name: 'S60', cabinet_type: 'tall', depth_mm: 560 }
    refs.listCabinets.mockResolvedValue([d60, g60, old, quoteOnly, topper, tall])
    await renderEditor({ ...quote, items: [{ cabinet_id: 'c5', wall: 'north', offset_mm: 0, island_side: null, height_mm: 2200, host_position: null }] })
    await userEvent.selectOptions(await screen.findByLabelText('Szafka ze słownika'), 'Nadstawka 60')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj do projektu' }))
    expect(within(screen.getByLabelText('Miejsce szafki 2')).getAllByRole('option').map((o) => o.textContent)).toEqual(['— wybierz —', 'Na szafce 1'])
    expect(within(itemRow(2)).getByText('Na szafce 1', { selector: 'span' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Widok 3D' }))
    const in3d = await screen.findAllByRole('button', { name: /^szafka w 3D/ })
    expect(in3d.map((b) => b.getAttribute('data-bottom-mm'))).toEqual([null, '2200'])
  })

  test('a pawlacz hangs at a wall above the tall cabinets with its own height, without colliding with them', async () => {
    const tall = { ...d60, id: 'c5', name: 'S60', cabinet_type: 'tall', depth_mm: 560 }
    const pawlacz = { ...d60, id: 'c6', name: 'P60', cabinet_type: 'overhead', depth_mm: 560 }
    refs.listCabinets.mockResolvedValue([d60, tall, pawlacz])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, items: [{ cabinet_id: 'c5', wall: 'north', offset_mm: 0, island_side: null, height_mm: 2200, host_position: null }] })
    await userEvent.selectOptions(await screen.findByLabelText('Szafka ze słownika'), 'P60')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj do projektu' }))
    expect(within(itemRow(2)).getByText('Pawlacz')).toBeInTheDocument()
    expect(screen.getByLabelText('Wysokość szafki 2')).toHaveValue('400')
    expect(within(itemRow(2)).getByText('Ściana A')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Widok 3D' }))
    const in3d = await screen.findAllByRole('button', { name: /^szafka w 3D/ })
    expect(in3d.map((b) => b.getAttribute('data-bottom-mm'))).toEqual([null, '2200'])
    await userEvent.clear(screen.getByLabelText('Wysokość szafki 2'))
    await userEvent.type(screen.getByLabelText('Wysokość szafki 2'), '100')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Wysokość pawlacza nr 2: od 150 do 1200 mm')).toBeInTheDocument()
  })

  test('a topper needs a height of 150–1200 mm and each cabinet holds one topper', async () => {
    await renderEditor({
      ...quote,
      items: [
        { cabinet_id: 'c1', wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null },
        { cabinet_id: 'c5t', wall: null, offset_mm: null, island_side: null, height_mm: 360, host_position: 1 },
      ],
    })
    expect(await within(itemRow(2)).findByText('Na szafce 1', { selector: 'span' })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Szafka ze słownika'), 'Nadstawka 60')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj do projektu' }))
    expect(within(screen.getByLabelText('Miejsce szafki 3')).getAllByRole('option').map((o) => o.textContent)).toEqual(['— wybierz —'])
    expect(within(itemRow(3)).getByText('Nieustawiona')).toBeInTheDocument()
    const height = screen.getByLabelText('Wysokość szafki 2')
    await userEvent.clear(height)
    await userEvent.type(height, '100')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Wysokość nadstawki nr 2: od 150 do 1200 mm')).toBeInTheDocument()
    expect(quotesApi.saveQuote).not.toHaveBeenCalled()
  })

  test('the cabinet type sits left of the dictionary picker and narrows it', async () => {
    await renderEditor()
    const picker = await screen.findByLabelText('Szafka ze słownika')
    const type = screen.getByLabelText('Typ szafki')
    expect(type.compareDocumentPosition(picker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(type).getAllByRole('option').map((o) => o.textContent)).toEqual(['Wszystkie typy', 'Dolna', 'Górna', 'Słupek', 'Nadstawka', 'Pawlacz', 'Zmywarka'])
    const names = () => within(picker).getAllByRole('option').map((o) => o.textContent)
    expect(names()).toEqual(['— wybierz —', 'D60', 'G60', 'Nadstawka 60'])
    await userEvent.selectOptions(picker, 'D60')
    await userEvent.selectOptions(type, 'Górna')
    expect(names()).toEqual(['— wybierz —', 'G60'])
    expect(picker).toHaveValue('')
    await userEvent.selectOptions(type, 'Nadstawka')
    expect(names()).toEqual(['— wybierz —', 'Nadstawka 60'])
  })

  test('dragging on the plan or in 3D makes a cabinet stick to a neighbour within 10 cm', async () => {
    const at = (wall: string, offset_mm: number) => ({ cabinet_id: 'c1', wall, offset_mm, island_side: null, height_mm: null, host_position: null })
    await renderEditor({ ...quote, items: [at('north', 0), at('north', 2000), at('east', 1850)] })
    const plan = await screen.findByRole('group', { name: 'Plan pomieszczenia' })
    const svg = plan.querySelector('svg')!
    svg.getBoundingClientRect = () => ({ left: -200, top: -200, width: 4000, height: 3400, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerDown(within(plan).getByRole('button', { name: 'Szafka 1: D60' }), { clientX: 300, clientY: 250, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 1650, clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 1650, clientY: 100, pointerId: 1 })
    expect(within(itemRow(1)).getByText('Ściana A')).toHaveAttribute('data-offset-mm', '1400')

    await userEvent.click(screen.getByRole('button', { name: 'Widok 3D' }))
    await userEvent.click((await screen.findAllByRole('button', { name: /^przeciągnij w 3D/ }))[0])
    expect(within(itemRow(1)).getByText('Ściana B')).toHaveAttribute('data-offset-mm', '1250')
  })

  test('a custom cabinet takes any accessories, drawers and panels, is priced, summed up apart and saved', async () => {
    refs.listDrawers.mockResolvedValue([{ id: 'd1', name: 'Niska Blum', back_height_mm: 84, is_active: true, accessories: [runner] }])
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 },
      { id: 'p2', name: 'Płyta dąb', price: 110, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 },
    ])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items, custom) => ({ ...quote, ...fields, items, custom_cabinets: custom }))
    await renderEditor()
    await userEvent.click(await screen.findByRole('button', { name: 'Element dodatkowy' }))
    let dialog = screen.getByRole('dialog', { name: 'Element dodatkowy' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Podaj nazwę szafki')
    await userEvent.type(within(dialog).getByLabelText('Nazwa'), 'Obudowa lodówki')

    await userEvent.click(within(dialog).getByRole('button', { name: 'Dodaj akcesorium' }))
    expect(within(dialog).getByLabelText('Akcesorium 1')).toBeDisabled()
    await userEvent.selectOptions(within(dialog).getByLabelText('Typ akcesorium 1'), 'Zawiasy')
    expect(within(within(dialog).getByLabelText('Akcesorium 1')).getAllByRole('option').map((o) => o.textContent)).not.toContain('Nóżka')
    await userEvent.selectOptions(within(dialog).getByLabelText('Akcesorium 1'), 'Zawias')
    await userEvent.clear(within(dialog).getByLabelText('Ilość akcesorium 1'))
    await userEvent.type(within(dialog).getByLabelText('Ilość akcesorium 1'), '4')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Dodaj akcesorium' }))
    expect(within(within(dialog).getByLabelText('Typ akcesorium 2')).queryByRole('option', { name: 'Zawiasy' })).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń akcesorium 2' }))

    await userEvent.click(within(dialog).getByRole('button', { name: 'Dodaj szufladę' }))
    await userEvent.selectOptions(within(dialog).getByLabelText('Szuflada 1'), 'Niska Blum')
    await userEvent.clear(within(dialog).getByLabelText('Liczba szuflad 1'))
    await userEvent.type(within(dialog).getByLabelText('Liczba szuflad 1'), '2')

    await userEvent.click(within(dialog).getByRole('button', { name: 'Dodaj formatkę' }))
    await userEvent.selectOptions(within(dialog).getByLabelText('Płyta formatki 1'), 'Płyta dąb')
    await userEvent.type(within(dialog).getByLabelText('Długość formatki 1 (mm)'), '6000')
    await userEvent.type(within(dialog).getByLabelText('Szerokość formatki 1 (mm)'), '560')
    await userEvent.clear(within(dialog).getByLabelText('Sztuk formatki 1'))
    await userEvent.type(within(dialog).getByLabelText('Sztuk formatki 1'), '2')
    expect(within(dialog).getByLabelText('Okleina na długości formatki 1')).toHaveValue('0')
    await userEvent.selectOptions(within(dialog).getByLabelText('Okleina na długości formatki 1'), '2')
    await userEvent.selectOptions(within(dialog).getByLabelText('Okleina na szerokości formatki 1'), '1')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Formatka 1: wymiary od 1 do 5000 mm')
    await userEvent.clear(within(dialog).getByLabelText('Długość formatki 1 (mm)'))
    await userEvent.type(within(dialog).getByLabelText('Długość formatki 1 (mm)'), '2100')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    const table = screen.getByRole('table', { name: 'Elementy dodatkowe' })
    const row = within(table).getAllByRole('row')[1]
    expect(within(row).getAllByRole('cell').map(cellText)).toEqual(['N1', 'Obudowa lodówki', 'akcesoria: 1 · szuflady: 2 · formatki: 2', '500,00 zł netto 406,50 zł', expect.any(String)])
    expect(summaryRow('Akcesoria').net).toBe('172,00 zł')
    expect(summaryRow('Korpus').details).toContain('Elementy dodatkowe: 2 szt. · 2,35 m² × 110,00 zł/m² netto · Płyta dąb · ≈ 1 arkusz (2800 × 2070)')
    expect(summaryRow('Korpus').net).toBe('372,10 zł')
    await userEvent.click(screen.getByRole('button', { name: 'Pokaż szafki' }))
    const groups = screen.getByRole('table', { name: 'Szafki w projekcie — podsumowanie' })
    expect(within(groups).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map(cellText))).toEqual([
      ['Standardowe', '1', '7', '1,42', '24,00 zł', '113,60 zł', '137,60 zł'],
      ['Elementy dodatkowe', '1', '2', '2,35', '148,00 zł', '258,50 zł', '406,50 zł'],
    ])

    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), expect.anything(), [
      {
        name: 'Obudowa lodówki',
        accessories: [{ accessory_id: 'a1', quantity: 4 }],
        drawers: [{ drawer_id: 'd1', quantity: 2 }],
        panels: [{ plate_category_id: 'p2', length_mm: 2100, width_mm: 560, quantity: 2, edges_length: 2, edges_width: 1 }],
      },
    ], [], [])

    await userEvent.click(await screen.findByRole('button', { name: 'Edytuj element dodatkowy 1' }))
    dialog = screen.getByRole('dialog', { name: 'Element dodatkowy' })
    expect(within(dialog).getByLabelText('Nazwa')).toHaveValue('Obudowa lodówki')
    expect(within(dialog).getByLabelText('Typ akcesorium 1')).toHaveDisplayValue('Zawiasy')
    expect(within(dialog).getByLabelText('Akcesorium 1')).toHaveDisplayValue('Zawias')
    expect(within(dialog).getByLabelText('Sztuk formatki 1')).toHaveValue('2')
    expect(within(dialog).getByLabelText('Okleina na długości formatki 1')).toHaveValue('2')
    await userEvent.clear(within(dialog).getByLabelText('Nazwa'))
    await userEvent.type(within(dialog).getByLabelText('Nazwa'), 'Obudowa zmywarki')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(within(screen.getByRole('table', { name: 'Elementy dodatkowe' })).getByText('Obudowa zmywarki')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Usuń element dodatkowy 1' }))
    expect(screen.queryByRole('table', { name: 'Elementy dodatkowe' })).toBeNull()
  })

  test('the header says who created the quote and who saved it last, with the full save history on demand', async () => {
    await renderEditor({
      ...quote,
      saves: [
        { saved_at: '2026-10-17T12:05:00Z', saved_by_email: 'stolarz@x.pl' },
        { saved_at: '2026-10-16T08:00:00Z', saved_by_email: 'admin@x.pl' },
      ],
    })
    expect(topBar().getByText('Utworzono 15.10.2026 · admin@x.pl')).toBeInTheDocument()
    expect(topBar().getByText('Ostatnio zapisano 17.10.2026, 14:05 · stolarz@x.pl')).toBeInTheDocument()
    await userEvent.click(topBar().getByRole('button', { name: 'Historia zapisów (2)' }))
    const list = topBar().getByRole('list', { name: 'Historia zapisów' })
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['17.10.2026, 14:05 · stolarz@x.pl', '16.10.2026, 10:00 · admin@x.pl'])
    await userEvent.click(topBar().getByRole('button', { name: 'Ukryj historię zapisów' }))
    expect(topBar().queryByRole('list', { name: 'Historia zapisów' })).toBeNull()
  })

  test('a quote never saved says so instead of a last save', async () => {
    await renderEditor({ ...quote, saves: [] })
    expect(topBar().getByText('Jeszcze nie zapisano')).toBeInTheDocument()
    expect(topBar().queryByRole('button', { name: /^Historia zapisów/ })).toBeNull()
  })

  test('the project actions repeat below the summary; saving from there saves and reports next to them', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items, saves: [{ saved_at: '2026-10-17T12:05:00Z', saved_by_email: 'stolarz@x.pl' }] }))
    await renderEditor()
    const bottomBar = () => within(screen.getByRole('region', { name: 'Akcje projektu (dół)' }))
    const summary = screen.getByRole('table', { name: 'Podsumowanie projektu' })
    expect(summary.compareDocumentPosition(screen.getByRole('region', { name: 'Akcje projektu (dół)' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const labels = (name: string) => [...screen.getByRole('region', { name }).querySelectorAll('button, a')].map((b) => b.textContent)
    expect(labels('Akcje projektu (dół)')).toEqual(labels('Akcje projektu'))
    expect(bottomBar().getByRole('button', { name: 'Zapisz zmiany' })).toBeDisabled()

    await userEvent.clear(screen.getByLabelText('Blat (m bieżące)'))
    await userEvent.type(screen.getByLabelText('Blat (m bieżące)'), '3,6')
    expect(bottomBar().getByText('Niezapisane zmiany')).toBeInTheDocument()
    expect(bottomBar().getByRole('button', { name: 'Oznacz jako gotowy do realizacji' })).toBeDisabled()
    await userEvent.click(bottomBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenCalledTimes(1)
    expect(quotesApi.saveQuote.mock.calls[0][1]).toMatchObject({ worktop_m: 3.6 })
    expect(await screen.findByRole('status')).toHaveTextContent('Zapisano')
    expect(screen.getByRole('region', { name: 'Akcje projektu (dół)' }).compareDocumentPosition(screen.getByRole('status')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(bottomBar().getByText('Ostatnio zapisano 17.10.2026, 14:05 · stolarz@x.pl')).toBeInTheDocument()
    expect(bottomBar().getByRole('button', { name: 'Zapisz zmiany' })).toBeDisabled()

    await userEvent.click(bottomBar().getByRole('button', { name: 'Wycofaj' }))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })

  test('internal notes sit between the room and the summary, are saved with the project and collapse to their first line', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, notes: 'Klient prosi o telefon przed montażem\nWinda w budynku' })
    const notes = screen.getByRole('textbox', { name: 'Notatki do projektu' })
    expect(notes).toHaveValue('Klient prosi o telefon przed montażem\nWinda w budynku')
    expect(notes).not.toHaveAttribute('readonly')
    const room = screen.getByRole('button', { name: 'Zwiń Pomieszczenie' })
    const summary = screen.getByRole('button', { name: 'Zwiń Podsumowanie' })
    expect(room.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(notes.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(topBar().getByRole('button', { name: 'Zapisz zmiany' })).toBeDisabled()

    await userEvent.type(notes, '{Enter}Kod do bramy 1234')
    expect(topBar().getByText('Niezapisane zmiany')).toBeInTheDocument()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote.mock.calls[0][1]).toMatchObject({ notes: 'Klient prosi o telefon przed montażem\nWinda w budynku\nKod do bramy 1234' })
    expect(await screen.findByRole('status')).toHaveTextContent('Zapisano')
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Zwiń Notatki' }))
    expect(screen.getByRole('textbox', { name: 'Notatki do projektu', hidden: true })).not.toBeVisible()
    expect(screen.getByText('Klient prosi o telefon przed montażem')).toBeVisible()
    expect(JSON.parse(localStorage.getItem('editor.collapsed')!)).toEqual(['notes'])
    cleanup()
    await renderEditor({ ...quote, notes: '' })
    expect(screen.getByRole('button', { name: 'Rozwiń Notatki' })).toBeInTheDocument()
    expect(screen.getByText('Brak notatek')).toBeVisible()
  })

  test('notes of a project that cannot be edited are read-only', async () => {
    await renderEditor({ ...quote, status: 'archived', archived_at: '2026-10-16T10:00:00Z', notes: 'Stara notatka' })
    const notes = screen.getByRole('textbox', { name: 'Notatki do projektu' })
    expect(notes).toHaveAttribute('readonly')
    await userEvent.type(notes, ' zmiana')
    expect(notes).toHaveValue('Stara notatka')
    expect(topBar().queryByRole('button', { name: 'Zapisz zmiany' })).toBeNull()
  })

  test('a lower or upper cabinet can override the quote height in its row; empty means the quote height', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, items: [quote.items[0], { cabinet_id: 'c2', wall: 'east', offset_mm: 0, island_side: null, height_mm: null, host_position: null }] })
    const lowerHeight = await screen.findByLabelText('Wysokość szafki 1')
    expect(lowerHeight).toHaveValue('')
    expect(lowerHeight).toHaveAttribute('placeholder', '720')
    expect(screen.getByLabelText('Wysokość szafki 2')).toHaveAttribute('placeholder', '720')
    const formatki = () => summaryRow('Korpus').details
    const before = formatki()
    await userEvent.type(lowerHeight, '1300')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Wysokość szafki dolnej nr 1: od 300 do 1200 mm')).toBeInTheDocument()
    expect(quotesApi.saveQuote).not.toHaveBeenCalled()
    await userEvent.clear(lowerHeight)
    await userEvent.type(lowerHeight, '860')
    expect(formatki()).not.toBe(before)
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith(
      'q1',
      expect.anything(),
      [expect.objectContaining({ cabinet_id: 'c1', height_mm: 860 }), expect.objectContaining({ cabinet_id: 'c2', height_mm: null })],
      [],
      [],
      [],
    )
  })

  test('a dishwasher front reaches the floor, takes the lower group materials, has no plinth or visible side and can stand on the island', async () => {
    const z60 = { ...d60, id: 'c6', name: 'Zmywarka 60', cabinet_type: 'dishwasher', sections: [], accessories: [] }
    refs.listCabinets.mockResolvedValue([d60, g60, z60])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, plinth_height_mm: 100, items: [quote.items[0], { cabinet_id: 'c6', wall: 'north', offset_mm: 600, island_side: null, height_mm: null, host_position: null }] })
    const height = await screen.findByLabelText('Wysokość szafki 2')
    expect(height).toHaveAttribute('placeholder', '820')
    expect(screen.getByLabelText('Szerokość szafki 2')).toHaveAttribute('placeholder', '600')
    expect(screen.queryByLabelText('Głębokość szafki 2')).toBeNull()
    expect(within(itemRow(2)).getByText('Gł.').parentElement).toHaveTextContent('Gł.510')
    expect(height).toHaveAttribute('title', 'Puste = wysokość z ustawień projektu')
    expect(summaryRow('Cokół').details).toContain('0,6 mb × 100 mm = 0,06 m²')
    expect(summaryRow('Cokół').details).toContain('Nie wybrano materiału frontów — wybierz go w Ustawieniach projektu.')

    await userEvent.click(screen.getByRole('button', { name: 'Materiały według grup' }))
    await userEvent.selectOptions(within(screen.getByRole('table', { name: 'Materiały według grup' })).getByLabelText('Dolne — Fronty'), 'Płyta biała')
    await cabinetAction('Materiały', 2)
    const dialog = screen.getByRole('dialog', { name: 'Materiały: Zmywarka 60' })
    expect(within(within(dialog).getByLabelText('Fronty')).getByRole('option', { selected: true })).toHaveTextContent('z grupy: Płyta biała')
    expect(within(dialog).queryByLabelText('Widoczny bok')).toBeNull()
    expect(within(dialog).queryByLabelText('Szuflady')).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }))

    await userEvent.click(screen.getByRole('button', { name: 'Dodaj wyspę' }))
    expect(within(screen.getByLabelText('Miejsce szafki 2')).getByRole('option', { name: 'Wyspa – strona A' })).toBeInTheDocument()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), [expect.objectContaining({ cabinet_id: 'c1' }), expect.objectContaining({ cabinet_id: 'c6', height_mm: null })], [], [], [])
  })

  test('extra services are added under the cabinets at the dictionary price of the project date, priced in the summary and saved', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items, custom, services) => ({ ...quote, ...fields, items, custom_cabinets: custom, services }))
    await renderEditor()
    const panel = () => screen.getByRole('table', { name: 'Usługi dodatkowe w projekcie' })
    expect(screen.getByText('Brak usług dodatkowych w projekcie.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj usługę' }))
    const select = screen.getByLabelText('Usługa 1')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['— wybierz —', 'Frezowanie kratki (szt.)', 'Gięty element (mb)'])
    await userEvent.selectOptions(select, 'k')
    expect(screen.getByLabelText('Cena netto usługi 1')).toHaveValue('150,00')
    expect(within(panel()).getByText('brutto 184,50 zł')).toBeInTheDocument()
    expect(within(panel()).getByText('szt.')).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('Ilość usługi 1'))
    await userEvent.type(screen.getByLabelText('Ilość usługi 1'), '2')
    await userEvent.type(screen.getByLabelText('Uwagi do usługi 1'), 'w cokole')
    expect(summaryRow('Frezowanie kratki')).toEqual({ details: '2 szt. × 150,00 zł netto w cokole', net: '300,00 zł', gross: '369,00 zł' })
    expect(summaryRow('Suma kosztów')).toMatchObject({ net: '937,60 zł', gross: '1153,25 zł' })

    await userEvent.click(screen.getByRole('button', { name: 'Dodaj usługę' }))
    expect(within(screen.getByLabelText('Usługa 2')).getAllByRole('option').map((o) => o.textContent)).toEqual(['— wybierz —', 'Gięty element (mb)'])
    expect(screen.getByRole('button', { name: 'Dodaj usługę' })).toBeDisabled()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Usługa dodatkowa 2: wybierz usługę z cennika')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Usuń usługę 2' }))
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), expect.anything(), [], [{ service_id: 'k', quantity: 2, price: 150, vat_rate: 23, note: 'w cokole' }], [])
    expect(await screen.findByText('Zapisano')).toBeInTheDocument()
    expect(topBar().getByRole('button', { name: 'Zapisz zmiany' })).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Zwiń Usługi dodatkowe' }))
    expect(screen.getByText('1 usługa')).toBeInTheDocument()
  })

  test('extra services report a wrong quantity or price in Polish; a pinned price stays when the price date moves', async () => {
    await renderEditor({ ...quote, services: [{ service_id: 'k', quantity: 1, price: 120, vat_rate: 23, note: '' }, { service_id: 'w', quantity: 2, price: 50, vat_rate: 23, note: '' }] })
    expect(screen.getByLabelText('Cena netto usługi 1')).toHaveValue('120,00')
    expect(topBar().getByRole('button', { name: 'Zapisz zmiany' })).toBeDisabled()
    expect(within(screen.getByLabelText('Usługa 2')).getAllByRole('option').map((o) => o.textContent)).toContain('Stara usługa (godz.)')
    expect(within(screen.getByLabelText('Usługa 1')).getAllByRole('option').map((o) => o.textContent)).not.toContain('Stara usługa (godz.)')
    fireEvent.change(screen.getByLabelText('Data cen materiałów'), { target: { value: '2026-02-01' } })
    expect(screen.getByLabelText('Cena netto usługi 1')).toHaveValue('120,00')
    for (const [quantity, message] of [['0', 'Usługa „Frezowanie kratki”: ilość od 0,01 do 9999'], ['10000', 'Usługa „Frezowanie kratki”: ilość od 0,01 do 9999'], ['1,005', 'Usługa „Frezowanie kratki”: ilość od 0,01 do 9999']]) {
      await userEvent.clear(screen.getByLabelText('Ilość usługi 1'))
      await userEvent.type(screen.getByLabelText('Ilość usługi 1'), quantity)
      await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
      expect(screen.getByText(message)).toBeInTheDocument()
    }
    await userEvent.clear(screen.getByLabelText('Ilość usługi 1'))
    await userEvent.type(screen.getByLabelText('Ilość usługi 1'), '1')
    await userEvent.clear(screen.getByLabelText('Cena netto usługi 1'))
    await userEvent.type(screen.getByLabelText('Cena netto usługi 1'), 'abc')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Usługa „Frezowanie kratki”: podaj cenę netto, np. 150,00')).toBeInTheDocument()
    expect(quotesApi.saveQuote).not.toHaveBeenCalled()
    await userEvent.selectOptions(screen.getByLabelText('Usługa 1'), 'g')
    expect(screen.getByLabelText('Cena netto usługi 1')).toHaveValue('90,00')
  })

  test('without quotes.extra_services the services are read-only, and the section is hidden when there are none', async () => {
    permission.denied.add('quotes.extra_services')
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    const saved = [{ service_id: 'k', quantity: 2, price: 150, vat_rate: 23, note: 'od frontu' }]
    await renderEditor({ ...quote, services: saved })
    expect(screen.getByLabelText('Usługa 1')).toBeDisabled()
    expect(screen.getByLabelText('Ilość usługi 1')).toBeDisabled()
    expect(screen.getByLabelText('Cena netto usługi 1')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Dodaj usługę' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Usuń usługę 1' })).toBeNull()
    await userEvent.type(screen.getByLabelText('Klient'), ' Jr')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), expect.anything(), [], saved, [])
    cleanup()
    await renderEditor()
    expect(screen.queryByRole('button', { name: /Usługi dodatkowe/ })).toBeNull()
  })

  test('extra panels are entered by hand right under the cabinets, priced through the material, banding and cutting rows and the cut list, and saved', async () => {
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 },
      { id: 'f1', name: 'Front biały', price: 100, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'front' },
    ])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items, custom, services, panels) => ({ ...quote, ...fields, items, custom_cabinets: custom, services, panels }))
    await renderEditor({ ...quote, items: [], worktop_category_id: null, front_plate_id: 'f1', edge_banding_price: 3.5, pvc_edge_price: 1.5, panel_cutting_price: 4, services_vat_rate: 8 })
    const heading = screen.getByRole('heading', { name: 'Formatki dodatkowe' })
    expect(screen.getByRole('table', { name: 'Szafki w projekcie' }).compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(heading.compareDocumentPosition(screen.getByRole('heading', { name: 'Usługi dodatkowe' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Brak formatek dodatkowych.')).toBeInTheDocument()
    expect(topBar().getByRole('button', { name: 'Zapisz zmiany' })).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Dodaj formatkę' }))
    expect(topBar().getByText('Niezapisane zmiany')).toBeInTheDocument()
    expect(screen.getByLabelText('Ilość formatki 1')).toHaveValue('1')
    expect(screen.getByLabelText('Okleina na długości formatki 1')).toHaveValue('0')
    expect(screen.getByLabelText('Okleina na szerokości formatki 1')).toHaveValue('0')
    expect(within(screen.getByLabelText('Materiał formatki 1')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Korpus', 'Fronty', 'Plecy', 'Szuflady'])
    expect(screen.getByLabelText('Materiał formatki 1')).toHaveValue('carcass')
    await userEvent.type(screen.getByLabelText('Nazwa formatki 1'), 'Blenda')
    await userEvent.type(screen.getByLabelText('Długość formatki 1'), '720')
    await userEvent.type(screen.getByLabelText('Szerokość formatki 1'), '100')
    await userEvent.clear(screen.getByLabelText('Ilość formatki 1'))
    await userEvent.type(screen.getByLabelText('Ilość formatki 1'), '2')
    await userEvent.selectOptions(screen.getByLabelText('Okleina na długości formatki 1'), '2')
    await userEvent.selectOptions(screen.getByLabelText('Materiał formatki 1'), 'front')

    expect(summaryRow('Fronty')).toEqual({ details: '2 szt. · 0,14 m² × 100,00 zł/m² netto Front biały · ≈ 1 arkusz (2800 × 2070)', net: '14,00 zł', gross: '17,22 zł' })
    expect(summaryRow('Oklejanie')).toEqual({ details: '2,88 mb × (3,50 + 1,50) zł/mb netto', net: '14,40 zł', gross: '15,55 zł' })
    expect(summaryRow('Cięcie')).toEqual({ details: '2 szt. × 4,00 zł netto', net: '8,00 zł', gross: '8,64 zł' })
    expect(summaryRow('Suma kosztów')).toMatchObject({ net: '36,40 zł', gross: '41,41 zł' })
    await userEvent.click(screen.getByRole('button', { name: 'Pokaż formatki' }))
    const cut = within(screen.getByRole('table', { name: 'Formatki w projekcie' })).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map(cellText))
    expect(cut).toEqual([['Blenda', '720 × 100', '18', '2', '0,14', '', '17,71 zł', '14,40 zł']])

    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), [], [], [], [{ name: 'Blenda', length_mm: 720, width_mm: 100, quantity: 2, edges_length: 2, edges_width: 0, role: 'front' }])
    expect(await screen.findByText('Zapisano')).toBeInTheDocument()
    expect(topBar().getByRole('button', { name: 'Zapisz zmiany' })).toBeDisabled()
    expect(screen.getByLabelText('Nazwa formatki 1')).toHaveValue('Blenda')

    await userEvent.click(screen.getByRole('button', { name: 'Zwiń Formatki dodatkowe' }))
    expect(screen.getByText('1 formatka')).toBeInTheDocument()
  })

  test('extra panels report each wrong field in Polish before saving, and a removed row is not sent', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items, custom, services, panels) => ({ ...quote, ...fields, items, custom_cabinets: custom, services, panels }))
    await renderEditor()
    const save = () => userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    const enter = async (label: string, value: string) => {
      await userEvent.clear(screen.getByLabelText(label))
      if (value) await userEvent.type(screen.getByLabelText(label), value)
    }
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj formatkę' }))
    for (const [label, value, message] of [
      ['Ilość formatki 1', '0', 'Formatka dodatkowa 1: podaj nazwę'],
      ['Nazwa formatki 1', '   ', 'Formatka dodatkowa 1: podaj nazwę'],
      ['Nazwa formatki 1', 'x'.repeat(61), 'Formatka dodatkowa 1: nazwa do 60 znaków'],
      ['Nazwa formatki 1', ' Półka ', 'Formatka dodatkowa 1: długość od 10 do 3000 mm'],
      ['Długość formatki 1', '9', 'Formatka dodatkowa 1: długość od 10 do 3000 mm'],
      ['Długość formatki 1', '3001', 'Formatka dodatkowa 1: długość od 10 do 3000 mm'],
      ['Długość formatki 1', '56,4', 'Formatka dodatkowa 1: długość od 10 do 3000 mm'],
      ['Długość formatki 1', '564', 'Formatka dodatkowa 1: szerokość od 10 do 3000 mm'],
      ['Szerokość formatki 1', '3001', 'Formatka dodatkowa 1: szerokość od 10 do 3000 mm'],
      ['Szerokość formatki 1', '300', 'Formatka dodatkowa 1: ilość od 1 do 999'],
      ['Ilość formatki 1', '1000', 'Formatka dodatkowa 1: ilość od 1 do 999'],
    ]) {
      await enter(label, value)
      await save()
      expect(screen.getByText(message), `${label} = ${value}`).toBeInTheDocument()
    }
    await enter('Ilość formatki 1', '3')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj formatkę' }))
    await save()
    expect(screen.getByText('Formatka dodatkowa 2: podaj nazwę')).toBeInTheDocument()
    expect(quotesApi.saveQuote).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Usuń formatkę 2' }))
    expect(screen.queryByLabelText('Nazwa formatki 2')).toBeNull()
    await save()
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), expect.anything(), [], [], [{ name: 'Półka', length_mm: 564, width_mm: 300, quantity: 3, edges_length: 0, edges_width: 0, role: 'carcass' }])
    expect(await screen.findByText('Zapisano')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Usuń formatkę 1' }))
    expect(screen.getByText('Brak formatek dodatkowych.')).toBeInTheDocument()
    await save()
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), expect.anything(), [], [], [])
  })

  test('saved extra panels round-trip unchanged and mark the project changed only when edited; a locked project shows them read-only', async () => {
    const saved = [
      { name: 'Blenda', length_mm: 720, width_mm: 100, quantity: 2, edges_length: 2, edges_width: 0, role: 'front' },
      { name: 'Półka', length_mm: 564, width_mm: 300, quantity: 3, edges_length: 1, edges_width: 0, role: 'drawer' },
    ]
    await renderEditor({ ...quote, panels: saved })
    expect(screen.getByLabelText('Nazwa formatki 2')).toHaveValue('Półka')
    expect(screen.getByLabelText('Długość formatki 2')).toHaveValue('564')
    expect(screen.getByLabelText('Okleina na długości formatki 2')).toHaveValue('1')
    expect(screen.getByLabelText('Materiał formatki 2')).toHaveValue('drawer')
    expect(topBar().getByRole('button', { name: 'Zapisz zmiany' })).toBeDisabled()
    await userEvent.clear(screen.getByLabelText('Ilość formatki 1'))
    await userEvent.type(screen.getByLabelText('Ilość formatki 1'), '4')
    expect(topBar().getByText('Niezapisane zmiany')).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('Ilość formatki 1'))
    await userEvent.type(screen.getByLabelText('Ilość formatki 1'), '2')
    expect(topBar().getByRole('button', { name: 'Zapisz zmiany' })).toBeDisabled()
    await userEvent.selectOptions(screen.getByLabelText('Okleina na szerokości formatki 2'), '1')
    expect(topBar().getByText('Niezapisane zmiany')).toBeInTheDocument()

    cleanup()
    await renderEditor({ ...quote, status: 'archived', archived_at: '2026-10-16T10:00:00Z', panels: saved })
    for (const label of ['Nazwa', 'Długość', 'Szerokość', 'Ilość', 'Okleina na długości', 'Okleina na szerokości', 'Materiał']) {
      expect(screen.getByLabelText(`${label} formatki 1`), label).toBeDisabled()
    }
    expect(screen.queryByRole('button', { name: 'Dodaj formatkę' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Usuń formatkę 1' })).toBeNull()
    cleanup()
    await renderEditor({ ...quote, status: 'in_production', production_started_at: '2026-10-20T10:00:00Z' })
    expect(screen.getByText('Brak formatek dodatkowych.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Dodaj formatkę' })).toBeNull()
  })

  test('a client discount lowers the client price and is saved with the quote; the offer opens from the editor', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    expect(await topBar().findByRole('link', { name: 'Oferta dla klienta' })).toHaveAttribute('href', '/admin/projekty/q1/oferta')
    const discount = screen.getByLabelText('Rabat dla klienta (%)')
    expect(discount).toHaveValue('0')
    expect(screen.queryByText('Cena po rabacie')).toBeNull()
    await userEvent.clear(discount)
    await userEvent.type(discount, '10')
    expect(summaryRow('Rabat 10%')).toMatchObject({ net: '−127,52 zł', gross: '−156,85 zł' })
    expect(summaryRow('Cena po rabacie')).toMatchObject({ net: '1147,68 zł', gross: '1411,65 zł' })
    await userEvent.clear(discount)
    await userEvent.type(discount, '100')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Rabat: od 0 do 99,99 %')).toBeInTheDocument()
    await userEvent.clear(discount)
    await userEvent.type(discount, '7,5')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ discount_pct: 7.5, coefficient: 2 }), expect.anything(), [], [], [])
  })

  test('raising accessories above the dictionary keeps the dictionary ones and saves only the extra pieces', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    expect(summaryRow('Akcesoria').net).toBe('24,00 zł')
    await cabinetAction('Akcesoria', 1)
    const dialog = screen.getByRole('dialog', { name: 'Akcesoria: D60' })
    expect(within(dialog).getByText('Ze słownika: Zawias × 2')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Akcesorium 1', { exact: true })).toHaveDisplayValue('Zawias')
    expect(within(dialog).getByLabelText('Ilość akcesorium 1')).toHaveValue('2')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Dodaj akcesorium' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Wybierz akcesorium w pozycji 2')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń akcesorium 2' }))
    await userEvent.clear(within(dialog).getByLabelText('Ilość akcesorium 1'))
    await userEvent.type(within(dialog).getByLabelText('Ilość akcesorium 1'), '5')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(within(itemRow(1)).getByText('+3 akcesoria')).toBeInTheDocument()
    expect(summaryRow('Akcesoria').net).toBe('60,00 zł')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    const [saved] = quotesApi.saveQuote.mock.lastCall![2]
    expect(saved).toMatchObject({ cabinet_id: 'c1', extra_accessories: [{ accessory_id: 'a1', quantity: 3 }] })
    expect(saved.own_accessories).toBeUndefined()
  })

  test('accessory rows pick a type first and then offer only accessories of that type', async () => {
    refs.listAccessories.mockResolvedValue([
      { id: 'a1', name: 'Zawias', price: 12, vat_rate: 23, is_active: true, type_id: 't1', type_name: 'Zawiasy', type_code: null },
      { id: 'a2', name: 'Zawias soft', price: 18, vat_rate: 23, is_active: true, type_id: 't1', type_name: 'Zawiasy', type_code: null },
      { id: 'a3', name: 'Nóżka', price: 4, vat_rate: 23, is_active: true, type_id: 't2', type_name: 'Nogi', type_code: 'legs' },
    ])
    await renderEditor()
    await cabinetAction('Akcesoria', 1)
    const dialog = screen.getByRole('dialog', { name: 'Akcesoria: D60' })
    const options = (label: string) => within(within(dialog).getByLabelText(label, { exact: true })).getAllByRole('option').map((o) => o.textContent)
    expect(within(dialog).getByLabelText('Typ akcesorium 1')).toHaveDisplayValue('Zawiasy')
    expect(options('Akcesorium 1')).toEqual(['— wybierz —', 'Zawias', 'Zawias soft'])
    await userEvent.click(within(dialog).getByRole('button', { name: 'Dodaj akcesorium' }))
    expect(within(dialog).getByLabelText('Akcesorium 2', { exact: true })).toBeDisabled()
    expect(options('Typ akcesorium 2')).toEqual(['— typ —', 'Nogi', 'Zawiasy'])
    await userEvent.selectOptions(within(dialog).getByLabelText('Typ akcesorium 2'), 'Nogi')
    expect(options('Akcesorium 2')).toEqual(['— wybierz —', 'Nóżka'])
    await userEvent.selectOptions(within(dialog).getByLabelText('Akcesorium 2', { exact: true }), 'Nóżka')
    await userEvent.selectOptions(within(dialog).getByLabelText('Typ akcesorium 2'), 'Zawiasy')
    expect(within(dialog).getByLabelText('Akcesorium 2', { exact: true })).toHaveValue('')
  })

  test('swapping or removing a dictionary accessory gives the cabinet its own list, which can be reset to the dictionary', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    await cabinetAction('Akcesoria', 1)
    let dialog = screen.getByRole('dialog', { name: 'Akcesoria: D60' })
    await userEvent.selectOptions(within(dialog).getByLabelText('Typ akcesorium 1'), 'Nogi')
    await userEvent.selectOptions(within(dialog).getByLabelText('Akcesorium 1', { exact: true }), 'Nóżka')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(within(itemRow(1)).getByText('zmienione akcesoria')).toBeInTheDocument()
    expect(summaryRow('Akcesoria').net).toBe('8,00 zł')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote.mock.lastCall![2][0]).toMatchObject({ own_accessories: true, extra_accessories: [{ accessory_id: 'a3', quantity: 2 }] })
    await cabinetAction('Akcesoria', 1)
    dialog = screen.getByRole('dialog', { name: 'Akcesoria: D60' })
    expect(within(dialog).getByLabelText('Akcesorium 1', { exact: true })).toHaveDisplayValue('Nóżka')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Przywróć akcesoria szafki ze słownika' }))
    expect(within(dialog).getByLabelText('Akcesorium 1', { exact: true })).toHaveDisplayValue('Zawias')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(within(itemRow(1)).queryByText('zmienione akcesoria')).toBeNull()
    expect(summaryRow('Akcesoria').net).toBe('24,00 zł')
  })

  test('a cabinet with its own accessory list is priced from that list; without the permission it cannot be edited', async () => {
    permission.denied.add('quotes.extra_accessories')
    await renderEditor({ ...quote, items: [{ ...quote.items[0], own_accessories: true, extra_accessories: [{ accessory_id: 'a1', quantity: 1 }] }] })
    expect(within(itemRow(1)).getByText('zmienione akcesoria')).toBeInTheDocument()
    expect(summaryRow('Akcesoria').net).toBe('12,00 zł')
    expect(await cabinetActions(1)).not.toContain('Akcesoria')
    cleanup()
    refs.listCabinets.mockResolvedValue([d60, s60])
    refs.listAccessories.mockResolvedValue(withRunner)
    await renderEditor({ ...quote, items: [{ ...quote.items[0], cabinet_id: 'c5', own_drawer_accessories: true, drawer_accessories: [{ accessory_id: 'a1', quantity: 1 }] }] })
    expect(within(itemRow(1)).getByText('zmienione akcesoria szuflad')).toBeInTheDocument()
    expect(summaryRow('Akcesoria').details).toContain('w tym akcesoria szuflad: 12,00 zł netto')
    expect(await cabinetActions(1)).not.toContain('Akcesoria')
  })

  test('drawer accessories of a project cabinet can be changed in the accessories dialog and reset to the dictionary', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    refs.listCabinets.mockResolvedValue([d60, s60])
    refs.listAccessories.mockResolvedValue(withRunner)
    await renderEditor({ ...quote, items: [{ ...quote.items[0], cabinet_id: 'c5' }] })
    expect(summaryRow('Akcesoria').details).toContain('w tym akcesoria szuflad: 100,00 zł netto')
    await cabinetAction('Akcesoria', 1)
    let drawers = within(screen.getByRole('dialog', { name: 'Akcesoria: S60' })).getByRole('group', { name: 'Akcesoria szuflad' })
    expect(within(drawers).getByText('Ze słownika: Prowadnica × 2')).toBeInTheDocument()
    expect(within(drawers).getByLabelText('Akcesorium szuflad 1', { exact: true })).toHaveDisplayValue('Prowadnica')
    expect(within(drawers).getByLabelText('Ilość akcesorium szuflad 1')).toHaveValue('2')
    await userEvent.clear(within(drawers).getByLabelText('Ilość akcesorium szuflad 1'))
    await userEvent.type(within(drawers).getByLabelText('Ilość akcesorium szuflad 1'), '1')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Zapisz' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(within(itemRow(1)).getByText('zmienione akcesoria szuflad')).toBeInTheDocument()
    expect(within(itemRow(1)).queryByText('zmienione akcesoria')).toBeNull()
    expect(summaryRow('Akcesoria').details).toContain('w tym akcesoria szuflad: 50,00 zł netto')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    let [saved] = quotesApi.saveQuote.mock.lastCall![2]
    expect(saved).toMatchObject({ cabinet_id: 'c5', own_drawer_accessories: true, drawer_accessories: [{ accessory_id: 'a2', quantity: 1 }] })
    expect(saved.own_accessories).toBeUndefined()
    expect(saved.extra_accessories).toBeUndefined()
    await cabinetAction('Akcesoria', 1)
    drawers = within(screen.getByRole('dialog', { name: 'Akcesoria: S60' })).getByRole('group', { name: 'Akcesoria szuflad' })
    expect(within(drawers).getByLabelText('Ilość akcesorium szuflad 1')).toHaveValue('1')
    await userEvent.click(within(drawers).getByRole('button', { name: 'Przywróć akcesoria szuflad ze słownika' }))
    expect(within(drawers).getByLabelText('Ilość akcesorium szuflad 1')).toHaveValue('2')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Zapisz' }))
    expect(within(itemRow(1)).queryByText('zmienione akcesoria szuflad')).toBeNull()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    ;[saved] = quotesApi.saveQuote.mock.lastCall![2]
    expect(saved).not.toHaveProperty('own_drawer_accessories')
    expect(saved).not.toHaveProperty('drawer_accessories')
  })

  test('a cabinet without drawers has no drawer section and the dialog no longer says drawers come only from the dictionary', async () => {
    await renderEditor()
    await cabinetAction('Akcesoria', 1)
    const dialog = screen.getByRole('dialog', { name: 'Akcesoria: D60' })
    expect(within(dialog).getByText('Zmiany dotyczą tylko tej szafki w projekcie.')).toBeInTheDocument()
    expect(within(dialog).queryByText(/pochodzą ze słownika szuflad/)).toBeNull()
    expect(within(dialog).getByRole('group', { name: 'Akcesoria szafki' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('group', { name: 'Akcesoria szuflad' })).toBeNull()
  })

  test('invalid drawer rows are refused in the dialog', async () => {
    refs.listCabinets.mockResolvedValue([d60, s60])
    refs.listAccessories.mockResolvedValue(withRunner)
    await renderEditor({ ...quote, items: [{ ...quote.items[0], cabinet_id: 'c5' }] })
    await cabinetAction('Akcesoria', 1)
    const dialog = screen.getByRole('dialog', { name: 'Akcesoria: S60' })
    const drawers = within(dialog).getByRole('group', { name: 'Akcesoria szuflad' })
    await userEvent.click(within(drawers).getByRole('button', { name: 'Dodaj akcesorium szuflad' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(within(drawers).getByRole('alert')).toHaveTextContent('Wybierz akcesorium szuflad w pozycji 2')
    await userEvent.selectOptions(within(drawers).getByLabelText('Typ akcesorium szuflad 2'), 'Prowadnice')
    await userEvent.selectOptions(within(drawers).getByLabelText('Akcesorium szuflad 2', { exact: true }), 'Prowadnica')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(within(drawers).getByRole('alert')).toHaveTextContent('To samo akcesorium szuflad jest na liście dwa razy — zwiększ jego ilość')
    await userEvent.clear(within(drawers).getByLabelText('Ilość akcesorium szuflad 2'))
    await userEvent.type(within(drawers).getByLabelText('Ilość akcesorium szuflad 2'), '0')
    await userEvent.click(within(drawers).getByRole('button', { name: 'Usuń akcesorium szuflad 1' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(within(drawers).getByRole('alert')).toHaveTextContent('Ilość akcesorium szuflad 1 musi być liczbą całkowitą od 1 do 999')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  test('a saved drawer list is priced, shown in the preview and kept on an unrelated save', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    refs.listCabinets.mockResolvedValue([d60, s60])
    refs.listAccessories.mockResolvedValue(withRunner)
    await renderEditor({ ...quote, items: [{ ...quote.items[0], cabinet_id: 'c5', own_drawer_accessories: true, drawer_accessories: [{ accessory_id: 'a1', quantity: 1 }] }] })
    expect(within(itemRow(1)).getByText('zmienione akcesoria szuflad')).toBeInTheDocument()
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()
    expect(summaryRow('Akcesoria').details).toContain('w tym akcesoria szuflad: 12,00 zł netto')
    await userEvent.click(await within(itemRow(1)).findByRole('button', { name: 'Podgląd' }))
    const preview = within(within(screen.getByLabelText('Podgląd: S60')).getByRole('list', { name: 'Akcesoria szuflad' }))
    expect(preview.getByText('Zawias')).toBeInTheDocument()
    expect(preview.queryByText('Prowadnica')).toBeNull()
    await userEvent.type(screen.getByDisplayValue('Kuchnia Kowalski'), ' 2')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote.mock.lastCall![2][0]).toMatchObject({ cabinet_id: 'c5', own_drawer_accessories: true, drawer_accessories: [{ accessory_id: 'a1', quantity: 1 }] })
  })

  test('without the extra accessories permission extra accessories are shown but not offered', async () => {
    permission.denied.add('quotes.extra_accessories')
    await renderEditor({ ...quote, items: [{ ...quote.items[0], extra_accessories: [{ accessory_id: 'a1', quantity: 2 }] }] })
    expect(within(itemRow(1)).getByText('+2 akcesoria')).toBeInTheDocument()
    expect(summaryRow('Akcesoria').net).toBe('48,00 zł')
    expect(await cabinetActions(1)).not.toContain('Akcesoria')
  })

  test('an accessory price set in the project replaces the dictionary price everywhere in it and is saved', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, accessory_prices: { unused: 7 } })
    await userEvent.click(screen.getByRole('button', { name: 'Pokaż akcesoria' }))
    const price = screen.getByLabelText('Cena w projekcie: Zawias')
    expect(price).toHaveValue('')
    expect(price).toHaveAttribute('placeholder', '12,00')
    await userEvent.type(price, '10,5')
    await userEvent.tab()
    expect(summaryRow('Akcesoria').net).toBe('21,00 zł')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote.mock.lastCall![1].accessory_prices).toEqual({ a1: 10.5 })
    await userEvent.clear(screen.getByLabelText('Cena w projekcie: Zawias'))
    await userEvent.type(screen.getByLabelText('Cena w projekcie: Zawias'), 'abc')
    await userEvent.tab()
    expect(screen.getByLabelText('Cena w projekcie: Zawias')).toHaveAttribute('aria-invalid', 'true')
    expect(summaryRow('Akcesoria').net).toBe('21,00 zł')
    await userEvent.clear(screen.getByLabelText('Cena w projekcie: Zawias'))
    await userEvent.tab()
    expect(summaryRow('Akcesoria').net).toBe('24,00 zł')

    const saveRenamed = async () => {
      await userEvent.type(screen.getByDisplayValue('Kuchnia Kowalski'), ' 2')
      await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
      return quotesApi.saveQuote.mock.lastCall![1].accessory_prices
    }
    cleanup()
    refs.listCabinets.mockResolvedValue([d60, s60])
    refs.listAccessories.mockResolvedValue([
      { id: 'a1', name: 'Zawias', price: 12, vat_rate: 23, is_active: true, type_id: 't1', type_name: 'Zawiasy', type_code: null },
      { id: 'a2', name: 'Prowadnica', price: 50, vat_rate: 23, is_active: true, type_id: 't3', type_name: 'Prowadnice', type_code: null },
      { id: 'a3', name: 'Nóżka', price: 4, vat_rate: 23, is_active: true, type_id: 't2', type_name: 'Nogi', type_code: 'legs' },
      { id: 'a4', name: 'Uchwyt', price: 8, vat_rate: 23, is_active: true, type_id: 't4', type_name: 'Uchwyty', type_code: null },
    ])
    await renderEditor({
      ...quote,
      items: [{ ...quote.items[0], extra_accessories: [{ accessory_id: 'a3', quantity: 1 }] }, { ...quote.items[0], cabinet_id: 'c5', offset_mm: 600 }],
      custom_cabinets: [{ name: 'Obudowa', accessories: [{ accessory_id: 'a4', quantity: 1 }], drawers: [], panels: [] }],
      accessory_prices: { a2: 40, a3: 3, a4: 6, unused: 7 },
    })
    expect(await saveRenamed()).toEqual({ a2: 40, a3: 3, a4: 6 })

    cleanup()
    await renderEditor({ ...quote, items: [...quote.items, { ...quote.items[0], cabinet_id: 'unknown', offset_mm: 600 }], accessory_prices: { a1: 10.5, unused: 7 } })
    expect(await saveRenamed()).toEqual({ a1: 10.5, unused: 7 })
  })

  test('an accessory is replaced across the project only with an active one of the same type, at its dictionary price', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items, custom) => ({ ...quote, ...fields, items, custom_cabinets: custom }))
    refs.listCabinets.mockResolvedValue([d60, s60])
    refs.listAccessories.mockResolvedValue([
      ...withRunner,
      { id: 'a5', name: 'Zawias Blum', price: 15, vat_rate: 23, is_active: true, type_id: 't1', type_name: 'Zawiasy', type_code: null },
      { id: 'a6', name: 'Zawias stary', price: 1, vat_rate: 23, is_active: false, type_id: 't1', type_name: 'Zawiasy', type_code: null },
      { id: 'a7', name: 'Prowadnica cicha', price: 60, vat_rate: 23, is_active: true, type_id: 't3', type_name: 'Prowadnice', type_code: null },
    ])
    await renderEditor({
      ...quote,
      items: [quote.items[0], { ...quote.items[0], cabinet_id: 'c5', offset_mm: 600 }],
      custom_cabinets: [{ name: 'Obudowa', accessories: [{ accessory_id: 'a1', quantity: 1 }, { accessory_id: 'a3', quantity: 4 }], drawers: [], panels: [] }],
      accessory_prices: { a1: 10, a5: 99 },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Pokaż akcesoria' }))
    const list = () => screen.getByRole('table', { name: 'Akcesoria w projekcie' })
    expect(within(list()).getAllByRole('columnheader').map(cellText)).toEqual(['Akcesorium', 'Typ', 'Szafki', 'Ilość', 'Cena jedn.', 'Brutto', 'Netto', 'Zamiana'])
    expect(within(list()).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').filter((_, k) => k !== 2).slice(0, 3).map(cellText))).toEqual([
      ['Nóżka', 'Nogi', '4'],
      ['Zawias', 'Zawiasy', '5'],
      ['Prowadnica szuflady', 'Prowadnice', '2'],
    ])
    expect(within(list()).getAllByRole('row').map((r) => cellText(r.querySelectorAll('th, td')[4] ?? r))).toEqual(['Cena jedn.', 'brutto 4,92 zł', 'brutto 12,30 zł', 'brutto 61,50 zł'])
    expect(within(screen.getByLabelText('Zamień akcesorium Zawias')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Zamień na…', 'Zawias Blum'])
    expect(screen.queryByLabelText('Zamień akcesorium Nóżka')).toBeNull()
    expect(summaryRow('Akcesoria').net).toBe('166,00 zł')

    await userEvent.selectOptions(screen.getByLabelText('Zamień akcesorium Zawias'), 'Zawias Blum')
    await userEvent.selectOptions(screen.getByLabelText('Zamień akcesorium szuflad Prowadnica'), 'Prowadnica cicha')
    expect(within(list()).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').filter((_, k) => k !== 2).slice(0, 3).map(cellText))).toEqual([
      ['Nóżka', 'Nogi', '4'],
      ['Zawias Blum', 'Zawiasy', '5'],
      ['Prowadnica cicha szuflady', 'Prowadnice', '2'],
    ])
    expect(screen.getByLabelText('Cena w projekcie: Zawias Blum')).toHaveValue('')
    expect(summaryRow('Akcesoria').net).toBe('211,00 zł')
    expect(topBar().getByText('Niezapisane zmiany')).toBeInTheDocument()

    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    const [, fields, items, custom] = quotesApi.saveQuote.mock.lastCall!
    expect(fields.accessory_prices).toEqual({})
    expect(items[0]).toMatchObject({ own_accessories: true, extra_accessories: [{ accessory_id: 'a5', quantity: 2 }] })
    expect(items[1]).toMatchObject({ own_accessories: true, extra_accessories: [{ accessory_id: 'a5', quantity: 2 }], own_drawer_accessories: true, drawer_accessories: [{ accessory_id: 'a7', quantity: 2 }] })
    expect(custom[0].accessories).toEqual([{ accessory_id: 'a5', quantity: 1 }, { accessory_id: 'a3', quantity: 4 }])
  })

  test('a replacement over 999 pieces is refused; without the extra accessories permission or in a read-only project nothing can be replaced', async () => {
    refs.listAccessories.mockResolvedValue([
      ...withRunner,
      { id: 'a5', name: 'Zawias Blum', price: 15, vat_rate: 23, is_active: true, type_id: 't1', type_name: 'Zawiasy', type_code: null },
    ])
    await renderEditor({ ...quote, items: [{ ...quote.items[0], own_accessories: true, extra_accessories: [{ accessory_id: 'a1', quantity: 500 }, { accessory_id: 'a5', quantity: 500 }] }] })
    await userEvent.click(screen.getByRole('button', { name: 'Pokaż akcesoria' }))
    await userEvent.selectOptions(screen.getByLabelText('Zamień akcesorium Zawias'), 'Zawias Blum')
    expect(screen.getByRole('alert')).toHaveTextContent('Nie można zamienić akcesorium: ilość w jednej szafce przekroczyłaby 999 szt.')
    expect(screen.getByLabelText('Zamień akcesorium Zawias')).toBeInTheDocument()
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()

    cleanup()
    permission.denied.add('quotes.extra_accessories')
    await renderEditor()
    await userEvent.click(screen.getByRole('button', { name: 'Pokaż akcesoria' }))
    expect(within(screen.getByRole('table', { name: 'Akcesoria w projekcie' })).getAllByRole('cell').map(cellText).slice(0, 2)).toEqual(['Zawias', 'Zawiasy'])
    expect(screen.queryByLabelText('Zamień akcesorium Zawias')).toBeNull()

    cleanup()
    permission.denied.clear()
    await renderEditor({ ...quote, status: 'archived', archived_at: '2026-10-16T10:00:00Z' })
    await userEvent.click(screen.getByRole('button', { name: 'Pokaż akcesoria' }))
    expect(screen.queryByLabelText('Zamień akcesorium Zawias')).toBeNull()
  })

  test('without the price permission project accessory prices apply but cannot be changed', async () => {
    permission.denied.add('quotes.override_accessory_price')
    await renderEditor({ ...quote, accessory_prices: { a1: 5 } })
    expect(summaryRow('Akcesoria').net).toBe('10,00 zł')
    await userEvent.click(screen.getByRole('button', { name: 'Pokaż akcesoria' }))
    expect(screen.queryByLabelText('Cena w projekcie: Zawias')).toBeNull()
    expect(within(screen.getByRole('table', { name: 'Akcesoria w projekcie' })).getByText('cena projektu')).toBeInTheDocument()
  })

  test('the client offer can follow the front price list per m², with a front type for the project and per cabinet group', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    expect(screen.queryByRole('rowheader', { name: 'Oferta z cennika frontów' })).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Oferta dla klienta'), 'Według cennika frontów')
    expect(summaryRow('Oferta z cennika frontów').details).toContain('Wybierz rodzaj frontu dla grup: Dolne')
    await userEvent.selectOptions(screen.getByLabelText('Rodzaj frontu w ofercie'), 'Akryl mat')
    const row = summaryRow('Oferta z cennika frontów')
    expect(row.details).toContain('Kuchnia z frontami Akryl mat: 0,43 m² × 2400,00 zł/m² netto')
    expect(row.details).toContain('Blat dąb: 500,00 zł × 2')
    expect(row).toMatchObject({ net: '2032,00 zł', gross: '2499,36 zł' })
    expect(row.details).toContain('koszt netto 637,60 zł · efektywny współczynnik 3,19')
    await userEvent.selectOptions(screen.getByLabelText('Rodzaj frontu: Dolne'), 'Laminat EGGER')
    expect(summaryRow('Oferta z cennika frontów').details).toContain('Kuchnia z frontami Laminat EGGER: 0,43 m² × 1800,00 zł/m² netto')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ offer_mode: 'fronts', offer_front_id: 'f1', offer_group_fronts: { lower: 'f2' } }), expect.anything(), [], [], [])
  })

  test('without chosen colours the 3D view uses the same default colours the swatches show', async () => {
    await renderEditor()
    const swatch = (role: string) => (screen.getByLabelText(`Kolor: ${role}`) as HTMLInputElement).value
    await userEvent.click(screen.getByRole('button', { name: 'Widok 3D' }))
    const [cabinet] = await screen.findAllByRole('button', { name: /^szafka w 3D/ })
    expect(cabinet).toHaveAttribute('data-colors', [swatch('Korpus'), swatch('Plecy'), swatch('Fronty')].sort().join(' '))
    expect(new Set([swatch('Korpus'), swatch('Plecy'), swatch('Fronty')]).size).toBe(3)
  })

  test('the project picks a colour for each material role, overridable per cabinet group, shown in 3D and saved', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    fireEvent.input(screen.getByLabelText('Kolor: Korpus'), { target: { value: '#ffffff' } })
    fireEvent.input(screen.getByLabelText('Kolor: Fronty'), { target: { value: '#2f5a4b' } })
    await userEvent.click(screen.getByRole('button', { name: 'Widok 3D' }))
    const [cabinet] = await screen.findAllByRole('button', { name: /^szafka w 3D/ })
    expect(cabinet).toHaveAttribute('data-colors', '#2f5a4b #cbb894 #ffffff')
    await userEvent.click(screen.getByRole('button', { name: 'Materiały według grup' }))
    fireEvent.input(screen.getByLabelText('Kolor: Dolne — Fronty'), { target: { value: '#c8a97e' } })
    expect((await screen.findAllByRole('button', { name: /^szafka w 3D/ }))[0]).toHaveAttribute('data-colors', '#c8a97e #cbb894 #ffffff')
    await userEvent.click(screen.getByRole('button', { name: 'Wyczyść kolor: Korpus' }))
    expect((await screen.findAllByRole('button', { name: /^szafka w 3D/ }))[0]).toHaveAttribute('data-colors', '#c8a97e #cbb894 #e7d9bf')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ material_colors: { project: { front: '#2f5a4b' }, lower: { front: '#c8a97e' } } }), expect.anything(), [], [], [])
  })

  test('a cabinet can show its left, right or both sides in the front material', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    await cabinetAction('Materiały', 1)
    const dialog = screen.getByRole('dialog', { name: 'Materiały: D60' })
    await userEvent.selectOptions(within(dialog).getByLabelText('Widoczny bok'), 'Lewy')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(within(itemRow(1)).getByText('widoczny bok: lewy')).toBeInTheDocument()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote.mock.lastCall![2][0]).toMatchObject({ cabinet_id: 'c1', visible_sides: 'left' })
  })

  test('a cabinet with drawers takes a slide limit in its preview: shorter standard lengths are offered, the row marks the limit, the cut list follows and it is saved; auto clears it', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    refs.listCabinets.mockResolvedValue([d60, s60])
    refs.listAccessories.mockResolvedValue(withRunner)
    await renderEditor({ ...quote, items: [{ ...quote.items[0], cabinet_id: 'c5' }, { ...quote.items[0], offset_mm: 600 }] })
    const slides = () => screen.getByLabelText('Prowadnice szuflad')
    const offered = () => within(slides()).getAllByRole('option').map((o) => o.textContent)
    const bottoms = () => within(screen.getByRole('table', { name: 'Formatki w projekcie' })).getAllByRole('row').map((r) => within(r).queryAllByRole('cell').map(cellText)).filter((r) => r[0] === 'Dno szuflady').map((r) => r.slice(1, 4))
    await userEvent.click(await within(itemRow(1)).findByRole('button', { name: 'Podgląd' }))
    expect(offered()).toEqual(['auto (500 mm)', '450 mm', '400 mm', '350 mm', '300 mm'])
    expect(slides()).toHaveDisplayValue('auto (500 mm)')
    expect(slides()).toBeEnabled()
    expect(screen.getByLabelText('Podgląd: S60')).toHaveAttribute('data-slide-mm', '500')
    expect(screen.queryByText(/^prowadnice \d/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Pokaż formatki' }))
    expect(bottoms()).toEqual([['489 × 476', '16', '2']])

    await userEvent.selectOptions(slides(), '400 mm')
    expect(slides()).toHaveDisplayValue('400 mm')
    expect(offered()).toEqual(['auto (500 mm)', '450 mm', '400 mm', '350 mm', '300 mm'])
    expect(within(itemRow(1)).getByText('prowadnice 400')).toBeInTheDocument()
    expect(screen.getByLabelText('Podgląd: S60')).toHaveAttribute('data-slide-mm', '400')
    expect(bottoms()).toEqual([['489 × 376', '16', '2']])
    expect(topBar().getByText('Niezapisane zmiany')).toBeInTheDocument()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote.mock.lastCall![2][0]).toMatchObject({ cabinet_id: 'c5', slide_mm: 400 })
    expect(quotesApi.saveQuote.mock.lastCall![2][1]).not.toHaveProperty('slide_mm')
    expect(await screen.findByText('Zapisano')).toBeInTheDocument()
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()
    expect(within(itemRow(1)).getByText('prowadnice 400')).toBeInTheDocument()

    await userEvent.click(within(itemRow(1)).getByRole('button', { name: 'Podgląd' }))
    expect(slides()).toHaveDisplayValue('400 mm')
    await userEvent.selectOptions(slides(), 'auto (500 mm)')
    expect(screen.queryByText(/^prowadnice \d/)).toBeNull()
    expect(screen.getByLabelText('Podgląd: S60')).toHaveAttribute('data-slide-mm', '500')
    expect(bottoms()).toEqual([['489 × 476', '16', '2']])
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote.mock.lastCall![2][0]).not.toHaveProperty('slide_mm')

    await userEvent.click(within(itemRow(2)).getByRole('button', { name: 'Podgląd' }))
    expect(screen.getByLabelText('Podgląd: D60')).toBeInTheDocument()
    expect(screen.queryByLabelText('Prowadnice szuflad')).toBeNull()
  })

  test('the offered slide lengths follow the depth of the item; a saved limit that no longer shortens the drawers stays selected until it is cleared', async () => {
    refs.listCabinets.mockResolvedValue([d60, s60])
    refs.listAccessories.mockResolvedValue(withRunner)
    await renderEditor({ ...quote, items: [{ ...quote.items[0], cabinet_id: 'c5', depth_mm: 400, slide_mm: 450 }] })
    const slides = () => screen.getByLabelText('Prowadnice szuflad')
    const offered = () => within(slides()).getAllByRole('option').map((o) => o.textContent)
    expect(within(itemRow(1)).getByText('prowadnice 450')).toBeInTheDocument()
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()
    await userEvent.click(await within(itemRow(1)).findByRole('button', { name: 'Podgląd' }))
    expect(offered()).toEqual(['auto (350 mm)', '450 mm', '300 mm'])
    expect(slides()).toHaveDisplayValue('450 mm')
    expect(screen.getByLabelText('Podgląd: S60')).toHaveAttribute('data-slide-mm', '350')

    const depth = screen.getByLabelText('Głębokość szafki 1')
    await userEvent.clear(depth)
    await userEvent.type(depth, '610')
    expect(offered()).toEqual(['auto (600 mm)', '550 mm', '500 mm', '450 mm', '400 mm', '350 mm', '300 mm'])
    expect(slides()).toHaveDisplayValue('450 mm')
    expect(screen.getByLabelText('Podgląd: S60')).toHaveAttribute('data-slide-mm', '450')

    await userEvent.clear(depth)
    await userEvent.type(depth, '300')
    expect(offered()).toEqual(['auto', '450 mm'])
    expect(slides()).toHaveDisplayValue('450 mm')

    await userEvent.clear(depth)
    await userEvent.type(depth, '400')
    await userEvent.selectOptions(slides(), 'auto (350 mm)')
    expect(offered()).toEqual(['auto (350 mm)', '300 mm'])
    expect(screen.queryByText(/^prowadnice \d/)).toBeNull()
    expect(topBar().getByText('Niezapisane zmiany')).toBeInTheDocument()
    await userEvent.clear(depth)
    await userEvent.type(depth, '300')
    expect(screen.queryByLabelText('Prowadnice szuflad')).toBeNull()
  })

  test('the slide limit cannot be changed in a project that is not editable or while the panels of the cabinet are edited by hand', async () => {
    refs.listCabinets.mockResolvedValue([d60, s60])
    refs.listAccessories.mockResolvedValue(withRunner)
    const drawers = { ...quote.items[0], cabinet_id: 'c5', slide_mm: 400 }
    await renderEditor({ ...quote, status: 'archived', archived_at: '2026-10-16T10:00:00Z', items: [drawers] })
    expect(within(itemRow(1)).getByText('prowadnice 400')).toBeInTheDocument()
    await userEvent.click(await within(itemRow(1)).findByRole('button', { name: 'Podgląd' }))
    expect(screen.getByLabelText('Prowadnice szuflad')).toBeDisabled()
    expect(screen.getByLabelText('Prowadnice szuflad')).toHaveDisplayValue('400 mm')
    cleanup()

    await renderEditor({ ...quote, items: [{ ...drawers, width_mm: 600, depth_mm: 510, height_mm: 720, materials: { panels: { 'Bok#1': { dims: [720, 510] } }, panels_frozen: true } }] })
    await userEvent.click(await within(itemRow(1)).findByRole('button', { name: 'Podgląd' }))
    expect(screen.getByLabelText('Prowadnice szuflad')).toBeDisabled()
    expect(screen.getByLabelText('Prowadnice szuflad')).toHaveAttribute('title', 'Formatki edytowane ręcznie — przywróć, aby zmienić wymiary szafki')
  })

  test('a cabinet without drawers shows no slide choice and no marker, even with a limit saved earlier', async () => {
    await renderEditor({ ...quote, items: [{ ...quote.items[0], slide_mm: 400 }] })
    await userEvent.click(await within(itemRow(1)).findByRole('button', { name: 'Podgląd' }))
    expect(screen.getByLabelText('Podgląd: D60')).toBeInTheDocument()
    expect(screen.queryByLabelText('Prowadnice szuflad')).toBeNull()
    expect(screen.queryByText(/^prowadnice \d/)).toBeNull()
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()
  })

  test('a visible side takes the front plate and colour unless it gets its own', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    await cabinetAction('Materiały', 1)
    let dialog = screen.getByRole('dialog', { name: 'Materiały: D60' })
    expect(within(dialog).queryByLabelText('Płyta widocznego boku')).toBeNull()
    await userEvent.selectOptions(within(dialog).getByLabelText('Widoczny bok'), 'Lewy')
    expect(within(dialog).getByLabelText('Płyta widocznego boku')).toHaveDisplayValue(/^z frontów:/)
    await userEvent.selectOptions(within(dialog).getByLabelText('Płyta widocznego boku'), 'Płyta biała')
    fireEvent.input(within(dialog).getByLabelText('Kolor: Widoczny bok'), { target: { value: '#aa3300' } })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    await userEvent.click(screen.getByRole('button', { name: 'Widok 3D' }))
    expect((await screen.findAllByRole('button', { name: /^szafka w 3D/ }))[0].getAttribute('data-colors')).toContain('#aa3300')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote.mock.lastCall![2][0]).toMatchObject({ visible_sides: 'left', materials: { parts: { 'Bok#1': 'p1' }, side_color: '#aa3300' } })
    await cabinetAction('Materiały', 1)
    dialog = screen.getByRole('dialog', { name: 'Materiały: D60' })
    expect(within(dialog).getByLabelText('Płyta widocznego boku')).toHaveDisplayValue('Płyta biała')
    await userEvent.selectOptions(within(dialog).getByLabelText('Widoczny bok'), 'brak')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    const saved = quotesApi.saveQuote.mock.lastCall![2][0]
    expect(saved.visible_sides).toBeUndefined()
    expect(saved.materials).toBeUndefined()
  })

  test('the cabinet preview in a project lists each panel with its own plate, a visible side included', async () => {
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 },
      { id: 'p2', name: 'Front akryl', kind: 'front', price: 275, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 1300 },
    ])
    await renderEditor({ ...quote, front_plate_id: 'p2', items: [{ ...quote.items[0], visible_sides: 'left' }] })
    await userEvent.click(await within(itemRow(1)).findByRole('button', { name: 'Podgląd' }))
    const panels = within(screen.getByLabelText('Podgląd: D60')).getAllByText(/·/).map((s) => s.textContent)
    expect(panels).toEqual(expect.arrayContaining(['Bok · Płyta biała · 1', 'Bok · Front akryl · 1', 'Drzwi · Front akryl · 1']))
  })

  test('the cabinets breakdown splits the plate area and cost per plate when several plates are used', async () => {
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 },
      { id: 'p2', name: 'Front akryl', kind: 'front', price: 275, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 1300 },
    ])
    await renderEditor({ ...quote, front_plate_id: 'p2' })
    await userEvent.click(await screen.findByRole('button', { name: 'Pokaż szafki' }))
    const table = screen.getByRole('table', { name: 'Szafki w projekcie — podsumowanie' })
    const rows = within(table).getAllByRole('row').slice(1).map((r) => r.textContent!.replace(/\s+/g, ' ').trim())
    expect(rows[0]).toMatch(/^Standardowe/)
    expect(rows[1]).toMatch(/^↳ Płyta biała.*m²/)
    expect(rows[2]).toMatch(/^↳ Front akryl.*m²/)
    expect(rows[3]).toMatch(/^Elementy dodatkowe/)
  })

  test('the plinth height is set in the project, priced along the lower cabinets and saved', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, plinth_height_mm: 0 })
    expect(screen.queryByRole('rowheader', { name: 'Cokół' })).toBeNull()
    const height = screen.getByLabelText('Cokół — wysokość (mm)')
    expect(height).toHaveValue('0')
    await userEvent.clear(height)
    await userEvent.type(height, '400')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Cokół: od 0 do 300 mm (0 = bez cokołu)')).toBeInTheDocument()
    await userEvent.clear(height)
    await userEvent.type(height, '100')
    expect(summaryRow('Cokół').details).toContain('0,6 mb × 100 mm = 0,06 m²')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ plinth_height_mm: 100 }), expect.anything(), [], [], [])
  })

  test('without the custom cabinet permission custom cabinets can only be removed', async () => {
    permission.denied.add('quotes.custom_cabinet')
    await renderEditor({ ...quote, custom_cabinets: [{ name: 'Obudowa', accessories: [], drawers: [], panels: [] }] })
    expect(await screen.findByText('Obudowa')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Element dodatkowy' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edytuj element dodatkowy 1' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Usuń element dodatkowy 1' }))
    expect(screen.queryByText('Obudowa')).toBeNull()
  })

  test('the offer opens for own projects with the print permission and for any project with view_all', async () => {
    permission.denied.add('quotes.view_all')
    await renderEditor(quote, 'admin@x.pl')
    expect(await topBar().findByRole('link', { name: 'Oferta dla klienta' })).toBeInTheDocument()
    cleanup()
    await renderEditor(quote, 'someone@x.pl')
    expect(topBar().queryByRole('link', { name: 'Oferta dla klienta' })).toBeNull()
    cleanup()
    permission.denied = new Set(['quotes.print_own', 'quotes.view_all'])
    await renderEditor(quote, 'admin@x.pl')
    expect(topBar().queryByRole('link', { name: 'Oferta dla klienta' })).toBeNull()
    cleanup()
    permission.denied = new Set(['quotes.print_own'])
    await renderEditor(quote, 'someone@x.pl')
    expect(await topBar().findByRole('link', { name: 'Oferta dla klienta' })).toBeInTheDocument()
  })

  test('without the margin and discount permission the coefficient and discount are locked', async () => {
    permission.granted = false
    await renderEditor({ ...quote, discount_pct: 5 })
    expect(await screen.findByLabelText('Współczynnik projektu')).toBeDisabled()
    expect(screen.getByLabelText('Rabat dla klienta (%)')).toBeDisabled()
    expect(screen.getByLabelText('Rabat dla klienta (%)')).toHaveValue('5')
  })

  test('edge banding and cutting are priced from the quote service prices, which can be changed', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, edge_banding_price: 3.5, pvc_edge_price: 1.5, panel_cutting_price: 4, services_vat_rate: 8 })
    expect(await screen.findByLabelText('Oklejanie – usługa (zł/mb)')).toHaveValue('3,50')
    expect(screen.getByLabelText('Obrzeże PCV (zł/mb)')).toHaveValue('1,50')
    const grossHint = (label: string) => screen.getByLabelText(label).parentElement!.parentElement!.textContent!.replace(/\s/g, ' ')
    expect(grossHint('Oklejanie – usługa (zł/mb)')).toContain('brutto 3,78 zł')
    expect(grossHint('Cięcie (zł/szt.)')).toContain('brutto 4,32 zł')
    expect(summaryRow('Oklejanie')).toEqual({ details: '4,72 mb × (3,50 + 1,50) zł/mb netto', net: '23,58 zł', gross: '25,47 zł' })
    expect(summaryRow('Cięcie')).toEqual({ details: '7 szt. × 4,00 zł netto', net: '28,00 zł', gross: '30,24 zł' })
    const cutting = screen.getByLabelText('Cięcie (zł/szt.)')
    await userEvent.clear(cutting)
    await userEvent.type(cutting, 'x')
    expect(grossHint('Cięcie (zł/szt.)')).not.toContain('brutto')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Cięcie: podaj cenę, np. 4,00')).toBeInTheDocument()
    await userEvent.clear(cutting)
    await userEvent.type(cutting, '5')
    expect(grossHint('Cięcie (zł/szt.)')).toContain('brutto 5,40 zł')
    expect(summaryRow('Cięcie').net).toBe('35,00 zł')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith(
      'q1',
      expect.objectContaining({ edge_banding_price: 3.5, pvc_edge_price: 1.5, panel_cutting_price: 5 }),
      expect.anything(),
      [],
      [],
      [],
    )
  })

  test('the carcass, back and front materials come from the project, a cabinet group, a cabinet or a single part, backs from HDF first or a board, and are priced in their own rows', async () => {
    const sheet = { vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 }
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 80, ...sheet },
      { id: 'h1', name: 'HDF 3 mm', price: 12, ...sheet, kind: 'hdf' },
      { id: 'f1', name: 'MDF 19 mm', price: 100, ...sheet },
    ])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    expect(await screen.findByLabelText('Korpus')).toHaveValue('p1')
    const options = (label: string) => within(screen.getByLabelText(label)).getAllByRole('option').map((o) => o.textContent!.split(' · ')[0])
    expect(options('Plecy')).toEqual(['— nie liczyć —', 'HDF 3 mm', 'MDF 19 mm', 'Płyta biała'])
    expect(options('Korpus')).toEqual(['— bez płyty —', 'MDF 19 mm', 'Płyta biała'])
    expect(summaryRow('Korpus')).toMatchObject({ details: '6 szt. · 1,42 m² × 80,00 zł/m² netto Płyta biała · ≈ 1 arkusz (2800 × 2070) Pokaż formatki', net: '113,60 zł' })
    expect(summaryRow('Plecy')).toEqual({ details: '1 szt. · 0,43 m² Nie wybrano materiału pleców — wybierz go w Ustawieniach projektu.', net: '0,00 zł', gross: '0,00 zł' })
    expect(summaryRow('Fronty').details).toBe('1 szt. · 0,43 m² Nie wybrano materiału frontów — wybierz go w Ustawieniach projektu.')
    for (const missing of ['Nie wybrano materiału pleców — wybierz go w Ustawieniach projektu.', 'Nie wybrano materiału frontów — wybierz go w Ustawieniach projektu.']) {
      for (const el of screen.getAllByText(missing)) expect(el).toHaveClass('text-blad')
    }

    await userEvent.selectOptions(screen.getByLabelText('Plecy'), 'h1')
    await userEvent.selectOptions(screen.getByLabelText('Fronty'), 'f1')
    expect(summaryRow('Plecy')).toMatchObject({ details: '1 szt. · 0,43 m² × 12,00 zł/m² netto HDF 3 mm · ≈ 1 arkusz (2800 × 2070)', net: '5,16 zł' })
    expect(summaryRow('Fronty').net).toBe('43,00 zł')

    await userEvent.click(screen.getByRole('button', { name: 'Materiały według grup' }))
    const groups = screen.getByRole('table', { name: 'Materiały według grup' })
    expect(screen.getByRole('button', { name: 'Ukryj materiały według grup' })).toHaveAttribute('aria-expanded', 'true')
    expect(within(groups).getByLabelText('Dolne — Fronty')).toHaveValue('')
    expect(within(within(groups).getByLabelText('Dolne — Plecy')).getAllByRole('option').map((o) => o.textContent)).toEqual(['z projektu: HDF 3 mm', 'HDF 3 mm', 'MDF 19 mm', 'Płyta biała'])
    expect(screen.queryByLabelText('Montaż pleców')).toBeNull()
    expect(within(groups).queryByLabelText('Dolne — Montaż pleców')).toBeNull()
    await userEvent.selectOptions(within(groups).getByLabelText('Dolne — Fronty'), 'Płyta biała')
    expect(summaryRow('Fronty').net).toBe('34,40 zł')

    await cabinetAction('Materiały', 1)
    const dialog = screen.getByRole('dialog', { name: 'Materiały: D60' })
    expect(within(within(dialog).getByLabelText('Fronty')).getByRole('option', { selected: true })).toHaveTextContent('z grupy: Płyta biała')
    expect(within(within(dialog).getByLabelText('Plecy')).getAllByRole('option').slice(1).map((o) => o.textContent)).toEqual(['HDF 3 mm', 'MDF 19 mm', 'Płyta biała'])
    await userEvent.selectOptions(within(dialog).getByLabelText('Plecy'), 'HDF 3 mm')
    await userEvent.click(within(dialog).getByText('Elementy szafki (zaawansowane)'))
    await userEvent.selectOptions(within(dialog).getByLabelText('Element: Bok 2'), 'MDF 19 mm')
    expect(within(within(dialog).getByLabelText('Element: Plecy')).getByRole('option', { selected: true })).toHaveTextContent('z szafki: HDF 3 mm')
    expect(within(within(dialog).getByLabelText('Element: Bok 1')).getByRole('option', { selected: true })).toHaveTextContent('z projektu: Płyta biała')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(within(itemRow(1)).getByText('własne materiały')).toBeInTheDocument()
    expect(summaryRow('Plecy').net).toBe('5,16 zł')
    expect(summaryRow('Korpus').net).toBe('121,00 zł')

    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith(
      'q1',
      expect.objectContaining({ plate_category_id: 'p1', back_plate_id: 'h1', front_plate_id: 'f1', group_materials: { lower: { front: 'p1' } } }),
      [expect.objectContaining({ cabinet_id: 'c1', materials: { back: 'h1', parts: { 'Bok#2': 'f1' } } })],
      [],
      [],
      [],
    )
  })

  test('drawer bottoms and backs read "jak korpus" until a drawer plate is chosen for the project, a cabinet group or a cabinet; the plate has its own summary row and no colour', async () => {
    const sheet = { vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 }
    refs.listCabinets.mockResolvedValue([d60, s60])
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 80, ...sheet },
      { id: 'h1', name: 'HDF 3 mm', price: 12, ...sheet, kind: 'hdf' },
      { id: 'fr1', name: 'Płyta frontowa', price: 100, ...sheet, kind: 'front' },
      { id: 'w1', name: 'Biała 16', price: 40, ...sheet, kind: 'board' },
      { id: 'g1', name: 'Szara 16', price: 50, ...sheet, kind: 'board' },
    ])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, items: [{ ...quote.items[0], cabinet_id: 'c5' }] })
    const texts = (select: HTMLElement) => within(select).getAllByRole('option').map((o) => o.textContent!.split(' · ')[0])
    const chosen = (select: HTMLElement) => within(select).getByRole('option', { selected: true })
    const summary = () => within(screen.getByRole('table', { name: 'Podsumowanie projektu' }))
    expect(await screen.findByLabelText('Szuflady')).toHaveValue('')
    expect(texts(screen.getByLabelText('Szuflady'))).toEqual(['— jak korpus —', 'Biała 16', 'Płyta biała', 'Szara 16'])
    expect(screen.getByLabelText('Kolor: Korpus')).toBeInTheDocument()
    expect(screen.queryByLabelText('Kolor: Szuflady')).toBeNull()
    expect(summary().queryByRole('rowheader', { name: 'Szuflady' })).toBeNull()
    const carcassOnly = summaryRow('Korpus')

    await userEvent.click(screen.getByRole('button', { name: 'Materiały według grup' }))
    const groups = screen.getByRole('table', { name: 'Materiały według grup' })
    expect(texts(within(groups).getByLabelText('Dolne — Szuflady'))).toEqual(['z projektu: jak korpus', 'Biała 16', 'Płyta biała', 'Szara 16'])
    expect(within(groups).getByLabelText('Kolor: Dolne — Korpus')).toBeInTheDocument()
    expect(within(groups).queryByLabelText('Kolor: Dolne — Szuflady')).toBeNull()

    await userEvent.selectOptions(screen.getByLabelText('Szuflady'), 'w1')
    expect(summaryRow('Szuflady').details).toMatch(/^4 szt\. · \d,\d\d m² × 40,00 zł\/m² netto Biała 16 · ≈ 1 arkusz \(2800 × 2070\)$/)
    expect(summaryRow('Korpus')).not.toEqual(carcassOnly)
    expect(chosen(within(groups).getByLabelText('Dolne — Szuflady'))).toHaveTextContent('z projektu: Biała 16')
    await userEvent.selectOptions(within(groups).getByLabelText('Górne — Szuflady'), 'Szara 16')

    await cabinetAction('Materiały', 1)
    const dialog = screen.getByRole('dialog', { name: 'Materiały: S60' })
    expect(chosen(within(dialog).getByLabelText('Szuflady'))).toHaveTextContent('z projektu: Biała 16')
    await userEvent.click(within(dialog).getByText('Elementy szafki (zaawansowane)'))
    expect(chosen(within(dialog).getByLabelText('Element: Dno szuflady 1'))).toHaveTextContent('z projektu: Biała 16')
    await userEvent.selectOptions(within(dialog).getByLabelText('Szuflady'), 'Szara 16')
    expect(chosen(within(dialog).getByLabelText('Element: Plecy szuflady 2'))).toHaveTextContent('z szafki: Szara 16')
    await userEvent.selectOptions(within(dialog).getByLabelText('Element: Dno szuflady 1'), 'Płyta biała')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(summaryRow('Szuflady').details).toMatch(/^1 szt\. .* Płyta biała .*3 szt\. .* Szara 16 /)

    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith(
      'q1',
      expect.objectContaining({ plate_category_id: 'p1', drawer_plate_id: 'w1', group_materials: { upper: { drawer: 'g1' } } }),
      [expect.objectContaining({ cabinet_id: 'c5', materials: { drawer: 'g1', parts: { 'Dno szuflady#1': 'p1' } } })],
      [],
      [],
      [],
    )
  })

  test('a single element takes any plate but HDF and a back any plate; a side keeps its front plate after saving', async () => {
    const sheet = { vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 }
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 463.68, ...sheet },
      { id: 'h1', name: 'HDF 3 mm', price: 69.552, ...sheet, kind: 'hdf' },
      { id: 'fr1', name: 'Płyta frontowa', price: 579.6, ...sheet, kind: 'front' },
    ])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    await cabinetAction('Materiały', 1)
    const open = async () => {
      const dialog = screen.getByRole('dialog', { name: 'Materiały: D60' })
      await userEvent.click(within(dialog).getByText('Elementy szafki (zaawansowane)'))
      return dialog
    }
    let dialog = await open()
    const offered = (label: string) => within(within(dialog).getByLabelText(label)).getAllByRole('option').slice(1).map((o) => o.textContent)
    expect(offered('Element: Plecy')).toEqual(['HDF 3 mm', 'Płyta biała', 'Płyta frontowa'])
    expect(offered('Element: Bok 2')).toEqual(['Płyta biała', 'Płyta frontowa'])
    expect(within(dialog).getByText('Wymiary elementów wynikają z wymiarów szafki.')).toBeInTheDocument()
    await userEvent.selectOptions(within(dialog).getByLabelText('Element: Bok 2'), 'Płyta frontowa')
    await userEvent.selectOptions(within(dialog).getByLabelText('Element: Plecy'), 'Płyta biała')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))

    await cabinetAction('Materiały', 1)
    dialog = await open()
    expect(within(dialog).getByLabelText('Element: Bok 2')).toHaveValue('fr1')
    expect(within(dialog).getByLabelText('Element: Plecy')).toHaveValue('p1')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), [expect.objectContaining({ materials: { parts: { 'Bok#2': 'fr1', 'Plecy#1': 'p1' } } })], [], [], [])
  })

  test('a board back is overlaid or inset as chosen in the dialog; an HDF back has no mounting', async () => {
    const sheet = { vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 }
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 80, ...sheet, kind: 'board' },
      { id: 'h1', name: 'HDF 3 mm', price: 12, ...sheet, kind: 'hdf' },
    ])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, back_plate_id: 'h1' })
    const open = async () => {
      await cabinetAction('Materiały', 1)
      const dialog = screen.getByRole('dialog', { name: 'Materiały: D60' })
      await userEvent.click(within(dialog).getByText('Elementy szafki (zaawansowane)'))
      return dialog
    }
    let dialog = await open()
    expect(within(dialog).queryByLabelText('Montaż pleców')).toBeNull()
    await userEvent.selectOptions(within(dialog).getByLabelText('Element: Plecy'), 'Płyta biała')
    const mount = within(dialog).getByLabelText('Montaż pleców')
    expect(within(mount).getAllByRole('option').map((o) => o.textContent)).toEqual(['z projektu: Nakładane', 'Nakładane', 'Wpuszczane'])
    expect(mount).toHaveValue('')
    await userEvent.selectOptions(mount, 'Wpuszczane')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), [expect.objectContaining({ materials: { back_mount: 'inset', parts: { 'Plecy#1': 'p1' } } })], [], [], [])

    dialog = await open()
    expect(within(dialog).getByLabelText('Montaż pleców')).toHaveValue('inset')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()

    dialog = await open()
    await userEvent.selectOptions(within(dialog).getByLabelText('Element: Plecy'), 'HDF 3 mm')
    expect(within(dialog).queryByLabelText('Montaż pleców')).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), [expect.objectContaining({ materials: { parts: { 'Plecy#1': 'h1' } } })], [], [], [])
  })

  test('a board back is overlaid or inset for the whole project or a cabinet group, and a cabinet inherits the mounting', async () => {
    const sheet = { vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 }
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 80, ...sheet, kind: 'board' },
      { id: 'h1', name: 'HDF 3 mm', price: 12, ...sheet, kind: 'hdf' },
    ])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, back_plate_id: 'h1' })
    await screen.findByLabelText('Korpus')
    expect(screen.queryByLabelText('Montaż pleców')).toBeNull()
    const overlaid = summaryRow('Korpus')
    await userEvent.selectOptions(screen.getByLabelText('Plecy'), 'p1')
    const mount = screen.getByLabelText('Montaż pleców')
    expect(within(mount).getAllByRole('option').map((o) => o.textContent)).toEqual(['Nakładane', 'Wpuszczane'])
    expect(mount).toHaveValue('overlay')
    await userEvent.selectOptions(mount, 'Wpuszczane')
    expect(summaryRow('Korpus')).not.toEqual(overlaid)

    await userEvent.click(screen.getByRole('button', { name: 'Materiały według grup' }))
    const groups = screen.getByRole('table', { name: 'Materiały według grup' })
    const lower = within(groups).getByLabelText('Dolne — Montaż pleców')
    expect(within(lower).getAllByRole('option').map((o) => o.textContent)).toEqual(['z projektu: Wpuszczane', 'Nakładane', 'Wpuszczane'])
    expect(lower).toHaveValue('')
    await userEvent.selectOptions(lower, 'Nakładane')
    expect(summaryRow('Korpus')).toEqual(overlaid)
    await userEvent.selectOptions(within(groups).getByLabelText('Górne — Plecy'), 'HDF 3 mm')
    expect(within(groups).queryByLabelText('Górne — Montaż pleców')).toBeNull()

    await cabinetAction('Materiały', 1)
    const dialog = screen.getByRole('dialog', { name: 'Materiały: D60' })
    expect(within(within(dialog).getByLabelText('Montaż pleców')).getByRole('option', { selected: true })).toHaveTextContent('z grupy: Nakładane')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith(
      'q1',
      expect.objectContaining({ back_plate_id: 'p1', back_mount: 'inset', group_materials: { lower: { back_mount: 'overlay' }, upper: { back: 'h1' } } }),
      [expect.objectContaining({ cabinet_id: 'c1' })],
      [],
      [],
      [],
    )
    expect(quotesApi.saveQuote.mock.lastCall![2][0].materials).toBeUndefined()

    cleanup()
    await renderEditor({ ...quote, back_plate_id: 'p1', back_mount: 'inset' })
    expect(await screen.findByLabelText('Montaż pleców')).toHaveValue('inset')
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()
  })

  test('a back switched to HDF resets its mounting, so a group with a board back inherits overlay', async () => {
    const sheet = { vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 }
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 80, ...sheet, kind: 'board' },
      { id: 'h1', name: 'HDF 3 mm', price: 12, ...sheet, kind: 'hdf' },
    ])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, back_plate_id: 'p1', back_mount: 'inset', group_materials: { lower: { back_mount: 'inset' }, upper: { back: 'p1', back_mount: 'inset' } } })
    await screen.findByLabelText('Montaż pleców')
    await userEvent.selectOptions(screen.getByLabelText('Plecy'), 'h1')
    expect(screen.queryByLabelText('Montaż pleców')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Materiały według grup' }))
    const groups = screen.getByRole('table', { name: 'Materiały według grup' })
    expect(within(groups).queryByLabelText('Dolne — Montaż pleców')).toBeNull()
    await userEvent.selectOptions(within(groups).getByLabelText('Dolne — Plecy'), 'Płyta biała')
    expect(within(groups).getByLabelText('Dolne — Montaż pleców')).toHaveValue('')
    expect(within(within(groups).getByLabelText('Dolne — Montaż pleców')).getByRole('option', { selected: true })).toHaveTextContent('z projektu: Nakładane')
    await userEvent.selectOptions(within(groups).getByLabelText('Górne — Plecy'), 'HDF 3 mm')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith(
      'q1',
      expect.objectContaining({ back_plate_id: 'h1', back_mount: 'overlay', group_materials: { lower: { back: 'p1' }, upper: { back: 'h1' } } }),
      expect.anything(),
      [],
      [],
      [],
    )
  })

  test('a project cabinet starts from the banding of its dictionary cabinet and keeps its own changes', async () => {
    refs.listCabinets.mockResolvedValue([{ ...d60, edge_banding: { bok: [2, 2] } }])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, edge_banding_price: 3.5, pvc_edge_price: 1.5 })
    expect((await screen.findByRole('rowheader', { name: 'Oklejanie' })).closest('tr')).toHaveTextContent('7,18 mb')
    expect(within(itemRow(1)).queryByText('własne okleiny')).toBeNull()
    await cabinetAction('Materiały', 1)
    const dialog = screen.getByRole('dialog', { name: 'Materiały: D60' })
    await userEvent.click(within(dialog).getByText('Elementy szafki (zaawansowane)'))
    const sideHeight = within(dialog).getByLabelText('Bok — przód / tył (wysokość)')
    expect(sideHeight).toHaveValue('2')
    await userEvent.selectOptions(sideHeight, '1')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(summaryRow('Oklejanie').details).toBe('5,74 mb × (3,50 + 1,50) zł/mb netto')
    expect(within(itemRow(1)).getByText('własne okleiny')).toBeInTheDocument()
    expect(within(itemRow(1)).queryByText('własne materiały')).toBeNull()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), [expect.objectContaining({ materials: { edges: { bok: [1, 2] } } })], [], [], [])
  })

  test('saved own banding shows in the dialog and saving it unchanged leaves the project unchanged', async () => {
    const materials = { edges: { polka: [0, 0], bok: [2, 1] }, parts: { 'Bok#2': 'p1' } }
    await renderEditor({ ...quote, items: [{ ...quote.items[0], materials }] })
    await cabinetAction('Materiały', 1)
    const dialog = screen.getByRole('dialog', { name: 'Materiały: D60' })
    await userEvent.click(within(dialog).getByText('Elementy szafki (zaawansowane)'))
    expect(within(dialog).getByLabelText('Bok — przód / tył (wysokość)')).toHaveValue('2')
    expect(within(dialog).getByLabelText('Bok — góra / dół (głębokość)')).toHaveValue('1')
    expect(within(dialog).getByLabelText('Półka — przód / tył (szerokość)')).toHaveValue('0')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()
  })

  test('fronts are chosen as front plates only: the project, cabinet groups and cabinets have no front finish pickers', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    expect(await screen.findByLabelText('Korpus')).toBeInTheDocument()
    expect(screen.queryByLabelText('Wykończenie frontów')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Materiały według grup' }))
    expect(screen.getByLabelText('Dolne — Fronty')).toBeInTheDocument()
    expect(screen.queryByLabelText('Dolne — Wykończenie')).toBeNull()

    await cabinetAction('Materiały', 1)
    const dialog = screen.getByRole('dialog', { name: 'Materiały: D60' })
    expect(within(dialog).queryByLabelText('Wykończenie frontów')).toBeNull()
    await userEvent.selectOptions(within(dialog).getByLabelText('Widoczny bok'), 'Lewy')
    expect(within(dialog).getByLabelText('Płyta widocznego boku')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Wykończenie widocznego boku')).toBeNull()
    await userEvent.click(within(dialog).getByText('Elementy szafki (zaawansowane)'))
    expect(within(dialog).getByLabelText('Element: Drzwi')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Wykończenie: Drzwi')).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))

    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote.mock.lastCall![1]).not.toHaveProperty('front_finish_id')
    expect(quotesApi.saveQuote.mock.lastCall![2][0]).toMatchObject({ visible_sides: 'left' })
  })

  test('36 mm edge banding and panel gluing are charged for the quantities entered in the project', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, thick_banding_price: 9, panel_gluing_price: 50, services_vat_rate: 8 })
    expect(await screen.findByLabelText('Oklejanie 36 mm (zł/mb)')).toHaveValue('9,00')
    const rows = () => within(screen.getByRole('table', { name: 'Podsumowanie projektu' })).queryAllByRole('rowheader').map((r) => r.textContent)
    expect(rows()).not.toContain('Oklejanie 36 mm')
    const banding = screen.getByLabelText('Oklejanie 36 mm — ilość (mb)')
    await userEvent.type(banding, 'x')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Oklejanie 36 mm — ilość: podaj liczbę, np. 2,5')).toBeInTheDocument()
    await userEvent.clear(banding)
    await userEvent.type(banding, '3,5')
    await userEvent.type(screen.getByLabelText('Sklejanie formatek — ilość (m²)'), '1,25')
    expect(summaryRow('Oklejanie 36 mm')).toEqual({ details: '3,50 mb × 9,00 zł/mb netto', net: '31,50 zł', gross: '34,02 zł' })
    expect(summaryRow('Sklejanie formatek')).toEqual({ details: '1,25 m² × 50,00 zł/m² netto', net: '62,50 zł', gross: '67,50 zł' })
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith(
      'q1',
      expect.objectContaining({ thick_banding_price: 9, panel_gluing_price: 50, thick_banding_m: 3.5, panel_gluing_m2: 1.25 }),
      expect.anything(),
      [],
      [],
      [],
    )
  })

  test('worktop corner joints are charged per joint at the project price, shown only when there are any', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, worktop_joint_price: 100, services_vat_rate: 8 })
    expect(await screen.findByLabelText('Łączenie blatów — pasówka (zł/szt.)')).toHaveValue('100,00')
    const rows = () => within(screen.getByRole('table', { name: 'Podsumowanie projektu' })).queryAllByRole('rowheader').map((r) => r.textContent)
    expect(rows()).not.toContain('Łączenie blatów (pasówka)')
    const joints = screen.getByLabelText('Łączenia blatów (szt.)')
    expect(joints).toHaveValue('0')
    for (const wrong of ['21', '1,5', '-1']) {
      await userEvent.clear(joints)
      await userEvent.type(joints, wrong)
      await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
      expect(screen.getByText('Łączenia blatów: liczba całkowita od 0 do 20')).toBeInTheDocument()
    }
    await userEvent.clear(joints)
    await userEvent.type(joints, '2')
    expect(summaryRow('Łączenie blatów (pasówka)')).toEqual({ details: '2 szt. × 100,00 zł netto', net: '200,00 zł', gross: '216,00 zł' })
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ worktop_joint_price: 100, worktop_joints: 2 }), expect.anything(), [], [], [])
    await userEvent.clear(joints)
    expect(rows()).not.toContain('Łączenie blatów (pasówka)')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ worktop_joints: 0 }), expect.anything(), [], [], [])
  })

  test('a project has a start date, a deadline no earlier than the start, a multi-line address and the client e-mail', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, start_date: '2026-10-15', due_date: null, client_email: '' })
    expect(await screen.findByLabelText('Data rozpoczęcia')).toHaveValue('2026-10-15')
    expect(screen.getByLabelText('Termin ukończenia')).toHaveValue('')
    const address = screen.getByLabelText('Adres')
    expect(address.tagName).toBe('TEXTAREA')
    await userEvent.clear(address)
    await userEvent.type(address, 'ul. Długa 1{Enter}05-600 Grójec')
    await userEvent.type(screen.getByLabelText('E-mail'), 'jan@')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Podaj poprawny adres e-mail klienta')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('E-mail'), 'example.com')
    fireEvent.change(screen.getByLabelText('Termin ukończenia'), { target: { value: '2026-10-01' } })
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Termin ukończenia nie może być wcześniej niż data rozpoczęcia')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Termin ukończenia'), { target: { value: '2026-12-18' } })
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith(
      'q1',
      expect.objectContaining({ start_date: '2026-10-15', due_date: '2026-12-18', client_email: 'jan@example.com', client_address: 'ul. Długa 1\n05-600 Grójec' }),
      expect.anything(),
      [],
      [],
      [],
    )
  })

  test('a project is marked as completed, stays editable, and can be reopened', async () => {
    quotesApi.completeQuote.mockResolvedValue(undefined)
    quotesApi.reopenQuote.mockResolvedValue(undefined)
    quotesApi.getQuote.mockResolvedValueOnce(quote).mockResolvedValueOnce({ ...quote, status: 'completed', completed_at: '2026-10-20T10:00:00Z' }).mockResolvedValueOnce(quote)
    await renderEditor()
    await userEvent.click(await topBar().findByRole('button', { name: 'Oznacz jako gotowy do realizacji' }))
    expect(quotesApi.completeQuote).toHaveBeenCalledWith('q1')
    expect(await screen.findByText('Projekt gotowy do realizacji od 20.10.2026 — możesz go dalej edytować.')).toBeInTheDocument()
    expect(screen.getByLabelText('Nazwa projektu')).toBeEnabled()
    expect(topBar().getByRole('link', { name: '← Projekty w realizacji' })).toHaveAttribute('href', '/admin/projekty/aktualne')
    await userEvent.click(topBar().getByRole('button', { name: 'Przywróć do aktualnych' }))
    expect(quotesApi.reopenQuote).toHaveBeenCalledWith('q1')
    expect(await topBar().findByRole('button', { name: 'Oznacz jako gotowy do realizacji' })).toBeInTheDocument()
  })

  test('an editable project shows the time the norms give; a project in realization does not', async () => {
    settings.getFurnitureSettings.mockResolvedValue({ cutting_minutes: 2, drilling_minutes: 2, banding_m_per_hour: 80, assembly_hours_per_day: 8, custom_assembly_minutes: 15, external_banding_days: 5, lacquer_days: 7, stage_offset_days: 1, banding_external_default: false })
    await renderEditor()
    expect(await screen.findByText(/^Z norm warsztatu: ok\. \d+ (dzień roboczy|dni robocze|dni roboczych) \(start \d\d\.\d\d, koniec \d\d\.\d\d\)\.$/)).toBeInTheDocument()
    cleanup()
    settings.getFurnitureSettings.mockClear()
    await renderEditor({ ...quote, status: 'in_production', production_started_at: '2026-10-20T10:00:00Z' })
    await screen.findByDisplayValue('Kuchnia Kowalski')
    expect(screen.queryByText(/Z norm warsztatu/)).toBeNull()
    expect(settings.getFurnitureSettings).not.toHaveBeenCalled()
  })

  test('a ready project can start its realization from a dialog that shows the planned stages', async () => {
    settings.getFurnitureSettings.mockResolvedValue({
      cutting_minutes: 2,
      drilling_minutes: 2,
      banding_m_per_hour: 80,
      assembly_hours_per_day: 8,
      custom_assembly_minutes: 15,
      external_banding_days: 5,
      lacquer_days: 7,
      stage_offset_days: 1,
      banding_external_default: false,
      material_delivery_days: 3,
    })
    productionApi.startProduction.mockResolvedValue(undefined)
    refs.listAccessories.mockResolvedValue([{ id: 'a1', name: 'Zawias', price: 12, vat_rate: 23, is_active: true, type_id: 't1', type_name: 'Zawiasy', type_code: null, assembly_minutes: 3 }])
    await renderEditor({ ...quote, status: 'completed', completed_at: '2026-10-20T10:00:00Z' })
    await userEvent.click(topBar().getByRole('button', { name: 'Rozpocznij realizację' }))
    const dialog = await screen.findByRole('dialog', { name: 'Rozpocznij realizację: Kuchnia Kowalski' })
    expect(await within(dialog).findByText('Cięcie zaplanowano po dostawie materiału: 3 dni robocze od dziś. Zmień start Formatek, jeśli materiał będzie wcześniej.')).toBeInTheDocument()
    const rows = (await within(dialog).findAllByRole('row')).slice(1).map((r) => within(r).getAllByRole('cell').slice(0, 3).map(cellText))
    expect(rows).toEqual([
      ['Formatki', 'Warsztat', '7 formatek'],
      ['Oklejanie', 'Warsztat', '5 mb'],
      ['Wiercenie', 'Warsztat', '7 formatek'],
      ['Skręcanie', 'Warsztat', '1 szt. · 21 min'],
      ['Pakowanie', 'Warsztat', '1 szafka'],
    ])
    expect(within(dialog).getByLabelText('Cięcie i oklejanie')).toHaveValue('workshop')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rozpocznij' }))
    expect(productionApi.startProduction).toHaveBeenCalledWith('q1', false, expect.arrayContaining([expect.objectContaining({ stage: 'assembly', total: 1, total_minutes: 21 })]))
    expect(await screen.findByText('Realizacja q1')).toBeInTheDocument()
  })

  test('the start dialog lets the owner set each stage\'s dates before starting and recompute them from the norms', async () => {
    settings.getFurnitureSettings.mockResolvedValue({
      cutting_minutes: 2,
      drilling_minutes: 2,
      banding_m_per_hour: 80,
      assembly_hours_per_day: 8,
      custom_assembly_minutes: 15,
      external_banding_days: 5,
      lacquer_days: 7,
      stage_offset_days: 1,
      banding_external_default: false,
    })
    productionApi.startProduction.mockResolvedValue(undefined)
    await renderEditor({ ...quote, status: 'completed', completed_at: '2026-10-20T10:00:00Z' })
    await userEvent.click(topBar().getByRole('button', { name: 'Rozpocznij realizację' }))
    const dialog = await screen.findByRole('dialog', { name: 'Rozpocznij realizację: Kuchnia Kowalski' })
    const cuttingStart = await within(dialog).findByLabelText('Start: Formatki')
    fireEvent.change(cuttingStart, { target: { value: '2027-03-01' } })
    fireEvent.blur(cuttingStart)
    expect(within(dialog).getByLabelText('Start: Skręcanie')).toHaveValue('2027-03-04')
    const bandingEnd = within(dialog).getByLabelText('Koniec: Oklejanie')
    fireEvent.change(bandingEnd, { target: { value: '2027-03-04' } })
    fireEvent.blur(bandingEnd)
    expect(within(dialog).getByLabelText('Koniec: Wiercenie')).toHaveValue('2027-03-05')
    expect(within(dialog).getByLabelText('Koniec: Skręcanie')).toHaveValue('2027-03-08')

    await userEvent.click(within(dialog).getByRole('button', { name: 'Rozpocznij' }))
    expect(productionApi.startProduction).toHaveBeenCalledWith('q1', false, [
      expect.objectContaining({ stage: 'cutting', planned_start: '2027-03-01', planned_end: '2027-03-01' }),
      expect.objectContaining({ stage: 'banding', planned_start: '2027-03-02', planned_end: '2027-03-04' }),
      expect.objectContaining({ stage: 'drilling', planned_start: '2027-03-03', planned_end: '2027-03-05' }),
      expect.objectContaining({ stage: 'assembly', total: 1, total_minutes: 15, planned_start: '2027-03-04', planned_end: '2027-03-08' }),
      expect.objectContaining({ stage: 'packing', total: 1, planned_start: '2027-03-05', planned_end: '2027-03-09' }),
    ])
  })

  test('the start dialog recomputes the dates from the norms on request', async () => {
    settings.getFurnitureSettings.mockResolvedValue({
      cutting_minutes: 2,
      drilling_minutes: 2,
      banding_m_per_hour: 80,
      assembly_hours_per_day: 8,
      custom_assembly_minutes: 15,
      external_banding_days: 5,
      lacquer_days: 7,
      stage_offset_days: 1,
      banding_external_default: false,
    })
    await renderEditor({ ...quote, status: 'completed', completed_at: '2026-10-20T10:00:00Z' })
    await userEvent.click(topBar().getByRole('button', { name: 'Rozpocznij realizację' }))
    const dialog = await screen.findByRole('dialog', { name: 'Rozpocznij realizację: Kuchnia Kowalski' })
    const cuttingStart = await within(dialog).findByLabelText('Start: Formatki')
    const estimated = cuttingStart.getAttribute('value')
    fireEvent.change(cuttingStart, { target: { value: '2027-03-01' } })
    fireEvent.blur(cuttingStart)
    expect(cuttingStart).toHaveValue('2027-03-01')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Przelicz z norm' }))
    expect(cuttingStart).toHaveValue(estimated)
  })

  test('the start dialog opens on load from the list link and shows the API error inline', async () => {
    settings.getFurnitureSettings.mockResolvedValue({
      cutting_minutes: 2,
      drilling_minutes: 2,
      banding_m_per_hour: 80,
      assembly_hours_per_day: 8,
      custom_assembly_minutes: 15,
      external_banding_days: 5,
      lacquer_days: 7,
      stage_offset_days: 1,
      banding_external_default: true,
    })
    productionApi.startProduction.mockRejectedValue(new Error('Nieprawidłowe dane realizacji.'))
    await renderEditor({ ...quote, status: 'completed' }, 'someone@x.pl', '?start=1')
    const dialog = await screen.findByRole('dialog', { name: 'Rozpocznij realizację: Kuchnia Kowalski' })
    expect(await within(dialog).findByLabelText('Cięcie i oklejanie')).toHaveValue('external')
    for (const stage of ['Formatki', 'Oklejanie']) expect(within(within(dialog).getByRole('cell', { name: stage }).closest('tr')!).getByText('Zewnętrzne')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rozpocznij' }))
    expect(productionApi.startProduction).toHaveBeenCalledWith('q1', true, expect.anything())
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Nieprawidłowe dane realizacji.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('a project in production is read-only with a link to its realization', async () => {
    await renderEditor({ ...quote, status: 'in_production', completed_at: '2026-10-18T10:00:00Z', production_started_at: '2026-10-20T10:00:00Z' })
    expect(screen.getByText(/Projekt w realizacji od 20\.10\.2026 — edycja zablokowana\./)).toBeInTheDocument()
    expect(topBar().queryByRole('button', { name: 'Zapisz zmiany' })).toBeNull()
    expect(topBar().queryByRole('button', { name: 'Rozpocznij realizację' })).toBeNull()
    expect(screen.getByLabelText('Nazwa projektu')).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Otwórz realizację' })).toHaveAttribute('href', '/admin/realizacje/q1')
    cleanup()
    permissionsApi.fetchEnabledModules.mockResolvedValue([])
    await renderEditor({ ...quote, status: 'in_production', completed_at: '2026-10-18T10:00:00Z', production_started_at: '2026-10-20T10:00:00Z' })
    expect(screen.getByText(/Projekt w realizacji od 20\.10\.2026 — edycja zablokowana\./)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Otwórz realizację' })).toBeNull()
    cleanup()
    await renderEditor({ ...quote, status: 'completed', completed_at: '2026-10-18T10:00:00Z' }, 'someone@x.pl', '?start=1')
    expect(topBar().getByRole('button', { name: 'Przywróć do aktualnych' })).toBeInTheDocument()
    expect(topBar().queryByRole('button', { name: 'Rozpocznij realizację' })).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('refocusing the client field right after leaving it keeps the suggestions open', async () => {
    clientsApi.listClients.mockResolvedValue([{ id: 'k1', name: 'Jan Kowalski', phone: '600 100 200', email: '', address: '' }])
    await renderEditor({ ...quote, client_name: '', client_phone: '', client_address: '', client_id: null })
    const name = await screen.findByLabelText('Klient')
    await userEvent.type(name, 'kow')
    expect(await screen.findByRole('listbox', { name: 'Klienci z bazy' })).toBeInTheDocument()
    fireEvent.blur(name)
    fireEvent.focus(name)
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(screen.getByRole('listbox', { name: 'Klienci z bazy' })).toBeInTheDocument()
  })

  test('the client is picked from the client database or added to it in a dialog, and the project then points at that client', async () => {
    clientsApi.listClients.mockResolvedValue([
      { id: 'k1', name: 'Jan Kowalski', phone: '600 100 200', email: 'jan@example.com', address: 'ul. Długa 1' },
      { id: 'k2', name: 'Ewa Nowak', phone: '500', email: 'ewa@poczta.pl', address: '' },
      { id: 'k3', name: 'Łukasz Żak', phone: '700', email: '', address: '' },
    ])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, client_name: '', client_phone: '', client_address: '', client_id: null })
    const name = await screen.findByLabelText('Klient')
    expect(name).toHaveAttribute('role', 'combobox')
    // The client list loads after the editor; wait for the suggestions instead of reading them at once.
    const suggested = async () => within(await screen.findByRole('listbox', { name: 'Klienci z bazy' })).getAllByRole('option').map((o) => o.textContent)
    await userEvent.type(name, 'j')
    expect(await suggested()).toEqual(['Jan Kowalski · 600 100 200'])
    await userEvent.clear(name)
    await userEvent.type(name, '5')
    expect(await suggested()).toEqual(['Ewa Nowak · 500'])
    await userEvent.clear(name)
    await userEvent.type(name, 'POCZTA')
    expect(await suggested()).toEqual(['Ewa Nowak · 500'])
    await userEvent.clear(name)
    await userEvent.type(name, 'lukasz zak')
    expect(await suggested()).toEqual(['Łukasz Żak · 700'])
    await userEvent.clear(name)
    await userEvent.type(name, 'xyz')
    expect(screen.queryByRole('listbox', { name: 'Klienci z bazy' })).toBeNull()
    expect(screen.getByText('Brak klienta w bazie')).toBeInTheDocument()
    await userEvent.clear(name)
    await userEvent.type(name, 'a')
    expect(await suggested()).toHaveLength(3)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox', { name: 'Klienci z bazy' })).toBeNull()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    const active = screen.getAllByRole('option')[2]
    expect(name).toHaveAttribute('aria-activedescendant', active.id)
    expect(active).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{ArrowUp}{Enter}')
    expect(name).toHaveValue('Ewa Nowak')
    expect(screen.getByLabelText('E-mail')).toHaveValue('ewa@poczta.pl')
    expect(screen.getByText('z bazy klientów')).toBeInTheDocument()
    expect(screen.queryByRole('listbox', { name: 'Klienci z bazy' })).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Odłącz od bazy' }))
    await userEvent.clear(name)
    await userEvent.type(name, 'kowal')
    await userEvent.click(within(await screen.findByRole('listbox', { name: 'Klienci z bazy' })).getByRole('option', { name: 'Jan Kowalski · 600 100 200' }))
    expect(name).toHaveValue('Jan Kowalski')
    expect(screen.getByLabelText('E-mail')).toHaveValue('jan@example.com')
    expect(screen.getByText('z bazy klientów')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Dodaj do bazy klientów…' })).toBeNull()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ client_id: 'k1', client_name: 'Jan Kowalski', client_phone: '600 100 200' }), expect.anything(), [], [], [])

    await userEvent.click(screen.getByRole('button', { name: 'Odłącz od bazy' }))
    expect(screen.queryByText('z bazy klientów')).toBeNull()
    expect(screen.queryByLabelText('Zapisz do bazy klientów')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj do bazy klientów…' }))
    let dialog = screen.getByRole('dialog', { name: 'Nowy klient' })
    expect(within(dialog).getByLabelText('Nazwa')).toHaveValue('Jan Kowalski')
    expect(within(dialog).getByLabelText('Telefon')).toHaveValue('600 100 200')
    expect(within(dialog).getByLabelText('E-mail')).toHaveValue('jan@example.com')
    expect(within(dialog).getByText('Taki klient jest już w bazie')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Wybierz istniejącego' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('z bazy klientów')).toBeInTheDocument()
    expect(clientsApi.createClient).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Odłącz od bazy' }))
    await userEvent.clear(name)
    await userEvent.type(name, 'Adam Nowy')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj do bazy klientów…' }))
    dialog = screen.getByRole('dialog', { name: 'Nowy klient' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    clientsApi.createClient.mockRejectedValueOnce(new Error('Brak uprawnień do tego klienta.'))
    clientsApi.createClient.mockImplementationOnce(async (input) => ({ id: 'k9', ...input }))
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj do bazy klientów…' }))
    dialog = screen.getByRole('dialog', { name: 'Nowy klient' })
    expect(within(dialog).queryByText('Taki klient jest już w bazie')).toBeNull()
    expect(within(dialog).getByLabelText('Adres')).toHaveValue('ul. Długa 1')
    await userEvent.clear(within(dialog).getByLabelText('Adres'))
    await userEvent.type(within(dialog).getByLabelText('Adres'), 'ul. Nowa 5')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Brak uprawnień do tego klienta.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(clientsApi.createClient).toHaveBeenLastCalledWith({ name: 'Adam Nowy', phone: '600 100 200', email: 'jan@example.com', address: 'ul. Nowa 5' })
    expect(await screen.findByText('z bazy klientów')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByLabelText('Adres')).toHaveValue('ul. Nowa 5')
    expect(topBar().getByText('Niezapisane zmiany')).toBeInTheDocument()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ client_id: 'k9', client_name: 'Adam Nowy', client_address: 'ul. Nowa 5' }), expect.anything(), [], [], [])
    expect(quotesApi.saveQuote.mock.lastCall![1]).not.toHaveProperty('save_client')
    expect(await screen.findByText('Zapisano')).toBeInTheDocument()
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()

    cleanup()
    await renderEditor({ ...quote, status: 'archived', archived_at: '2026-10-18T10:00:00Z', client_name: 'Jan', client_id: null })
    expect(screen.getByLabelText('Klient')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Dodaj do bazy klientów…' })).toBeNull()
  })

  test('front boards are offered for fronts and backs, plain boards for every role, HDF for backs only, glass never for backs', async () => {
    const sheet = { vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 }
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 80, ...sheet, kind: 'board' },
      { id: 'a1', name: 'Akryl', price: 220, ...sheet, kind: 'front' },
      { id: 'h1', name: 'HDF 3 mm', price: 12, ...sheet, kind: 'hdf' },
      { id: 'g1', name: 'Szkło', price: 300, ...sheet, kind: 'front', no_banding: true },
    ])
    await renderEditor()
    await screen.findByLabelText('Korpus')
    const options = (label: string) => within(screen.getByLabelText(label)).getAllByRole('option').map((o) => o.textContent!.split(' · ')[0])
    expect(options('Korpus')).toEqual(['— bez płyty —', 'Płyta biała'])
    expect(options('Fronty')).toEqual(['— nie liczyć —', 'Akryl', 'Płyta biała', 'Szkło'])
    expect(options('Plecy')).toEqual(['— nie liczyć —', 'HDF 3 mm', 'Akryl', 'Płyta biała'])
  })

  test('the architect commission is added to the client price after the discount; no informational share rows are shown', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, discount_pct: 10, architect_commission_pct: 0, factory_discount_pct: 32, installation_pct: 12, customer_service_pct: 20 })
    const commission = await screen.findByLabelText('Prowizja architekta (%)')
    expect(within(screen.getByRole('table', { name: 'Podsumowanie projektu' })).queryByRole('rowheader', { name: /Prowizja architekta/ })).toBeNull()
    await userEvent.clear(commission)
    await userEvent.type(commission, '5')
    expect(summaryRow('Prowizja architekta (5%)')).toMatchObject({ net: '57,38 zł', gross: '70,58 zł' })
    expect(summaryRow('Cena dla klienta z prowizją')).toMatchObject({ net: '1205,06 zł', gross: '1482,23 zł' })
    for (const name of [/Cena fabryczna/, /Montaż/, /Obsługa klienta/]) expect(screen.queryByRole('rowheader', { name })).toBeNull()
    await userEvent.clear(commission)
    await userEvent.type(commission, '120')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(screen.getByText('Prowizja architekta: od 0 do 100 %')).toBeInTheDocument()
    await userEvent.clear(commission)
    await userEvent.type(commission, '5')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ architect_commission_pct: 5, discount_pct: 10 }), expect.anything(), [], [], [])
  })

  test('an emptied commission or discount field means 0 % in the prices and on save, not the last saved value', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, discount_pct: 10, architect_commission_pct: 10 })
    const commission = await screen.findByLabelText('Prowizja architekta (%)')
    expect(summaryRow('Prowizja architekta (10%)')).toBeTruthy()
    await userEvent.clear(commission)
    expect(screen.queryByRole('rowheader', { name: /Prowizja architekta/ })).toBeNull()
    await userEvent.clear(screen.getByLabelText('Rabat dla klienta (%)'))
    expect(screen.queryByText('Cena po rabacie')).toBeNull()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ architect_commission_pct: 0, discount_pct: 0 }), expect.anything(), [], [], [])
  })

  const computedPanels = {
    'Bok#1': { dims: [720, 510] },
    'Bok#2': { dims: [720, 510] },
    'Wieniec dolny#1': { dims: [564, 510] },
    'Szpros#1': { dims: [564, 100] },
    'Szpros#2': { dims: [564, 100] },
    'Plecy#1': { dims: [595, 715] },
    'Półka#1': { dims: [564, 500] },
  }

  test('editing a panel size stores every panel of the cabinet and locks its dimensions', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    expect(within(itemRow(1)).queryByText('własne formatki')).toBeNull()
    await cabinetAction('Formatki', 1)
    const dialog = screen.getByRole('dialog', { name: 'Formatki: D60' })
    expect(dialog).toHaveTextContent('Po zapisaniu zmienionych wymiarów szafka przestanie się przeliczać — jej szerokość, głębokość i wysokość zostaną zablokowane do czasu „Przywróć formatki”.')
    expect(within(dialog).queryByText(/Drzwi/)).toBeNull()
    expect(within(dialog).getAllByRole('row').slice(1).map((r) => within(r).getByRole('rowheader').textContent)).toEqual(['Bok 1', 'Bok 2', 'Wieniec dolny 1', 'Szpros 1', 'Szpros 2', 'Plecy 1', 'Półka 1'])
    expect(within(dialog).getByLabelText('Bok 1 — wysokość')).toHaveValue('720')
    expect(within(dialog).getByLabelText('Bok 1 — głębokość')).toHaveValue('510')
    expect(within(dialog).getByLabelText('Plecy 1 — szerokość')).toHaveValue('595')
    expect(within(dialog).getAllByRole('row')[1]).toHaveTextContent('18 mm')
    expect(within(dialog).queryByRole('button', { name: 'Przywróć formatki' })).toBeNull()
    const shelf = within(dialog).getByLabelText('Półka 1 — szerokość')
    await userEvent.clear(shelf)
    await userEvent.type(shelf, '780')
    expect(dialog).toHaveTextContent('Półka 1: 780 mm — więcej niż szerokość szafki (600 mm)')
    const side = within(dialog).getByLabelText('Bok 2 — głębokość')
    await userEvent.clear(side)
    await userEvent.type(side, '520')
    expect(dialog).toHaveTextContent('Bok 2: 520 mm — więcej niż głębokość szafki (510 mm)')
    await userEvent.clear(side)
    await userEvent.type(side, '505')
    expect(dialog).not.toHaveTextContent('Bok 2: ')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(within(itemRow(1)).getByText('własne formatki')).toBeInTheDocument()
    expect(within(itemRow(1)).getByText('formatka większa niż szafka')).toBeInTheDocument()
    expect(within(itemRow(1)).queryByText('własne materiały')).toBeNull()
    for (const label of ['Szerokość szafki 1', 'Głębokość szafki 1', 'Wysokość szafki 1']) expect(screen.getByLabelText(label)).toBeDisabled()
    expect(within(itemRow(1)).getByText('Formatki edytowane ręcznie — przywróć, aby zmienić wymiary szafki')).toBeInTheDocument()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    const panels = { ...computedPanels, 'Bok#2': { dims: [720, 505] }, 'Półka#1': { dims: [780, 500] } }
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), [expect.objectContaining({ width_mm: 600, depth_mm: 510, height_mm: 720, materials: { panels, panels_frozen: true } })], [], [], [])
    expect(Object.keys(quotesApi.saveQuote.mock.lastCall![2][0].materials.panels)).toEqual(Object.keys(panels).sort())
  })

  test('saving the computed panel sizes changes nothing; a size up to the panel thickness or over 5000 mm is refused; dishwashers have no panels', async () => {
    refs.listCabinets.mockResolvedValue([d60, { ...d60, id: 'z1', name: 'Zmywarka', cabinet_type: 'dishwasher', sections: [], accessories: [] }])
    await renderEditor({ ...quote, items: [...quote.items, { ...quote.items[0], cabinet_id: 'z1', offset_mm: 600 }] })
    expect(await cabinetActions(2)).not.toContain('Formatki')
    await cabinetAction('Formatki', 1)
    let dialog = screen.getByRole('dialog', { name: 'Formatki: D60' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()
    expect(within(itemRow(1)).queryByText('własne formatki')).toBeNull()

    await cabinetAction('Formatki', 1)
    dialog = screen.getByRole('dialog', { name: 'Formatki: D60' })
    const back = within(dialog).getByLabelText('Wieniec dolny 1 — głębokość')
    for (const bad of ['0', '18', '5001', '12a']) {
      await userEvent.clear(back)
      await userEvent.type(back, bad)
      await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Wieniec dolny 1: wymiar od 19 do 5000 mm')
    }
    const hdf = within(dialog).getByLabelText('Plecy 1 — wysokość')
    await userEvent.clear(back)
    await userEvent.type(back, '19')
    await userEvent.clear(hdf)
    await userEvent.type(hdf, '3')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Plecy 1: wymiar od 4 do 5000 mm')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }))
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()
  })

  test('saved panel sizes round-trip unchanged, survive the materials dialog and are restored with „Przywróć formatki”', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    const materials = { panels: { ...computedPanels, 'Półka#1': { dims: [560, 480] } }, panels_frozen: true, carcass: 'p1' }
    await renderEditor({ ...quote, items: [{ ...quote.items[0], width_mm: 600, depth_mm: 510, height_mm: 720, materials }] })
    expect(await screen.findByText('własne formatki')).toBeInTheDocument()
    expect(within(itemRow(1)).queryByText('formatka większa niż szafka')).toBeNull()
    expect(screen.getByLabelText('Szerokość szafki 1')).toBeDisabled()
    await cabinetAction('Formatki', 1)
    let dialog = screen.getByRole('dialog', { name: 'Formatki: D60' })
    expect(dialog).toHaveTextContent('Formatki tej szafki są edytowane ręcznie.')
    expect(within(dialog).getByLabelText('Półka 1 — szerokość')).toHaveValue('560')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()

    await cabinetAction('Materiały', 1)
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Materiały: D60' })).getByRole('button', { name: 'Zapisz' }))
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()

    await cabinetAction('Formatki', 1)
    dialog = screen.getByRole('dialog', { name: 'Formatki: D60' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Przywróć formatki' }))
    expect(screen.queryByText('własne formatki')).toBeNull()
    expect(screen.getByLabelText('Szerokość szafki 1')).toBeEnabled()
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.anything(), [{ cabinet_id: 'c1', wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null, materials: { carcass: 'p1' } }], [], [], [])
  })

  test('restoring after a plain freeze returns the cabinet to following the project; own sizes and a back unlike the project stay', async () => {
    const sheet = { vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 }
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 80, ...sheet, kind: 'board' },
      { id: 'h1', name: 'HDF 3 mm', price: 12, ...sheet, kind: 'hdf' },
    ])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    const restore = async () => {
      await cabinetAction('Formatki', 1)
      await userEvent.click(within(screen.getByRole('dialog', { name: 'Formatki: D60' })).getByRole('button', { name: 'Przywróć formatki' }))
    }
    await renderEditor({ ...quote, back_plate_id: 'h1' })
    await freezeShelf('500')
    expect(topBar().getByText('Niezapisane zmiany')).toBeInTheDocument()
    await restore()
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()
    expect(screen.getByLabelText('Wysokość szafki 1')).toHaveValue('')

    cleanup()
    const own = { ...quote.items[0], width_mm: 500, materials: { parts: { 'Plecy#1': 'p1' }, back_mount: 'inset' } }
    await renderEditor({ ...quote, back_plate_id: 'h1', items: [own] })
    await freezeShelf('400')
    await restore()
    expect(topBar().queryByText('Niezapisane zmiany')).toBeNull()
    expect(screen.getByLabelText('Szerokość szafki 1')).toHaveValue('500')
  })

  const freezeShelf = async (width: string) => {
    await cabinetAction('Formatki', 1)
    const dialog = screen.getByRole('dialog', { name: 'Formatki: D60' })
    await userEvent.clear(within(dialog).getByLabelText('Półka 1 — szerokość'))
    await userEvent.type(within(dialog).getByLabelText('Półka 1 — szerokość'), width)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
  }

  test('freezing pins the cabinet size, so a new project height no longer moves it', async () => {
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor()
    await freezeShelf('500')
    expect(screen.getByLabelText('Wysokość szafki 1')).toHaveValue('720')
    expect(screen.getByLabelText('Szerokość szafki 1')).toHaveValue('600')
    expect(screen.getByLabelText('Głębokość szafki 1')).toHaveValue('510')
    const frozenCost = summaryRow('Korpus')
    await userEvent.clear(screen.getByLabelText('Wysokość szafek dolnych (mm)'))
    await userEvent.type(screen.getByLabelText('Wysokość szafek dolnych (mm)'), '800')
    expect(screen.getByLabelText('Wysokość szafki 1')).toHaveValue('720')
    expect(summaryRow('Korpus')).toEqual(frozenCost)
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith('q1', expect.objectContaining({ lower_height_mm: 800 }), [expect.objectContaining({ height_mm: 720 })], [], [], [])
  })

  test('freezing pins the back plate and mounting; while frozen the back cannot be changed in the materials dialog or by the project', async () => {
    const sheet = { vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 }
    refs.listPlateCategories.mockResolvedValue([
      { id: 'p1', name: 'Płyta biała', price: 80, ...sheet, kind: 'board' },
      { id: 'h1', name: 'HDF 3 mm', price: 12, ...sheet, kind: 'hdf' },
    ])
    quotesApi.saveQuote.mockImplementation(async (_id, fields, items) => ({ ...quote, ...fields, items }))
    await renderEditor({ ...quote, back_plate_id: 'p1' })
    await freezeShelf('500')
    await cabinetAction('Materiały', 1)
    const dialog = screen.getByRole('dialog', { name: 'Materiały: D60' })
    expect(dialog).toHaveTextContent('Formatki edytowane ręcznie — przywróć, aby zmienić plecy')
    expect(within(dialog).getByLabelText('Plecy')).toBeDisabled()
    expect(within(dialog).getByLabelText('Element: Plecy')).toBeDisabled()
    expect(within(dialog).getByLabelText('Element: Plecy')).toHaveValue('p1')
    expect(within(dialog).getByLabelText('Montaż pleców')).toBeDisabled()
    expect(within(dialog).getByLabelText('Korpus')).toBeEnabled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zapisz' }))
    const frozenCost = summaryRow('Korpus')
    await userEvent.selectOptions(screen.getByLabelText('Montaż pleców'), 'Wpuszczane')
    await userEvent.click(screen.getByRole('button', { name: 'Materiały według grup' }))
    await userEvent.selectOptions(screen.getByLabelText('Dolne — Montaż pleców'), 'Wpuszczane')
    expect(summaryRow('Korpus')).toEqual(frozenCost)
    await userEvent.selectOptions(screen.getByLabelText('Plecy'), 'h1')
    await userEvent.click(topBar().getByRole('button', { name: 'Zapisz zmiany' }))
    expect(quotesApi.saveQuote).toHaveBeenLastCalledWith(
      'q1',
      expect.objectContaining({ back_plate_id: 'h1', back_mount: 'overlay', group_materials: {} }),
      [expect.objectContaining({ materials: expect.objectContaining({ parts: { 'Plecy#1': 'p1' }, back_mount: 'overlay', panels_frozen: true }) })],
      [],
      [],
      [],
    )
  })
})
