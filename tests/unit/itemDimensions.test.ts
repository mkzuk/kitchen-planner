import { describe, expect, test } from 'vitest'
import { effectiveCabinet, type Cabinet } from '../../src/admin/cabinets/cabinetLib'
import type { Quote, QuoteItem } from '../../src/admin/quotes/api'
import { cabinetPanelsFor, frontOfferFor, panelsFor, totalsFor, type QuoteRefs } from '../../src/admin/quotes/quoteRefs'
import { clampToRoom } from '../../src/admin/quotes/model/room'
import { quoteSceneItems } from '../../src/admin/quotes/room/sceneItems'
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
const narrow: Cabinet = { ...lower, width_mm: 450, depth_mm: 330 }
const plate = { id: 'p1', name: 'Płyta', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'board' as const }
const front = { ...plate, id: 'f1', name: 'Front', kind: 'front' as const }
const refsWith = (cabinet: Cabinet): QuoteRefs => ({
  cabinets: [cabinet],
  drawers: [],
  accessories: [],
  plates: [plate, front],
  worktops: [],
  offerFronts: [{ id: 'o1', name: 'Akryl', price: 2400, vat_rate: 23, is_active: true }],
  prices: { accessories: [], plates: [], worktops: [], offer_fronts: [] },
})
const item = (size: Partial<Pick<QuoteItem, 'width_mm' | 'depth_mm'>> = {}): QuoteItem => ({ cabinet_id: 'c1', wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null, ...size })
const quote = (items: QuoteItem[]) =>
  ({
    id: 'q1',
    plate_category_id: 'p1',
    front_plate_id: 'f1',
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

describe('effectiveCabinet', () => {
  test('an item override replaces the dictionary width and depth; empty ones keep it', () => {
    expect(effectiveCabinet(lower, { width_mm: 450, depth_mm: 330 })).toMatchObject({ width_mm: 450, depth_mm: 330, name: 'D60' })
    expect(effectiveCabinet(lower, { width_mm: 450 })).toMatchObject({ width_mm: 450, depth_mm: 510 })
    expect(effectiveCabinet(lower, { width_mm: null, depth_mm: null })).toMatchObject({ width_mm: 600, depth_mm: 510 })
  })
})

describe('per-item width and depth in the project numbers', () => {
  const own = quote([item({ width_mm: 450, depth_mm: 330 })])
  const dictionary = quote([item()])

  test('totals, plinth, panels, front offer and stage totals follow the override exactly like a dictionary cabinet of that size', () => {
    const overridden = totalsFor(own, own.items, refsWith(lower), null, [])
    expect(overridden).toEqual(totalsFor(dictionary, dictionary.items, refsWith(narrow), null, []))
    expect(overridden.plate_m2).toBeLessThan(totalsFor(dictionary, dictionary.items, refsWith(lower), null, []).plate_m2)
    expect(overridden.plinth_m2).toBe(0.05)
    expect(panelsFor(own, own.items, refsWith(lower))).toEqual(panelsFor(dictionary, dictionary.items, refsWith(narrow)))
    expect(cabinetPanelsFor(own, own.items[0], refsWith(lower))).toEqual(cabinetPanelsFor(dictionary, dictionary.items[0], refsWith(narrow)))
    expect(frontOfferFor(own, own.items, refsWith(lower))).toEqual(frontOfferFor(dictionary, dictionary.items, refsWith(narrow)))
    expect(stageTotals(own, refsWith(lower), 15)).toEqual(stageTotals(dictionary, refsWith(narrow), 15))
  })
})

describe('per-item width in the room', () => {
  test('clampToRoom keeps a widened cabinet inside the wall', () => {
    const boxes = new Map([['c1', lower]])
    const room = { width_mm: 1000, length_mm: 3000 }
    expect(clampToRoom([item({ width_mm: 900 })].map((i) => ({ ...i, offset_mm: 400 })), room, boxes)[0].offset_mm).toBe(100)
    expect(clampToRoom([item()].map((i) => ({ ...i, offset_mm: 400 })), room, boxes)[0].offset_mm).toBe(400)
  })

  test('the scene footprint uses the item width and depth', () => {
    const [scene] = quoteSceneItems(quote([item({ width_mm: 450, depth_mm: 330 })]), new Map([['c1', lower]]))
    expect(scene.at).toMatchObject({ w: 450, h: 330 })
  })
})
