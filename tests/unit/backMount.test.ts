import { describe, expect, test } from 'vitest'
import type { Cabinet } from '../../src/admin/cabinets/cabinetLib'
import type { Quote, QuoteItem } from '../../src/admin/quotes/api'
import { cabinetPanelsFor, frontOfferFor, itemCabinet, panelsFor, totalsFor, type QuoteRefs } from '../../src/admin/quotes/quoteRefs'
import { stageTotals } from '../../src/admin/production/model/stageTotals'

const lower: Cabinet = {
  id: 'c1',
  name: 'D60',
  cabinet_type: 'lower',
  width_mm: 600,
  depth_mm: 510,
  sink: false,
  is_active: true,
  listed: true,
  sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }] }],
  accessories: [],
}
const plate = { id: 'p1', name: 'Płyta', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'board' as const }
const front = { ...plate, id: 'f1', name: 'Front', kind: 'front' as const }
const hdf = { ...plate, id: 'h1', name: 'HDF', price: 12, kind: 'hdf' as const }
const refsWith = (cabinet: Cabinet): QuoteRefs => ({
  cabinets: [cabinet],
  drawers: [],
  accessories: [],
  plates: [plate, front, hdf],
  worktops: [],
  offerFronts: [{ id: 'o1', name: 'Akryl', price: 2400, vat_rate: 23, is_active: true }],
  prices: { accessories: [], plates: [], worktops: [], offer_fronts: [] },
})
const item = (materials: QuoteItem['materials'] = {}): QuoteItem => ({ cabinet_id: 'c1', wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null, materials })
const quote = (items: QuoteItem[], back_plate_id: string | null = 'p1', extra: Partial<Quote> = {}) =>
  ({
    ...extra,
    id: 'q1',
    plate_category_id: 'p1',
    front_plate_id: 'f1',
    back_plate_id,
    worktop_category_id: null,
    worktop_m: 0,
    coefficient: 2,
    lower_height_mm: 720,
    upper_height_mm: 720,
    plinth_height_mm: 100,
    edge_banding_price: 3,
    panel_cutting_price: 5,
    price_date: '2026-10-01',
    offer_front_id: 'o1',
    room_width_mm: 1000,
    room_length_mm: 3000,
    island_x_mm: null,
    island_y_mm: null,
    island_rotation: 0,
    frozen_prices: null,
    items,
    custom_cabinets: [],
  }) as unknown as Quote

const panel = (q: Quote, name: string) => panelsFor(q, q.items, refsWith(lower)).find((l) => l.name === name)

