import { describe, expect, test } from 'vitest'
import type { Cabinet } from '../../src/admin/cabinets/cabinetLib'
import { buildCabinetModel, cutList, type CabinetSpec, type DrawerSlide, type Part } from '../../src/admin/cabinets/model/cabinetModel'
import { bandingMetres, bandingRows, defaultEdges, EDGE_ELEMENTS } from '../../src/admin/cabinets/model/edgeBanding'
import type { Quote, QuoteItem } from '../../src/admin/quotes/api'
import { panelsFor, totalsFor, type QuoteRefs } from '../../src/admin/quotes/quoteRefs'

const BOX = ['Bok skrzynki', 'Przód skrzynki', 'Tył skrzynki', 'Dno skrzynki']
const low = (wooden: DrawerSlide) => ({ kind: 'drawer', back_height_mm: 84, wooden }) as const
const high = (wooden: DrawerSlide) => ({ kind: 'drawer', back_height_mm: 199, wooden }) as const
const emptyDoor = { kind: 'door', leaf_count: 1, items: [] } as const
const cabinet = (slide: DrawerSlide, extra: Partial<CabinetSpec> = {}): CabinetSpec => ({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [low(slide), high(slide), high(slide)], ...extra })
const named = (parts: Part[], name: string) => parts.filter((p) => p.name === name)
const lowest = (parts: Part[]) => Object.fromEntries(BOX.map((name) => [name, named(parts, name).slice(name === 'Bok skrzynki' ? -2 : -1).map((p) => [p.size, p.origin])]))
const box = (slide: DrawerSlide, extra: Partial<CabinetSpec> = {}) => lowest(buildCabinetModel(cabinet(slide, extra), 720).parts)

