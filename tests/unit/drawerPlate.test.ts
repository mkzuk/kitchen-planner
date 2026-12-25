import { describe, expect, test } from 'vitest'
import type { Cabinet } from '../../src/admin/cabinets/cabinetLib'
import type { Quote, QuoteItem } from '../../src/admin/quotes/api'
import { panelsFor, totalsFor, type QuoteRefs } from '../../src/admin/quotes/quoteRefs'

const drawers: Cabinet = {
  id: 'c1',
  name: 'D60 szuflady',
  cabinet_type: 'lower',
  width_mm: 600,
  depth_mm: 510,
  sink: false,
  is_active: true,
  listed: true,
  sections: [
    { kind: 'drawer', drawer_id: 'd', drawer_name: 'Niska', back_height_mm: 84, accessories: [] },
    { kind: 'drawer', drawer_id: 'd', drawer_name: 'Niska', back_height_mm: 84, accessories: [] },
  ],
  accessories: [],
}
const tall: Cabinet = { ...drawers, id: 'c2', name: 'S60 szuflady', cabinet_type: 'tall' }
const plate = { id: 'p1', name: 'Dąb', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'board' as const }
const white = { ...plate, id: 'w1', name: 'Biała 16', price: 40 }
const grey = { ...plate, id: 'g1', name: 'Szara 16', price: 60 }
const black = { ...plate, id: 'b1', name: 'Czarna 16', price: 70 }
const hdf = { ...plate, id: 'h1', name: 'HDF', price: 12, kind: 'hdf' as const }
const refs: QuoteRefs = {
  cabinets: [drawers, tall],
  drawers: [],
  accessories: [],
  plates: [plate, white, grey, black, hdf],
  worktops: [],
  prices: { accessories: [], plates: [], worktops: [] },
}
const item = (materials: QuoteItem['materials'] = {}, cabinet_id = 'c1'): QuoteItem => ({ cabinet_id, wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null, materials })
const quote = (items: QuoteItem[], extra: Partial<Quote> = {}) =>
  ({
    id: 'q1',
    plate_category_id: 'p1',
    front_plate_id: null,
    back_plate_id: 'h1',
    worktop_category_id: null,
    worktop_m: 0,
    coefficient: 2,
    lower_height_mm: 720,
    upper_height_mm: 720,
    edge_banding_price: 3,
    panel_cutting_price: 5,
    price_date: '2026-10-01',
    room_width_mm: 1000,
    room_length_mm: 3000,
    frozen_prices: null,
    items,
    custom_cabinets: [],
    ...extra,
  }) as unknown as Quote

const totals = (q: Quote) => totalsFor(q, q.items, refs, q.frozen_prices)
const panels = (q: Quote) => panelsFor(q, q.items, refs, q.frozen_prices)
const drawerPanels = (q: Quote) => panels(q).filter((l) => l.name === 'Dno szuflady' || l.name === 'Plecy szuflady').map((l) => [l.name, l.quantity, l.plate_id ?? null])
const line = (q: Quote, role: string) => totals(q).materials.filter((l) => l.role === role).map(({ plate_id, cut_count, m2 }) => ({ plate_id, cut_count, m2 }))

