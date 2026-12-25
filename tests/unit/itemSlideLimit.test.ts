import { describe, expect, test } from 'vitest'
import type { Cabinet, CabinetSection } from '../../src/admin/cabinets/cabinetLib'
import type { Quote, QuoteItem } from '../../src/admin/quotes/api'
import { cabinetPanelsFor, itemCabinet, panelsFor, totalsFor, type QuoteRefs } from '../../src/admin/quotes/quoteRefs'
import { cabinetModelFor } from '../../src/admin/quotes/model/panelOverrides'
import { quoteSceneItems } from '../../src/admin/quotes/room/sceneItems'

const box = { kind: 'drawer', drawer_id: 'd1', drawer_name: 'Wysoka', back_height_mm: 199, accessories: [] } satisfies CabinetSection
const door = { kind: 'door', leaf_count: 1, items: [] } satisfies CabinetSection
const withDrawer: Cabinet = { id: 'c1', name: 'S60', cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sink: false, is_active: true, listed: true, sections: [box, door], accessories: [] }
const wooden: Cabinet = { ...withDrawer, sections: [{ ...box, wooden: 'tandem' }, door] }
const plate = { id: 'p1', name: 'Płyta', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'board' as const }
const refsWith = (cabinet: Cabinet): QuoteRefs => ({ cabinets: [cabinet], drawers: [], accessories: [], plates: [plate], worktops: [], prices: { accessories: [], plates: [], worktops: [] } })
const refs = refsWith(withDrawer)
const item = (extra: Partial<QuoteItem> = {}): QuoteItem => ({ cabinet_id: 'c1', wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null, ...extra })
const quote = (items: QuoteItem[], extra: Partial<Quote> = {}) =>
  ({
    id: 'q1',
    plate_category_id: 'p1',
    back_plate_id: null,
    front_plate_id: null,
    worktop_category_id: null,
    worktop_m: 0,
    coefficient: 2,
    lower_height_mm: 720,
    upper_height_mm: 720,
    edge_banding_price: 3,
    pvc_edge_price: 0,
    panel_cutting_price: 5,
    price_date: '2026-10-01',
    room_width_mm: 3000,
    room_length_mm: 3000,
    island_x_mm: null,
    island_y_mm: null,
    island_rotation: 0,
    frozen_prices: null,
    items,
    custom_cabinets: [],
    ...extra,
  }) as unknown as Quote

describe('per-item slide limit in the project numbers', () => {
  const auto = quote([item()])
  const limited = quote([item({ slide_mm: 400 })])
  const totals = (q: Quote, r = refs) => totalsFor(q, q.items, r, null)
  const bottoms = (q: Quote, r = refs) => panelsFor(q, q.items, r).filter((l) => l.name === 'Dno szuflady').map((l) => [l.a, l.b, l.thickness, l.quantity, l.net])

  test('the limit shortens the drawer bottom in the cut list and lowers the plate area and price', () => {
    expect(bottoms(auto)).toEqual([[489, 476, 16, 1, 18.62]])
    expect(bottoms(limited)).toEqual([[489, 376, 16, 1, 14.71]])
    expect(totals(auto)).toMatchObject({ plate_m2: 1.46, plate_net: 116.8, cut_count: 8 })
    expect(totals(limited)).toMatchObject({ plate_m2: 1.41, plate_net: 112.8, cut_count: 8 })
    expect(totals(auto).net - totals(limited).net).toBeCloseTo(8, 6)
    expect(cabinetPanelsFor(limited, limited.items[0], refs).filter((p) => p.name === 'Dno szuflady').map((p) => [p.a, p.b, p.net])).toEqual([[489, 376, 14.71]])
  })

  test('a limit no shorter than the longest slide that fits changes nothing', () => {
    expect(totals(quote([item({ slide_mm: 500 })]))).toEqual(totals(auto))
    expect(bottoms(quote([item({ slide_mm: 600 })]))).toEqual(bottoms(auto))
    expect(bottoms(quote([item({ depth_mm: 400, slide_mm: 450 })]))).toEqual([[489, 326, 16, 1, 12.75]])
    expect(totals(quote([{ ...item({ slide_mm: 400 }), cabinet_id: 'c1' }]), refsWith({ ...withDrawer, sections: [door] }))).toEqual(totals(auto, refsWith({ ...withDrawer, sections: [door] })))
  })

  test('the limit applies below an inset back and to the item depth', () => {
    const inset = (slide_mm?: number) => quote([item({ slide_mm, materials: { back: 'p1', back_mount: 'inset' } })])
    expect(bottoms(inset()).map((l) => l[1])).toEqual([426])
    expect(bottoms(inset(400)).map((l) => l[1])).toEqual([376])
    expect(bottoms(inset(500)).map((l) => l[1])).toEqual([426])
    expect(bottoms(quote([item({ depth_mm: 610, slide_mm: 550 })]))).toEqual([[526, 489, 16, 1, 20.58]])
  })

  test('the banding of a wooden box follows the limited side length', () => {
    const r = refsWith(wooden)
    const sides = (q: Quote) => panelsFor(q, q.items, r).filter((l) => l.name === 'Bok skrzynki').map((l) => [l.a, l.b, l.quantity])
    expect(sides(auto)).toEqual([[490, 196, 2]])
    expect(sides(limited)).toEqual([[390, 196, 2]])
    expect(totals(auto, r).banding_m - totals(limited, r).banding_m).toBeCloseTo(0.4, 6)
    expect(totals(auto, r).banding_net - totals(limited, r).banding_net).toBeCloseTo(1.2, 6)
  })

  test('the preview model and the room scene are built with the limit', () => {
    const cabinet = itemCabinet(limited, limited.items[0], refs)!
    expect(cabinetModelFor(cabinet, 720).slide_mm).toBe(400)
    expect(cabinetModelFor(itemCabinet(auto, auto.items[0], refs)!, 720).slide_mm).toBe(500)
    const [scene] = quoteSceneItems(limited, new Map([['c1', withDrawer]]))
    expect(scene.model.slide_mm).toBe(400)
    expect(scene.model.parts.find((p) => p.name === 'Bok szuflady')!.size[2]).toBe(376)
  })
})