describe('wooden box drawer', () => {
  test('on a Tandem slide the sides run past a bottom that carries the front and back panels', () => {
    const { parts, warnings, slide_mm } = buildCabinetModel(cabinet('tandem'), 720)
    expect(warnings).toEqual([])
    expect(slide_mm).toBe(500)
    expect(named(parts, 'Front szuflady').map((p) => p.size)).toEqual([[596, 140, 18], [596, 284, 18], [596, 284, 18]])
    expect(lowest(parts)).toEqual({
      'Bok skrzynki': [[[18, 204, 490], [24.5, 42, 20]], [[18, 204, 490], [557.5, 42, 20]]],
      'Przód skrzynki': [[[515, 174, 18], [42.5, 72, 492]]],
      'Tył skrzynki': [[[515, 174, 18], [42.5, 72, 20]]],
      'Dno skrzynki': [[[515, 18, 490], [42.5, 54, 20]]],
    })
    expect(named(parts, 'Bok skrzynki').map((p) => p.size[1])).toEqual([60, 60, 204, 204, 204, 204])
    for (const name of ['Bok szuflady', 'Dno szuflady', 'Plecy szuflady']) expect(named(parts, name)).toEqual([])
    expect(parts.filter((p) => BOX.includes(p.name)).every((p) => p.role === 'drawer' && p.cut)).toBe(true)
    expect(cutList(parts).filter((r) => BOX.includes(r.name) && r.b > 100).map((r) => [r.name, r.a, r.b, r.thickness, r.quantity])).toEqual([
      ['Dno skrzynki', 515, 490, 18, 3],
      ['Bok skrzynki', 490, 204, 18, 4],
      ['Przód skrzynki', 515, 174, 18, 2],
      ['Tył skrzynki', 515, 174, 18, 2],
    ])
  })

  test('the sides follow a front height set on the cabinet section, 80 mm lower than the front', () => {
    const sideHeights = (sections: CabinetSpec['sections'], height = 720) => named(buildCabinetModel(cabinet('tandem', { sections }), height).parts, 'Bok skrzynki').map((p) => p.size[1])
    expect(sideHeights([{ ...high('tandem'), front_height_mm: 300 }, emptyDoor])).toEqual([220, 220])
    expect(sideHeights([{ ...low('tandem'), front_height_mm: 284 }, { ...low('tandem'), front_height_mm: 284 }, { ...low('tandem'), front_height_mm: 140 }])).toEqual([204, 204, 204, 204, 60, 60])
    expect(sideHeights([{ ...high('tandem'), front_height_mm: 140 }, { ...high('tandem'), front_height_mm: 284 }, { ...high('tandem'), front_height_mm: 284 }], 760)).toEqual([68, 68, 220, 220, 220, 220])
  })

  test('on a ball-bearing slide the bottom sits inside four full-height walls; a roller slide is built the same', () => {
    expect(box('ball')).toEqual({
      'Bok skrzynki': [[[18, 204, 500], [31, 42, 10]], [[18, 204, 500], [551, 42, 10]]],
      'Przód skrzynki': [[[502, 204, 18], [49, 42, 492]]],
      'Tył skrzynki': [[[502, 204, 18], [49, 42, 10]]],
      'Dno skrzynki': [[[502, 18, 464], [49, 42, 28]]],
    })
    expect(named(buildCabinetModel(cabinet('ball'), 720).parts, 'Bok szuflady')).toEqual([])
    expect(buildCabinetModel(cabinet('roller'), 720)).toEqual(buildCabinetModel(cabinet('ball'), 720))
  })

  test('a Movento slide needs 10 mm of side clearance instead of 13', () => {
    expect(box('movento')).toEqual({
      'Bok skrzynki': [[[18, 204, 490], [23, 42, 20]], [[18, 204, 490], [559, 42, 20]]],
      'Przód skrzynki': [[[518, 174, 18], [41, 72, 492]]],
      'Tył skrzynki': [[[518, 174, 18], [41, 72, 20]]],
      'Dno skrzynki': [[[518, 18, 490], [41, 54, 20]]],
    })
  })

  test('the side starts 40 mm above the bottom of its front and ends 40 mm below its top', () => {
    const { parts } = buildCabinetModel(cabinet('ball'), 720)
    const fronts = named(parts, 'Front szuflady')
    const sides = named(parts, 'Bok skrzynki').filter((_, i) => i % 2 === 0)
    expect(sides).toHaveLength(3)
    fronts.forEach((front, i) => {
      expect(sides[i].origin[1] - front.origin[1]).toBe(40)
      expect(front.origin[1] + front.size[1] - (sides[i].origin[1] + sides[i].size[1])).toBe(40)
    })
  })

  test('the box follows the slide chosen as for BOX drawers', () => {
    const lengths = (slide: DrawerSlide, extra: Partial<CabinetSpec>) => {
      const model = buildCabinetModel(cabinet(slide, extra), 720)
      const side = named(model.parts, 'Bok skrzynki')[0]
      return [model.slide_mm, side.size[2], named(model.parts, 'Dno skrzynki')[0].size[2], side.origin[2]]
    }
    expect(lengths('tandem', { back: 'inset' })).toEqual([450, 440, 440, 70])
    expect(lengths('tandem', { depth_mm: 459 })).toEqual([400, 390, 390, 69])
    expect(lengths('ball', { depth_mm: 350 })).toEqual([300, 300, 264, 50])
    expect(lengths('tandem', { depth_mm: 560 })).toEqual([550, 540, 540, 20])
    expect(lengths('ball', { depth_mm: 610 })).toEqual([600, 600, 564, 10])
    expect(lengths('tandem', { max_slide_mm: 400 })).toEqual([400, 390, 390, 120])
    expect(lengths('ball', { max_slide_mm: 400 })).toEqual([400, 400, 364, 110])
    expect(lengths('tandem', { max_slide_mm: 600 })).toEqual([500, 490, 490, 20])
    const shallow = buildCabinetModel(cabinet('ball', { depth_mm: 309 }), 720)
    expect(shallow.warnings).toEqual(['too_shallow_for_drawers'])
    expect(named(shallow.parts, 'Bok skrzynki')[0].size[2]).toBe(300)
  })

  test('behind a door the box takes the height kept for the drawer as its front height', () => {
    const spec: CabinetSpec = { cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', back_height_mm: 199, wooden: 'tandem' }] }] }
    const { parts, warnings } = buildCabinetModel(spec, 720)
    expect(warnings).toEqual([])
    expect(named(parts, 'Bok skrzynki').map((p) => [p.size, p.origin[1]])).toEqual([[[18, 159, 490], 280.5], [[18, 159, 490], 280.5]])
    expect(named(parts, 'Przód skrzynki').map((p) => p.size)).toEqual([[515, 129, 18]])
    expect(named(parts, 'Front szuflady')).toEqual([])
    expect(named(parts, 'Bok szuflady')).toEqual([])
  })

  test('a wooden drawer only needs room for its box, whatever its front class', () => {
    const model = (front_height_mm: number) => buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [{ ...high('tandem'), front_height_mm }, emptyDoor] }, 720)
    expect(model(200).warnings).toEqual([])
    expect(model(116).warnings).toEqual([])
    expect(model(100).warnings).toEqual(['drawers_too_small'])
  })

  test('too little room never gives negative sizes', () => {
    const spec: CabinetSpec = { cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: Array.from({ length: 12 }, () => high('tandem')) }
    const { parts, warnings } = buildCabinetModel(spec, 720)
    expect(warnings).toEqual(['drawers_too_small'])
    expect(parts.every((p) => p.size.every((v) => v >= 0))).toBe(true)
  })
})

