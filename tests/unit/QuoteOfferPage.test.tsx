import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const quotesApi = vi.hoisted(() => ({ getQuote: vi.fn() }))
const refs = vi.hoisted(() => ({
  listCabinets: vi.fn(),
  listDrawers: vi.fn(),
  listAccessories: vi.fn(),
  listPlateCategories: vi.fn(),
  listWorktopCategories: vi.fn(),
}))
vi.mock('../../src/admin/quotes/api', () => quotesApi)
const permissions = vi.hoisted(() => ({ fetchMyPermissions: vi.fn(), fetchEnabledModules: vi.fn() }))
vi.mock('../../src/permissions/api', () => permissions)
vi.mock('../../src/admin/dictionary/prices', async (importOriginal) => ({ ...(await importOriginal<object>()), listPrices: vi.fn().mockResolvedValue([]) }))
vi.mock('../../src/admin/cabinets/api', () => ({ listCabinets: refs.listCabinets }))
vi.mock('../../src/admin/drawers/api', () => ({ listDrawers: refs.listDrawers }))
vi.mock('../../src/admin/accessories/api', () => ({ listAccessories: refs.listAccessories }))
vi.mock('../../src/admin/plates/api', () => ({ listPlateCategories: refs.listPlateCategories }))
vi.mock('../../src/admin/worktops/api', () => ({ listWorktopCategories: refs.listWorktopCategories }))
const company = vi.hoisted(() => ({ getCompanyProfile: vi.fn() }))
vi.mock('../../src/admin/company/api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...company }))
const roomViews = vi.hoisted(() => ({ loaded: false, renderRoomViews: vi.fn() }))
vi.mock('../../src/admin/quotes/room/roomViews', () => {
  roomViews.loaded = true
  return { renderRoomViews: roomViews.renderRoomViews }
})
const sceneItems = vi.hoisted(() => ({ fail: false }))
vi.mock('../../src/admin/quotes/room/sceneItems', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/admin/quotes/room/sceneItems')>()
  return {
    ...actual,
    quoteSceneItems: (...args: Parameters<typeof actual.quoteSceneItems>) => {
      if (sceneItems.fail) throw new Error('bad item')
      return actual.quoteSceneItems(...args)
    },
  }
})
vi.mock('../../src/admin/offerFronts/api', () => ({ listOfferFronts: vi.fn().mockResolvedValue([{ id: 'f1', name: 'Akryl mat', price: 2400, vat_rate: 23, is_active: true }]) }))
const servicesApi = vi.hoisted(() => ({ listServices: vi.fn() }))
vi.mock('../../src/admin/services/api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...servicesApi }))

const { default: QuoteOfferPage } = await import('../../src/admin/quotes/QuoteOfferPage')
const { GrantsProvider } = await import('../../src/permissions/GrantsProvider')

const d60 = {
  id: 'c1',
  name: 'D60',
  cabinet_type: 'lower',
  width_mm: 600,
  depth_mm: 510,
  is_active: true,
  listed: true,
  sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }] }],
  accessories: [{ accessory_id: 'a1', name: 'Zawias', price: 12, quantity: 2 }],
}

const quote = {
  id: 'q1',
  name: 'Kuchnia Kowalski',
  client_name: 'Jan Kowalski',
  client_phone: '600 100 200',
  client_address: 'Grójec, ul. Długa 1',
  status: 'active',
  created_at: '2026-10-15T10:00:00Z',
  archived_at: null,
  author: 'admin@x.pl',
  plate_category_id: 'p1',
  worktop_category_id: 'w1',
  worktop_m: 2,
  coefficient: 2,
  discount_pct: 10,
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
  items: [{ cabinet_id: 'c1', wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null }],
  custom_cabinets: [],
  saves: [],
}

const cells = (table: HTMLElement) =>
  within(table)
    .getAllByRole('row')
    .filter((r) => within(r).queryAllByRole('cell').length > 0)
    .map((r) => within(r).getAllByRole('cell').map((c) => c.textContent!.replace(/\s+/g, ' ').trim()))