describe('back mounting of a project cabinet', () => {
  test('a board back is overlaid by default and inset on request, with the shallower panels in the cut list', () => {
    expect(panel(quote([item()]), 'Plecy')).toMatchObject({ a: 720, b: 600, thickness: 18, plate_id: 'p1' })
    expect(panel(quote([item({ back_mount: 'overlay' })]), 'Plecy')).toMatchObject({ a: 720, b: 600, thickness: 18 })
    const inset = quote([item({ back_mount: 'inset' })])
    expect(panel(inset, 'Plecy')).toMatchObject({ a: 720, b: 564, thickness: 18 })
    expect(panel(inset, 'Wieniec dolny')).toMatchObject({ a: 564, b: 492 })
    expect(panel(quote([item()]), 'Wieniec dolny')).toMatchObject({ a: 564, b: 510 })
    expect(itemCabinet(inset, inset.items[0], refsWith(lower))).toMatchObject({ back: 'inset' })
  })

  test('the mounting is ignored with an HDF back, and a board chosen for the back panel alone counts as a board back', () => {
    const plain = quote([item()], 'h1')
    const ignored = quote([item({ back_mount: 'inset' })], 'h1')
    expect(panel(ignored, 'Plecy')).toMatchObject({ a: 715, b: 595, thickness: 3, plate_id: 'h1' })
    expect(totalsFor(ignored, ignored.items, refsWith(lower))).toEqual(totalsFor(plain, plain.items, refsWith(lower)))
    const own = quote([item({ back_mount: 'inset', parts: { 'Plecy#1': 'p1' } })], 'h1')
    expect(panel(own, 'Plecy')).toMatchObject({ a: 720, b: 564, thickness: 18, plate_id: 'p1' })
  })

  test('the project and group mounting apply to every cabinet with a board back unless the group or the cabinet says otherwise', () => {
    const upper: Cabinet = { ...lower, id: 'c2', cabinet_type: 'upper', depth_mm: 320 }
    const refs = { ...refsWith(lower), cabinets: [lower, upper] }
    const panelOf = (q: Quote, index: number, name: string) => cabinetPanelsFor(q, q.items[index], refs).find((l) => l.name === name)
    const two = [item(), { ...item(), cabinet_id: 'c2' }]
    const project = quote(two, 'p1', { back_mount: 'inset' })
    expect(panelOf(project, 0, 'Wieniec dolny')).toMatchObject({ a: 564, b: 492 })
    expect(panelOf(project, 1, 'Wieniec dolny')).toMatchObject({ a: 564, b: 302 })
    expect(panelOf(project, 0, 'Plecy')).toMatchObject({ a: 720, b: 564, thickness: 18 })

    const grouped = quote(two, 'p1', { back_mount: 'inset', group_materials: { upper: { back_mount: 'overlay' } } })
    expect(panelOf(grouped, 0, 'Wieniec dolny')).toMatchObject({ a: 564, b: 492 })
    expect(panelOf(grouped, 1, 'Wieniec dolny')).toMatchObject({ a: 564, b: 305 })

    const own = quote([item({ back_mount: 'overlay' }), { ...item({ back_mount: 'inset' }), cabinet_id: 'c2' }], 'p1', { group_materials: { lower: { back_mount: 'inset' } } })
    expect(panelOf(own, 0, 'Wieniec dolny')).toMatchObject({ a: 564, b: 510 })
    expect(panelOf(own, 1, 'Wieniec dolny')).toMatchObject({ a: 564, b: 302 })

    const groupBoard = quote(two, 'h1', { group_materials: { upper: { back: 'p1', back_mount: 'inset' } } })
    expect(panelOf(groupBoard, 0, 'Plecy')).toMatchObject({ a: 715, b: 595, thickness: 3 })
    expect(panelOf(groupBoard, 1, 'Wieniec dolny')).toMatchObject({ a: 564, b: 302 })
    expect(itemCabinet(project, project.items[0], refs)).toMatchObject({ back: 'inset' })
    expect(itemCabinet(quote(two, 'h1', { back_mount: 'inset' }), two[0], refs)).toMatchObject({ back: 'hdf' })
  })

  test('a front plate makes a board back too', () => {
    expect(panel(quote([item({ back_mount: 'inset' })], 'f1'), 'Plecy')).toMatchObject({ a: 720, b: 564, thickness: 18, plate_id: 'f1' })
  })

  test('a frozen cabinet keeps its pinned back and mounting whatever the project or group say', () => {
    const frozen = item({ parts: { 'Plecy#1': 'p1' }, back_mount: 'overlay', panels_frozen: true, panels: {} })
    const base = panelsFor(quote([frozen], 'p1'), [frozen], refsWith(lower))
    for (const extra of [{ back_mount: 'inset' as const }, { group_materials: { lower: { back: 'h1', back_mount: 'inset' as const } } }]) {
      const q = quote([frozen], 'h1', extra)
      expect(panelsFor(q, q.items, refsWith(lower))).toEqual(base)
    }
  })

  test('totals, panels, front offer and stage totals follow the mounting like a cabinet built with that back', () => {
    const inset = quote([item({ back_mount: 'inset' })])
    const built = { ...lower, back: 'inset' as const }
    const noBack = quote([item()], null)
    const overlay = quote([item()])
    expect(totalsFor(inset, inset.items, refsWith(lower)).plate_m2).toBeLessThan(totalsFor(overlay, overlay.items, refsWith(lower)).plate_m2)
    expect(totalsFor(inset, inset.items, refsWith(lower))).toEqual(totalsFor(inset, inset.items, refsWith(built)))
    expect(cabinetPanelsFor(inset, inset.items[0], refsWith(lower))).toEqual(cabinetPanelsFor(inset, inset.items[0], refsWith(built)))
    expect(frontOfferFor(inset, inset.items, refsWith(lower))).toEqual(frontOfferFor(inset, inset.items, refsWith(built)))
    expect(stageTotals(inset, refsWith(lower), 15)).toEqual(stageTotals(inset, refsWith(built), 15))
    expect(panel(noBack, 'Plecy')).toMatchObject({ a: 715, b: 595, thickness: 3, plate: false })
  })
})