describe('edge banding of drawers', () => {
  test('wooden box sides are banded top and bottom, the front and back panels on top, the bottom not at all', () => {
    expect(defaultEdges('lower', 'bok_skrzynki')).toEqual([0, 2])
    expect(defaultEdges('lower', 'przod_skrzynki')).toEqual([1, 0])
    expect(defaultEdges('lower', 'tyl_skrzynki')).toEqual([1, 0])
    expect(defaultEdges('lower', 'dno_skrzynki')).toEqual([0, 0])
    expect(EDGE_ELEMENTS.bok_skrzynki).toEqual({ name: 'Bok skrzynki', dims: ['przód / tył (wysokość)', 'góra / dół (długość)'] })
    expect(EDGE_ELEMENTS.przod_skrzynki).toEqual({ name: 'Przód skrzynki', dims: ['góra / dół (szerokość)', 'boki (wysokość)'] })
    expect(EDGE_ELEMENTS.tyl_skrzynki).toEqual({ name: 'Tył skrzynki', dims: ['góra / dół (szerokość)', 'boki (wysokość)'] })
    expect(EDGE_ELEMENTS.dno_skrzynki).toEqual({ name: 'Dno skrzynki', dims: ['przód / tył (szerokość)', 'boki (długość)'] })
    const one = (slide: DrawerSlide) => buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [high(slide), emptyDoor] }, 720)
    const rows = (slide: DrawerSlide) => bandingRows(one(slide)).filter((r) => r.key.endsWith('_skrzynki')).map((r) => [r.key, r.dims, r.edges, r.quantity, Math.round(r.metres * 1000)])
    expect(rows('tandem')).toEqual([
      ['bok_skrzynki', [196, 490], [0, 2], 2, 1960],
      ['przod_skrzynki', [515, 166], [1, 0], 1, 515],
      ['tyl_skrzynki', [515, 166], [1, 0], 1, 515],
      ['dno_skrzynki', [515, 490], [0, 0], 1, 0],
    ])
    expect(rows('ball')).toEqual([
      ['bok_skrzynki', [196, 500], [0, 2], 2, 2000],
      ['przod_skrzynki', [502, 196], [1, 0], 1, 502],
      ['tyl_skrzynki', [502, 196], [1, 0], 1, 502],
      ['dno_skrzynki', [502, 464], [0, 0], 1, 0],
    ])
    const carcass = bandingMetres(buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [emptyDoor] }, 720))
    expect(bandingMetres(one('tandem'))).toBeCloseTo(carcass + 2.99, 6)
    expect(bandingMetres(one('tandem'), { bok_skrzynki: [0, 0] })).toBeCloseTo(carcass + 1.03, 6)
  })

  test('a BOX drawer is banded on the front edge of its bottom and the top edge of its back', () => {
    const model = buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [{ kind: 'drawer', back_height_mm: 199 }, emptyDoor] }, 720)
    expect(bandingRows(model).filter((r) => r.key.endsWith('_szuflady')).map((r) => [r.key, r.dims, r.edges, r.metres])).toEqual([
      ['dno_szuflady', [489, 476], [1, 0], 0.489],
      ['plecy_szuflady', [477, 199], [1, 0], 0.477],
    ])
  })
})