function mountOffer(q: Record<string, unknown>, grants: { admin: boolean; email: string }) {
  quotesApi.getQuote.mockResolvedValue(q)
  return render(
    <GrantsProvider {...grants}>
      <MemoryRouter initialEntries={['/admin/projekty/q1/oferta']}>
        <Routes>
          <Route path="/admin/projekty/:id/oferta" element={<QuoteOfferPage />} />
        </Routes>
      </MemoryRouter>
    </GrantsProvider>,
  )
}

async function renderOffer(q: Record<string, unknown> = quote) {
  mountOffer(q, { admin: true, email: 'admin@x.pl' })
  await screen.findByRole('heading', { name: 'Oferta — Kuchnia Kowalski' })
}

describe('QuoteOfferPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sceneItems.fail = false
    permissions.fetchEnabledModules.mockResolvedValue(['production'])
    refs.listCabinets.mockResolvedValue([d60])
    refs.listDrawers.mockResolvedValue([])
    refs.listAccessories.mockResolvedValue([{ id: 'a1', name: 'Zawias', price: 12, vat_rate: 23, is_active: true, type_code: null }])
    refs.listPlateCategories.mockResolvedValue([{ id: 'p1', name: 'Płyta biała', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070 }])
    refs.listWorktopCategories.mockResolvedValue([{ id: 'w1', name: 'Blat dąb', price: 250, vat_rate: 23, is_active: true }])
    servicesApi.listServices.mockResolvedValue([
      { id: 'k', name: 'Frezowanie kratki', description: '', unit: 'szt', price: 150, vat_rate: 23, minutes_per_unit: 30, is_active: true },
      { id: 'g', name: 'Gięty element', description: '', unit: 'mb', price: 90, vat_rate: 8, minutes_per_unit: 60, is_active: true },
    ])
    company.getCompanyProfile.mockResolvedValue({ company_name: '', owner_name: '', address: '', phone: '', email: '', nip: '', website: '', logo: null })
  })

  test('the header shows the company logo and data above the client', async () => {
    company.getCompanyProfile.mockResolvedValue({ company_name: 'Meble Nowak', owner_name: 'Anna Nowak', address: 'ul. Leśna 2\n05-600 Grójec', phone: '600 300 400', email: 'biuro@nowak.pl', nip: '123-456-78-90', website: 'nowak.pl', logo: 'data:image/png;base64,iVBORw0KGgo=' })
    await renderOffer()
    const block = await screen.findByRole('region', { name: 'Dane firmy' })
    expect(within(block).getByRole('img', { name: 'Logo Meble Nowak' })).toHaveAttribute('src', 'data:image/png;base64,iVBORw0KGgo=')
    for (const text of ['Meble Nowak', 'Anna Nowak', '600 300 400', 'biuro@nowak.pl', 'NIP 123-456-78-90', 'nowak.pl']) expect(within(block).getByText(text)).toBeInTheDocument()
    expect(within(block).getByText(/ul\. Leśna 2/)).toHaveClass('whitespace-pre-line')
    expect(block.compareDocumentPosition(screen.getByText('Jan Kowalski')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('without company data the header has no company block', async () => {
    await renderOffer()
    expect(screen.queryByRole('region', { name: 'Dane firmy' })).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.queryByText(/danych firmy/)).toBeNull()
  })

  test('a failed company data load still shows the offer, with a note that is not printed', async () => {
    company.getCompanyProfile.mockRejectedValue(new Error('boom'))
    await renderOffer()
    expect(await screen.findByText('Nie udało się wczytać danych firmy.')).toHaveClass('print:hidden')
    expect(screen.queryByRole('region', { name: 'Dane firmy' })).toBeNull()
  })

  test('shows the client, the items at client prices, the discount, VAT and the specification, without costs', async () => {
    await renderOffer({ ...quote, notes: 'Hurtownia daje dodatkowy upust' })
    expect(screen.getByText('Jan Kowalski')).toBeInTheDocument()
    expect(screen.getByText('Grójec, ul. Długa 1')).toBeInTheDocument()
    expect(screen.getByText('600 100 200')).toBeInTheDocument()
    expect(cells(await screen.findByRole('table', { name: 'Pozycje oferty' }))).toEqual([
      ['Szafki kuchenne wg projektu', '1 szt.', '338,50 zł'],
      ['Blat dąb', '2 mb', '1230,00 zł'],
    ])
    expect(within(screen.getByRole('table', { name: 'Pozycje oferty' })).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Pozycja', 'Ilość', 'Wartość brutto'])
    expect(cells(screen.getByRole('table', { name: 'Podsumowanie oferty' }))).toEqual([
      ['Razem brutto', '1568,50 zł'],
      ['Rabat 10%', '−156,85 zł'],
      ['Do zapłaty brutto', '1411,65 zł'],
      ['w tym netto 1147,68 zł · VAT 263,97 zł'],
    ])
    expect(cells(screen.getByRole('table', { name: 'Specyfikacja szafek' }))).toEqual([['1', 'D60', 'Dolna', '600 × 510 × 720']])
    expect(document.body.textContent).not.toMatch(/współczynnik|koszt/i)
    expect(document.body.textContent).not.toContain('Hurtownia daje dodatkowy upust')
  })

  test('the offer shows the client e-mail, the address line by line and the project deadline', async () => {
    await renderOffer({ ...quote, client_email: 'jan@example.com', client_address: 'ul. Długa 1\n05-600 Grójec', due_date: '2026-12-18' })
    expect(screen.getByText('jan@example.com')).toBeInTheDocument()
    expect(screen.getByText(/ul\. Długa 1/)).toHaveClass('whitespace-pre-line')
    expect(screen.getByText('Termin realizacji: 18.12.2026')).toBeInTheDocument()
  })

  test('without a discount the discount rows are left out; printing uses the browser', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    await renderOffer({ ...quote, discount_pct: 0 })
    expect(cells(await screen.findByRole('table', { name: 'Podsumowanie oferty' })).map((r) => r[0])).toEqual(['Razem brutto', 'Do zapłaty brutto', 'w tym netto 1275,20 zł · VAT 293,30 zł'])
    await userEvent.click(screen.getByRole('button', { name: 'Drukuj' }))
    expect(print).toHaveBeenCalled()
    expect(screen.getByRole('link', { name: '← Wróć do projektu' })).toHaveAttribute('href', '/admin/projekty/q1')
  })

  test('the architect commission is part of the offer prices without being shown', async () => {
    await renderOffer({ ...quote, architect_commission_pct: 5 })
    expect(cells(await screen.findByRole('table', { name: 'Pozycje oferty' }))).toEqual([
      ['Szafki kuchenne wg projektu', '1 szt.', '355,43 zł'],
      ['Blat dąb', '2 mb', '1291,50 zł'],
    ])
    expect(cells(screen.getByRole('table', { name: 'Podsumowanie oferty' }))).toEqual([
      ['Razem brutto', '1646,93 zł'],
      ['Rabat 10%', '−164,70 zł'],
      ['Do zapłaty brutto', '1482,23 zł'],
      ['w tym netto 1205,06 zł · VAT 277,17 zł'],
    ])
    expect(document.body.textContent).not.toMatch(/prowizj/i)
  })

  test('a carpenter opens the offer of an own project with the print permission, and of any project with view_all', async () => {
    const carpenter = { admin: false, email: 's@x.pl' }
    for (const [author, keys, shown] of [
      ['s@x.pl', ['quotes.print_own'], true],
      ['s@x.pl', [], false],
      ['admin@x.pl', ['quotes.print_own'], false],
      ['admin@x.pl', ['quotes.view_all'], true],
    ] as const) {
      permissions.fetchMyPermissions.mockResolvedValue(keys)
      const view = mountOffer({ ...quote, author }, carpenter)
      if (shown) expect(await screen.findByRole('heading', { name: 'Oferta — Kuchnia Kowalski' }), `${author} ${keys}`).toBeInTheDocument()
      else expect(await screen.findByRole('heading', { name: 'Brak uprawnień' }), `${author} ${keys}`).toBeInTheDocument()
      view.unmount()
    }
  })

  test('an offer by the front price list shows the kitchen per m² of each front type, then the worktop at client price', async () => {
    await renderOffer({ ...quote, offer_mode: 'fronts', offer_front_id: 'f1', offer_group_fronts: {} })
    expect(cells(await screen.findByRole('table', { name: 'Pozycje oferty' }))).toEqual([
      ['Kuchnia z frontami Akryl mat', '0,43 m²', '1269,36 zł'],
      ['Blat dąb', '2 mb', '1230,00 zł'],
    ])
    expect(cells(screen.getByRole('table', { name: 'Podsumowanie oferty' }))).toEqual([
      ['Razem brutto', '2499,36 zł'],
      ['Rabat 10%', '−249,94 zł'],
      ['Do zapłaty brutto', '2249,42 zł'],
      ['w tym netto 1828,80 zł · VAT 420,62 zł'],
    ])
    expect(document.body.textContent).not.toMatch(/współczynnik|koszt/i)
  })

  test('cost-mode lines add up to the gross total, 36 mm banding at the services VAT included', async () => {
    const lineSum = () => cells(screen.getByRole('table', { name: 'Pozycje oferty' })).reduce((s, r) => s + Number(r[2].replace(/[^\d,]/g, '').replace(',', '.')), 0)
    const banded = { ...quote, thick_banding_m: 10, thick_banding_price: 10, services_vat_rate: 8 }
    const view = mountOffer(banded, { admin: true, email: 'admin@x.pl' })
    expect(cells(await screen.findByRole('table', { name: 'Pozycje oferty' }))).toEqual([
      ['Szafki kuchenne wg projektu', '1 szt.', '554,50 zł'],
      ['Blat dąb', '2 mb', '1230,00 zł'],
    ])
    expect(cells(screen.getByRole('table', { name: 'Podsumowanie oferty' }))).toEqual([
      ['Razem brutto', '1784,50 zł'],
      ['Rabat 10%', '−178,45 zł'],
      ['Do zapłaty brutto', '1606,05 zł'],
      ['w tym netto 1327,68 zł · VAT 278,37 zł'],
    ])
    expect(lineSum().toFixed(2)).toBe('1784.50')
    view.unmount()
    await renderOffer({ ...banded, discount_pct: 0 })
    expect(cells(await screen.findByRole('table', { name: 'Podsumowanie oferty' }))[1]).toEqual(['Do zapłaty brutto', '1784,50 zł'])
    expect(lineSum().toFixed(2)).toBe('1784.50')
  })

  test('extra panels raise the cabinets line and the total of a cost offer without a line of their own', async () => {
    await renderOffer({ ...quote, panels: [{ name: 'Półka luźna', length_mm: 500, width_mm: 400, quantity: 1, edges_length: 0, edges_width: 0, role: 'carcass' }] })
    expect(cells(await screen.findByRole('table', { name: 'Pozycje oferty' }))).toEqual([
      ['Szafki kuchenne wg projektu', '1 szt.', '377,86 zł'],
      ['Blat dąb', '2 mb', '1230,00 zł'],
    ])
    expect(cells(screen.getByRole('table', { name: 'Podsumowanie oferty' })).slice(0, 2)).toEqual([
      ['Razem brutto', '1607,86 zł'],
      ['Rabat 10%', '−160,79 zł'],
    ])
    expect(document.body.textContent).not.toContain('Półka luźna')
  })

  test('extra services are offer lines by name at their own VAT in both modes, and the lines still add up to the gross total', async () => {
    const lineSum = () => cells(screen.getByRole('table', { name: 'Pozycje oferty' })).reduce((s, r) => s + Number(r[2].replace(/[^\d,]/g, '').replace(',', '.')), 0)
    const services = [
      { service_id: 'k', quantity: 3, price: 33.33, vat_rate: 23, note: 'w cokole' },
      { service_id: 'g', quantity: 1.5, price: 90, vat_rate: 8, note: '' },
    ]
    const withServices = { ...quote, discount_pct: 0, architect_commission_pct: 7, services }
    const view = mountOffer(withServices, { admin: true, email: 'admin@x.pl' })
    const costLines = cells(await screen.findByRole('table', { name: 'Pozycje oferty' }))
    expect(costLines.map((l) => l.slice(0, 2))).toEqual([
      ['Szafki kuchenne wg projektu', '1 szt.'],
      ['Frezowanie kratki', '3 szt.'],
      ['Gięty element', '1,5 mb'],
      ['Blat dąb', '2 mb'],
    ])
    expect(costLines[1][2]).toBe('263,19 zł')
    expect(costLines[2][2]).toBe('312,01 zł')
    const total = cells(screen.getByRole('table', { name: 'Podsumowanie oferty' }))[0][1]
    expect(lineSum().toFixed(2).replace('.', ',')).toBe(total.replace(/[^\d,]/g, ''))
    expect(document.body.textContent).not.toContain('w cokole')
    view.unmount()

    await renderOffer({ ...withServices, architect_commission_pct: 0, offer_mode: 'fronts', offer_front_id: 'f1', offer_group_fronts: {} })
    expect(cells(await screen.findByRole('table', { name: 'Pozycje oferty' }))).toEqual([
      ['Kuchnia z frontami Akryl mat', '0,43 m²', '1269,36 zł'],
      ['Blat dąb', '2 mb', '1230,00 zł'],
      ['Frezowanie kratki', '3 szt.', '245,98 zł'],
      ['Gięty element', '1,5 mb', '291,60 zł'],
    ])
    expect(cells(screen.getByRole('table', { name: 'Podsumowanie oferty' }))[0]).toEqual(['Razem brutto', '3036,94 zł'])
    expect(lineSum().toFixed(2)).toBe('3036.94')
  })

  test('worktop corner joints are part of the worktop line at client price, in both offer modes', async () => {
    const joints = { ...quote, discount_pct: 0, worktop_joints: 2, worktop_joint_price: 100, services_vat_rate: 8 }
    const view = mountOffer(joints, { admin: true, email: 'admin@x.pl' })
    expect(cells(await screen.findByRole('table', { name: 'Pozycje oferty' }))).toContainEqual(['Blat dąb', '2 mb · pasówka 2 szt.', '1662,00 zł'])
    view.unmount()
    await renderOffer({ ...joints, offer_mode: 'fronts', offer_front_id: 'f1', offer_group_fronts: {} })
    expect(cells(await screen.findByRole('table', { name: 'Pozycje oferty' }))).toEqual([
      ['Kuchnia z frontami Akryl mat', '0,43 m²', '1269,36 zł'],
      ['Blat dąb', '2 mb · pasówka 2 szt.', '1662,00 zł'],
    ])
    expect(cells(screen.getByRole('table', { name: 'Podsumowanie oferty' }))).toContainEqual(['Do zapłaty brutto', '2931,36 zł'])
  })

  test('the accessories box adds the project accessories, cabinet and drawer ones merged, right under the cabinet specification', async () => {
    const runner = { accessory_id: 'a2', name: 'Prowadnica', price: 50, quantity: 1 }
    const niska = { drawer_id: 'd1', drawer_name: 'Niska', back_height_mm: 84, accessories: [runner] }
    const s60 = { ...d60, id: 'c5', name: 'S60', sections: [{ kind: 'drawer', ...niska }, { kind: 'drawer', ...niska }] }
    refs.listCabinets.mockResolvedValue([d60, s60])
    refs.listAccessories.mockResolvedValue([
      { id: 'a1', name: 'Zawias', price: 12, vat_rate: 23, is_active: true, type_code: null },
      { id: 'a2', name: 'Prowadnica', price: 50, vat_rate: 23, is_active: true, type_code: null },
    ])
    await renderOffer({ ...quote, items: [quote.items[0], { ...quote.items[0], cabinet_id: 'c5', offset_mm: 600 }] })
    expect(screen.queryByRole('table', { name: 'Akcesoria' })).toBeNull()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Drukuj akcesoria' }))
    const table = screen.getByRole('table', { name: 'Akcesoria' })
    expect(cells(table)).toEqual([['Prowadnica', '2 szt.'], ['Zawias', '4 szt.']])
    expect(screen.getByRole('table', { name: 'Specyfikacja szafek' }).compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(table.closest('section')!).queryByText(/zł/)).toBeNull()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Drukuj akcesoria' }))
    expect(screen.queryByRole('table', { name: 'Akcesoria' })).toBeNull()
  })

  test('the specification names the functional labels of each cabinet', async () => {
    refs.listCabinets.mockResolvedValue([{ ...d60, labels: ['Zlew', 'Szuflady'] }])
    await renderOffer()
    expect(cells(screen.getByRole('table', { name: 'Specyfikacja szafek' }))).toEqual([['1', 'D60 (Zlew, Szuflady)', 'Dolna', '600 × 510 × 720']])
  })

  test('the specification shows the width and depth a project cabinet has of its own', async () => {
    await renderOffer({ ...quote, items: [{ ...quote.items[0], width_mm: 450, depth_mm: 330 }, { ...quote.items[0], offset_mm: 450, width_mm: 800 }] })
    expect(cells(await screen.findByRole('table', { name: 'Specyfikacja szafek' }))).toEqual([
      ['1', 'D60', 'Dolna', '450 × 330 × 720'],
      ['2', 'D60', 'Dolna', '800 × 510 × 720'],
    ])
  })

  describe('printing 3D views', () => {
    const fake = ({ walls }: { walls: string[] }) => Promise.resolve({ overview: 'data:image/png;base64,ALL', walls: walls.map((wall) => ({ wall, src: `data:image/png;base64,${wall}` })) })
    const twoWalls = {
      ...quote,
      island_x_mm: 1800,
      island_y_mm: 1500,
      items: [
        { cabinet_id: 'c1', wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null },
        { cabinet_id: 'c1', wall: 'east', offset_mm: 600, island_side: null, height_mm: null, host_position: null },
        { cabinet_id: 'c1', wall: null, offset_mm: null, island_side: 'a', height_mm: null, host_position: null },
      ],
    }
    const box = () => screen.getByRole('checkbox', { name: 'Drukuj widoki 3D' })

    test('checking the box adds a visualization with the overview and one view per wall with cabinets; unchecking removes it', async () => {
      roomViews.renderRoomViews.mockImplementation(fake)
      await renderOffer(twoWalls)
      expect(roomViews.loaded).toBe(false)
      expect(screen.queryByRole('region', { name: 'Wizualizacja' })).toBeNull()

      await userEvent.click(box())
      const section = await screen.findByRole('region', { name: 'Wizualizacja' })
      expect(section).toHaveClass('print:break-before-page')
      await within(section).findByRole('img', { name: 'Widok ogólny' })
      expect(within(section).getAllByRole('img').map((img) => [img.getAttribute('alt'), img.getAttribute('src')])).toEqual([
        ['Widok ogólny', 'data:image/png;base64,ALL'],
        ['Ściana A', 'data:image/png;base64,north'],
        ['Ściana B', 'data:image/png;base64,east'],
      ])
      expect(within(section).getAllByRole('figure').map((f) => f.textContent)).toEqual(['Widok ogólny', 'Ściana A', 'Ściana B'])
      const input = roomViews.renderRoomViews.mock.calls[0][0]
      expect(input.walls).toEqual(['north', 'east'])
      expect(input.items).toHaveLength(3)
      expect(input.room).toEqual({ width_mm: 3600, length_mm: 3000 })

      await userEvent.click(box())
      expect(screen.queryByRole('region', { name: 'Wizualizacja' })).toBeNull()
      expect(screen.queryByRole('img')).toBeNull()
    })

    test('printing waits until the views are ready', async () => {
      let finish: (v: unknown) => void = () => {}
      roomViews.renderRoomViews.mockImplementation(() => new Promise((resolve) => (finish = resolve)))
      await renderOffer()
      await userEvent.click(box())
      expect(await screen.findByText('Przygotowuję widoki…')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Drukuj' })).toBeDisabled()
      finish({ overview: 'data:image/png;base64,ALL', walls: [{ wall: 'north', src: 'data:image/png;base64,north' }] })
      expect(await screen.findByRole('img', { name: 'Ściana A' })).toBeInTheDocument()
      expect(screen.queryByText('Przygotowuję widoki…')).toBeNull()
      expect(screen.getByRole('button', { name: 'Drukuj' })).toBeEnabled()
    })

    test('when the views cannot be made the offer still prints, without them', async () => {
      roomViews.renderRoomViews.mockRejectedValue(new Error('WebGL is not available'))
      await renderOffer()
      await userEvent.click(box())
      expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się przygotować widoków 3D.')
      expect(screen.getByRole('alert')).toHaveClass('print:hidden')
      expect(screen.queryByRole('region', { name: 'Wizualizacja' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Drukuj' })).toBeEnabled()
    })

    test('a quote whose cabinets cannot be laid out in 3D still prints, without the views', async () => {
      sceneItems.fail = true
      await renderOffer()
      await userEvent.click(box())
      expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się przygotować widoków 3D.')
      expect(screen.queryByRole('region', { name: 'Wizualizacja' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Drukuj' })).toBeEnabled()
      expect(roomViews.renderRoomViews).not.toHaveBeenCalled()
    })
  })
})
