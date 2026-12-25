import { describe, expect, test } from 'vitest'
import type { Cabinet } from '../../src/admin/cabinets/cabinetLib'
import type { PlateCategory } from '../../src/admin/plates/api'
import type { Quote } from '../../src/admin/quotes/api'
import { totalsFor, type QuoteRefs } from '../../src/admin/quotes/quoteRefs'
import { stageTotals } from '../../src/admin/production/model/stageTotals'

const lower: Cabinet = {
  id: 'c1',
  name: 'D60',
  cabinet_type: 'lower',
  width_mm: 600,
  depth_mm: 510,
  is_active: true,
  listed: true,
  assembly_minutes: 20,
  sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }] }],
  accessories: [{ accessory_id: 'h', name: 'Zawias', price: 12, quantity: 2 }],
}
const front = (id: string, extra: Partial<PlateCategory> = {}): PlateCategory => ({ id, name: id, price: 100, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'front', ...extra })
const refs: QuoteRefs = {
  cabinets: [lower],
  drawers: [],
  accessories: [],
  plates: [front('lak', { needs_lacquer: true }), front('plain')],
  worktops: [],
  offerFronts: [],
  prices: { accessories: [], plates: [], worktops: [], offer_fronts: [] },
}
const item = { cabinet_id: 'c1', wall: null, offset_mm: null, island_side: null, height_mm: null, host_position: null }
const quote = {
  id: 'q1',
  plate_category_id: null,
  front_plate_id: 'lak',
  worktop_category_id: null,
  worktop_m: 0,
  coefficient: 2,
  lower_height_mm: 720,
  upper_height_mm: 720,
  price_date: '2026-10-01',
  frozen_prices: null,
  items: [item, item],
  custom_cabinets: [
    { name: 'Specjalna', accessories: [], drawers: [], panels: [{ plate_category_id: 'p1', length_mm: 500, width_mm: 400, quantity: 1, edges_length: 1, edges_width: 0 }] },
  ],
} as unknown as Quote

describe('stageTotals', () => {
  test('stage totals come from the same model as the price', () => {
    const t = stageTotals(quote, refs, 15)
    const totals = totalsFor(quote, quote.items, refs, null, quote.custom_cabinets)
    expect(t.cutting).toBe(t.drilling)
    expect(t.cutting).toBe(totals.cutting_count)
    expect(t.banding_m).toBe(Math.ceil(totals.banding_m))
    expect(t.lacquer).toBe(2)
    expect(t.assembly).toBe(3)
    expect(t.assembly_minutes).toBe(20 + 20 + 15)
    expect(t.accessories).toBe(4)
  })

  test('a project with only a dishwasher has one front to cut, drill and band around when it has a front plate, and one cabinet to assemble', () => {
    const dishwasher: Cabinet = { ...lower, id: 'z1', name: 'Zmywarka 60', cabinet_type: 'dishwasher', sections: [], accessories: [] }
    const frontPlate = { id: 'f1', name: 'Front', price: 100, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'front' as const }
    const only = { ...quote, front_plate_id: null, items: [{ ...item, cabinet_id: 'z1' }], custom_cabinets: [] } as unknown as Quote
    const withPlate = { ...only, front_plate_id: 'f1' } as unknown as Quote
    expect(stageTotals(withPlate, { ...refs, cabinets: [dishwasher], plates: [frontPlate] }, 15)).toMatchObject({ cutting: 1, drilling: 1, banding_m: 3, assembly: 1 })
    expect(stageTotals(only, { ...refs, cabinets: [dishwasher], plates: [frontPlate] }, 15)).toMatchObject({ cutting: 0, drilling: 0, banding_m: 0, assembly: 1 })
  })

  test('the lacquer stage counts the fronts whose plate needs lacquering', () => {
    const plain = { ...quote, front_plate_id: 'plain' } as unknown as Quote
    expect(stageTotals(plain, refs, 15).lacquer).toBe(0)
    const oneLacquered = { ...plain, items: [item, { ...item, materials: { parts: { 'Drzwi#1': 'lak' } } }] } as unknown as Quote
    expect(stageTotals(oneLacquered, refs, 15).lacquer).toBe(1)
  })
})

test('loose panels are cut, drilled and banded, but not assembled, packed or lacquered', () => {
  const panels = [
    { name: 'Blenda', length_mm: 720, width_mm: 100, quantity: 2, edges_length: 2, edges_width: 0, role: 'front' },
    { name: 'Półka', length_mm: 564, width_mm: 300, quantity: 3, edges_length: 1, edges_width: 0, role: 'carcass' },
  ]
  const withPanels = { ...quote, panels } as unknown as Quote
  const before = stageTotals(quote, refs, 15)
  const after = stageTotals(withPanels, refs, 15)
  expect(after.cutting).toBe(before.cutting + 5)
  expect(after.drilling).toBe(before.drilling + 5)
  const banding = (q: Quote) => totalsFor(q, q.items, refs, null, q.custom_cabinets, [], q.panels).banding_m
  expect(banding(withPanels)).toBeCloseTo(banding(quote) + 2.88 + 1.692, 1)
  expect(after.banding_m).toBe(Math.ceil(banding(withPanels)))
  expect(after).toMatchObject({ lacquer: before.lacquer, assembly: before.assembly, assembly_minutes: before.assembly_minutes, accessories: before.accessories, movento_sides: before.movento_sides })
  expect(before.lacquer).toBe(2)
})

