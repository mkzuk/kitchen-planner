import { describe, expect, test } from 'vitest'
import type { Cabinet } from '../../src/admin/cabinets/cabinetLib'
import type { CustomCabinet, Quote, QuotePanel } from '../../src/admin/quotes/api'
import { panelsFor, quoteTotalsOf, totalsFor, type QuoteRefs } from '../../src/admin/quotes/quoteRefs'

const lower: Cabinet = {
  id: 'c1',
  name: 'D60',
  cabinet_type: 'lower',
  width_mm: 600,
  depth_mm: 510,
  is_active: true,
  listed: true,
  sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }] }],
  accessories: [],
}
const board = (id: string, price: number, extra: object = {}) => ({ id, name: id, price, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'board' as const, ...extra })
const refs: QuoteRefs = {
  cabinets: [lower],
  drawers: [],
  accessories: [],
  plates: [board('k1', 80), board('k2', 60), board('f1', 100, { kind: 'front' }), board('h1', 12, { kind: 'hdf' }), board('d1', 40)],
  worktops: [],
  prices: { accessories: [], plates: [], worktops: [] },
}
const panel = (role: QuotePanel['role'], name: string, extra: Partial<QuotePanel> = {}): QuotePanel => ({ name, length_mm: 500, width_mm: 400, quantity: 1, edges_length: 0, edges_width: 0, role, ...extra })
const quote = (panels: QuotePanel[], extra: Partial<Quote> = {}) =>
  ({
    id: 'q1',
    plate_category_id: 'k1',
    front_plate_id: 'f1',
    back_plate_id: 'h1',
    drawer_plate_id: null,
    worktop_category_id: null,
    worktop_m: 0,
    coefficient: 2,
    lower_height_mm: 720,
    upper_height_mm: 720,
    edge_banding_price: 3.5,
    pvc_edge_price: 1.5,
    panel_cutting_price: 4,
    price_date: '2026-10-01',
    frozen_prices: null,
    items: [],
    custom_cabinets: [],
    services: [],
    panels,
    ...extra,
  }) as unknown as Quote

const lines = (q: Quote) => quoteTotalsOf(q, refs).materials.map(({ role, plate_id, cut_count, net }) => [role, plate_id, cut_count, net])

describe('extra panels of a project', () => {
  test('each loose panel takes the project plate of its role; drawer panels take the carcass plate until a drawer plate is set', () => {
    const q = quote([panel('carcass', 'Półka'), panel('front', 'Blenda'), panel('back', 'Plecy'), panel('drawer', 'Dno')])
    expect(lines(q)).toEqual([
      ['carcass', 'k1', 2, 32],
      ['front', 'f1', 1, 20],
      ['back', 'h1', 1, 2.4],
    ])
    expect(lines({ ...q, drawer_plate_id: 'd1' })).toEqual([
      ['carcass', 'k1', 1, 16],
      ['front', 'f1', 1, 20],
      ['back', 'h1', 1, 2.4],
      ['drawer', 'd1', 1, 8],
    ])
  })

  test('a loose panel whose role has no project plate is cut but not priced', () => {
    const q = quote([panel('front', 'Blenda', { quantity: 2, edges_length: 2 })], { front_plate_id: null })
    expect(lines(q)).toEqual([['front', null, 2, 0]])
    expect(quoteTotalsOf(q, refs)).toMatchObject({ plate_net: 0, cutting_count: 2, banding_m: 2 })
    expect(panelsFor(q, q.items, refs, null, [], q.panels)).toEqual([
      { name: 'Blenda', a: 500, b: 400, thickness: 18, quantity: 2, m2: 0.4, plate: false, plate_id: null, cabinets: [], net: null, gross: null },
    ])
  })

  test('changing the project carcass plate moves the loose carcass panels to it, in the totals and the cut list', () => {
    const q = quote([panel('carcass', 'Półka'), panel('drawer', 'Dno')])
    expect(lines(q)).toEqual([['carcass', 'k1', 2, 32]])
    const moved = { ...q, plate_category_id: 'k2' }
    expect(lines(moved)).toEqual([['carcass', 'k2', 2, 24]])
    expect(panelsFor(moved, moved.items, refs, null, [], moved.panels).map((l) => [l.name, l.plate_id, l.net])).toEqual([
      ['Półka', 'k2', 12],
      ['Dno', 'k2', 12],
    ])
  })

  test('frozen plate prices of a locked project price its loose panels too', () => {
    const q = quote([panel('carcass', 'Półka'), panel('front', 'Blenda')], { frozen_prices: { accessories: {}, plate: 50, worktop: null, plates: { k1: 50, f1: 70 } } })
    expect(lines(q)).toEqual([
      ['carcass', 'k1', 1, 10],
      ['front', 'f1', 1, 14],
    ])
  })

  test('the cut list puts loose panels after the cabinet and custom panels cut from a plate, and unpriced ones last', () => {
    const custom: CustomCabinet[] = [{ name: 'Obudowa', accessories: [], drawers: [], panels: [{ plate_category_id: 'k1', length_mm: 2100, width_mm: 560, quantity: 1, edges_length: 0, edges_width: 0 }] }]
    const item = { cabinet_id: 'c1', wall: null, offset_mm: null, island_side: null, height_mm: null, host_position: null }
    const q = quote([panel('front', 'Blenda'), panel('carcass', 'Półka luźna')], { items: [item], custom_cabinets: custom, back_plate_id: null })
    const list = panelsFor(q, q.items, refs, null, custom, q.panels)
    const names = list.map((l) => l.name)
    expect(names.slice(-1)).toEqual(['Plecy'])
    expect(names.slice(-4, -1)).toEqual(['Formatka · k1', 'Blenda', 'Półka luźna'])
    expect(list.find((l) => l.name === 'Półka luźna')).toEqual({ name: 'Półka luźna', a: 500, b: 400, thickness: 18, quantity: 1, m2: 0.2, plate: true, plate_id: 'k1', cabinets: [], net: 16, gross: 19.68 })
    expect(totalsFor(q, q.items, refs, null, custom, [], q.panels).cutting_count).toBe(totalsFor(q, q.items, refs, null, custom).cutting_count + 2)
  })
})