describe('wooden drawer material', () => {
  const wooden: Cabinet = {
    id: 'c1',
    name: 'D60 skrzynkowa',
    cabinet_type: 'lower',
    width_mm: 600,
    depth_mm: 510,
    sink: false,
    is_active: true,
    listed: true,
    sections: [{ kind: 'drawer', drawer_id: 'd', drawer_name: 'Skrzynkowa', back_height_mm: 199, wooden: 'tandem', accessories: [] }, { kind: 'door', leaf_count: 1, items: [] }],
    accessories: [],
  }
  const plate = { id: 'p1', name: 'Dąb', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'board' as const }
  const white = { ...plate, id: 'w1', name: 'Biała 18', price: 40 }
  const hdf = { ...plate, id: 'h1', name: 'HDF', price: 12, kind: 'hdf' as const }
  const refs: QuoteRefs = { cabinets: [wooden], drawers: [], accessories: [], plates: [plate, white, hdf], worktops: [], prices: { accessories: [], plates: [], worktops: [] } }
  const item: QuoteItem = { cabinet_id: 'c1', wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null, materials: {} }
  const quote = (extra: Partial<Quote> = {}) =>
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
      items: [item],
      custom_cabinets: [],
      ...extra,
    }) as unknown as Quote
  const totals = (q: Quote) => totalsFor(q, q.items, refs, q.frozen_prices)
  const boxPanels = (q: Quote) => panelsFor(q, q.items, refs, q.frozen_prices).filter((l) => BOX.includes(l.name)).map((l) => [l.name, l.a, l.b, l.thickness, l.quantity, l.plate_id, l.net])
  const line = (q: Quote, role: string) => totals(q).materials.filter((l) => l.role === role)

  test('the five panels are cut from the drawer plate of the project and priced', () => {
    const q = quote({ drawer_plate_id: 'w1' })
    expect(boxPanels(q)).toEqual([
      ['Bok skrzynki', 490, 196, 18, 2, 'w1', 7.68],
      ['Dno skrzynki', 515, 490, 18, 1, 'w1', 10.09],
      ['Przód skrzynki', 515, 166, 18, 1, 'w1', 3.42],
      ['Tył skrzynki', 515, 166, 18, 1, 'w1', 3.42],
    ])
    expect(line(q, 'drawer')).toEqual([{ role: 'drawer', plate_id: 'w1', cut_count: 5, m2: 0.62, net: 24.8, gross: 30.5 }])
    expect(line(q, 'carcass')).toMatchObject([{ plate_id: 'p1', cut_count: 5 }])
  })

  test('in a project the panels follow a front height set on the cabinet section', () => {
    const [drawer, door] = wooden.sections
    const set: QuoteRefs = { ...refs, cabinets: [{ ...wooden, sections: [{ ...drawer, front_height_mm: 300 } as typeof drawer, door] }] }
    const q = quote()
    expect(panelsFor(q, q.items, set, null).filter((l) => l.name === 'Bok skrzynki').map((l) => [l.a, l.b, l.quantity])).toEqual([[490, 220, 2]])
  })

  test('without a drawer plate they are cut from the carcass plate', () => {
    const q = quote()
    expect(boxPanels(q).map((l) => [l[0], l[4], l[5]])).toEqual([['Bok skrzynki', 2, 'p1'], ['Dno skrzynki', 1, 'p1'], ['Przód skrzynki', 1, 'p1'], ['Tył skrzynki', 1, 'p1']])
    expect(line(q, 'drawer')).toEqual([])
    expect(line(q, 'carcass')).toMatchObject([{ plate_id: 'p1', cut_count: 10 }])
    expect(totals(q).cut_count).toBe(totals(quote({ drawer_plate_id: 'w1' })).cut_count)
  })
})