test("a cabinet's own drawer list replaces its drawer accessories in prices and stage counts", () => {
  const runner = { accessory_id: 'r', name: 'Prowadnica', price: 50, quantity: 1 }
  const drawer = { drawer_id: 'd1', drawer_name: 'Szuflada', back_height_mm: 84, accessories: [runner] }
  const drawered: Cabinet = {
    ...lower,
    id: 'c2',
    sections: [
      { kind: 'drawer', ...drawer },
      { kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', ...drawer }] },
    ],
    accessories: [],
  }
  const x = { id: 'x', name: 'Cichy domyk', price: 10, vat_rate: 23, is_active: true, type_id: 't', type_code: null }
  const withDrawers: QuoteRefs = { ...refs, cabinets: [drawered], accessories: [x] }
  const plain = { ...quote, items: [{ ...item, cabinet_id: 'c2' }], custom_cabinets: [] } as unknown as Quote
  const own = { ...plain, items: [{ ...item, cabinet_id: 'c2', own_drawer_accessories: true, drawer_accessories: [{ accessory_id: 'x', quantity: 3 }] }] } as unknown as Quote
  const net = (q: Quote) => totalsFor(q, q.items, withDrawers, q.frozen_prices, []).drawer_accessories_net
  expect(net(plain)).toBe(100)
  expect(net(own)).toBe(30)
  expect(stageTotals(own, withDrawers, 15).accessories).toBe(stageTotals(plain, withDrawers, 15).accessories - 2 + 3)
  expect(net({ ...own, frozen_prices: { accessories: { x: 5 }, plate: null, worktop: null } })).toBe(15)
  expect(net({ ...own, accessory_prices: { x: 4 } })).toBe(12)
})

test('assembly minutes add each accessory\'s assembly time per piece, for cabinet and drawer accessories alike', () => {
  const runner = { accessory_id: 'r', name: 'Prowadnica', price: 50, quantity: 2 }
  const drawered: Cabinet = { ...lower, id: 'c3', sections: [{ kind: 'drawer', drawer_id: 'd1', drawer_name: 'Szuflada', back_height_mm: 84, accessories: [runner] }] }
  const accessory = (id: string, assembly_minutes?: number) => ({ id, name: id, price: 10, vat_rate: 23, is_active: true, type_id: 't', type_code: null, assembly_minutes })
  const timed: QuoteRefs = { ...refs, cabinets: [drawered], accessories: [accessory('h', 3), accessory('r', 5)] }
  const one = { ...quote, items: [{ ...item, cabinet_id: 'c3' }] } as unknown as Quote
  expect(stageTotals(one, timed, 15).assembly_minutes).toBe(20 + 15 + 2 * 3 + 2 * 5)
  expect(stageTotals(one, { ...timed, accessories: [accessory('h'), accessory('r', 0)] }, 15).assembly_minutes).toBe(20 + 15)
})

test('assembly minutes add each extra service\'s time per unit times its quantity', () => {
  const service = (id: string, minutes_per_unit: number) => ({ id, name: id, description: '', unit: 'szt' as const, price: 100, vat_rate: 23, minutes_per_unit, is_active: true })
  const timed: QuoteRefs = { ...refs, services: [service('k', 30), service('g', 45)] }
  const withServices = {
    ...quote,
    services: [
      { service_id: 'k', quantity: 2, price: 100, vat_rate: 23, note: '' },
      { service_id: 'g', quantity: 1.5, price: 100, vat_rate: 23, note: '' },
    ],
  } as unknown as Quote
  expect(stageTotals(withServices, timed, 15).assembly_minutes).toBe(stageTotals(quote, timed, 15).assembly_minutes + 2 * 30 + 68)
  expect(stageTotals(withServices, refs, 15).assembly_minutes).toBe(stageTotals(quote, refs, 15).assembly_minutes)
})

test('every Movento wooden drawer gives two sides to mill, in standard and custom cabinets, without changing the drilling count', () => {
  const wooden = (slide: 'tandem' | 'movento') => ({ kind: 'drawer' as const, drawer_id: slide, drawer_name: slide, back_height_mm: 84, wooden: slide, accessories: [] })
  const drawered: Cabinet = { ...lower, id: 'c4', sections: [wooden('movento'), wooden('tandem'), wooden('movento')], accessories: [] }
  const drawer = (id: string, kind: 'box' | 'wooden', slide: 'tandem' | 'movento' | null) => ({ id, name: id, kind, slide, back_height_mm: 84, is_active: true, accessories: [] })
  const withDrawers: QuoteRefs = { ...refs, cabinets: [lower, drawered], drawers: [drawer('m', 'wooden', 'movento'), drawer('t', 'wooden', 'tandem'), drawer('b', 'box', null)] }
  const custom = { name: 'Specjalna', accessories: [], drawers: [{ drawer_id: 'm', quantity: 3 }, { drawer_id: 't', quantity: 2 }, { drawer_id: 'b', quantity: 1 }], panels: [] }
  const standard = { ...quote, items: [{ ...item, cabinet_id: 'c4' }, { ...item, cabinet_id: 'c4' }, item], custom_cabinets: [] } as unknown as Quote
  expect(stageTotals(standard, withDrawers, 15).movento_sides).toBe(8)
  const both = { ...standard, custom_cabinets: [custom] } as unknown as Quote
  const t = stageTotals(both, withDrawers, 15)
  expect(t.movento_sides).toBe(8 + 6)
  expect(t.drilling).toBe(t.cutting)
  expect(stageTotals(quote, refs, 15).movento_sides).toBe(0)
})