describe('drawer plate', () => {
  test('without a drawer plate at any level the bottoms and backs of drawers stay in the carcass plate, with the same totals and cut list', () => {
    const q = quote([item()])
    expect(totals(q).materials).toEqual([
      { role: 'carcass', plate_id: 'p1', cut_count: 9, m2: 1.68, net: 134.4, gross: 165.31 },
      { role: 'back', plate_id: 'h1', cut_count: 1, m2: 0.43, net: 5.16, gross: 6.35 },
      { role: 'front', plate_id: null, cut_count: 2, m2: 0.42, net: 0, gross: 0 },
    ])
    expect(totals(q)).toMatchObject({ plate_m2: 1.68, plate_net: 139.56, cut_count: 10, banding_m: 6.08, cutting_net: 50 })
    expect(totals(q).groups.standard.plates).toEqual([{ plate_id: 'p1', m2: 1.68, net: 134.4 }, { plate_id: 'h1', m2: 0.43, net: 5.16 }])
    expect(panels(q).map((l) => [l.name, l.a, l.b, l.thickness, l.quantity, l.plate_id, l.net])).toEqual([
      ['Bok', 720, 510, 18, 2, 'p1', 58.75],
      ['Dno szuflady', 489, 476, 16, 2, 'p1', 37.24],
      ['Plecy', 715, 595, 3, 1, 'h1', 5.11],
      ['Plecy szuflady', 477, 84, 16, 2, 'p1', 6.41],
      ['Szpros', 564, 100, 18, 2, 'p1', 9.02],
      ['Wieniec dolny', 564, 510, 18, 1, 'p1', 23.01],
    ])
    const unset = quote([item()], { drawer_plate_id: null, group_materials: { lower: { back: 'h1' } } })
    expect(totals(unset)).toEqual(totals(q))
    expect(panels(unset)).toEqual(panels(q))
  })

  test('drawer bottoms and backs follow the carcass plate of their cabinet until a drawer plate is chosen', () => {
    const q = quote([item({ carcass: 'g1' })])
    expect(line(q, 'carcass')).toEqual([{ plate_id: 'g1', cut_count: 9, m2: 1.68 }])
    expect(line(q, 'drawer')).toEqual([])
    expect(drawerPanels(q)).toEqual([['Dno szuflady', 2, 'g1'], ['Plecy szuflady', 2, 'g1']])
    const own = quote([item({ parts: { 'Dno szuflady#1': 'g1' } })])
    expect(line(own, 'carcass')).toEqual([{ plate_id: 'p1', cut_count: 8, m2: 1.45 }, { plate_id: 'g1', cut_count: 1, m2: 0.23 }])
  })

  test('the drawer plate of the project takes the bottoms and backs out of the carcass plate and prices them on their own', () => {
    const q = quote([item()], { drawer_plate_id: 'w1' })
    const base = totals(quote([item()]))
    expect(totals(q).materials).toEqual([
      { role: 'carcass', plate_id: 'p1', cut_count: 5, m2: 1.13, net: 90.4, gross: 111.19 },
      { role: 'back', plate_id: 'h1', cut_count: 1, m2: 0.43, net: 5.16, gross: 6.35 },
      { role: 'drawer', plate_id: 'w1', cut_count: 4, m2: 0.55, net: 22, gross: 27.06 },
      { role: 'front', plate_id: null, cut_count: 2, m2: 0.42, net: 0, gross: 0 },
    ])
    expect(totals(q)).toMatchObject({ plate_m2: 1.13, plate_net: 117.56, cut_count: base.cut_count, banding_m: base.banding_m, cutting_net: base.cutting_net })
    expect(totals(q).groups.standard.plates).toEqual([
      { plate_id: 'p1', m2: 1.13, net: 90.4 },
      { plate_id: 'h1', m2: 0.43, net: 5.16 },
      { plate_id: 'w1', m2: 0.55, net: 22 },
    ])
    expect(drawerPanels(q)).toEqual([['Dno szuflady', 2, 'w1'], ['Plecy szuflady', 2, 'w1']])
    expect(panels(q).filter((l) => l.plate_id === 'w1').map((l) => [l.name, l.thickness, l.net])).toEqual([['Dno szuflady', 16, 18.62], ['Plecy szuflady', 16, 3.21]])
  })

  test('a cabinet takes the drawer plate of the project, then of its group, then its own, then of a single part', () => {
    const groups = { lower: { drawer: 'g1' } }
    const q = quote([item(), item({ drawer: 'b1' }), item({}, 'c2'), item({ drawer: 'b1', parts: { 'Dno szuflady#1': 'p1' } })], { drawer_plate_id: 'w1', group_materials: groups })
    expect(line(q, 'drawer')).toEqual([
      { plate_id: 'g1', cut_count: 4, m2: 0.55 },
      { plate_id: 'b1', cut_count: 7, m2: 0.86 },
      { plate_id: 'w1', cut_count: 4, m2: 0.55 },
      { plate_id: 'p1', cut_count: 1, m2: 0.23 },
    ])
  })

  test('a drawer plate missing from the plate list falls back to the carcass plate', () => {
    const q = quote([item({ drawer: 'gone' })], { drawer_plate_id: 'gone', group_materials: { lower: { drawer: 'gone' } } })
    expect(totals(q)).toEqual(totals(quote([item()])))
  })

  test('a frozen price of the drawer plate is kept', () => {
    const frozen = { accessories: {}, plate: 80, worktop: null, plates: { w1: 30 } }
    const q = quote([item()], { drawer_plate_id: 'w1', frozen_prices: frozen } as Partial<Quote>)
    expect(totals(q).materials.find((l) => l.role === 'drawer')).toMatchObject({ plate_id: 'w1', net: 16.5 })
  })
})
