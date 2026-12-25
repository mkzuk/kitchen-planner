import { describe, expect, test } from 'vitest'
import { cabinetSpec, type Cabinet } from '../../src/admin/cabinets/cabinetLib'
import { buildCabinetModel, type Part } from '../../src/admin/cabinets/model/cabinetModel'
import { edgeDims } from '../../src/admin/cabinets/model/edgeBanding'
import type { Quote, QuoteItem } from '../../src/admin/quotes/api'
import { partKeys, type ItemMaterials } from '../../src/admin/quotes/model/materials'
import { applyPanelOverrides, cabinetModelFor, editablePanels, oversizePanels } from '../../src/admin/quotes/model/panelOverrides'
import { cabinetPanelsFor, frontOfferFor, panelsFor, totalsFor, type QuoteRefs } from '../../src/admin/quotes/quoteRefs'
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
const model = buildCabinetModel(cabinetSpec(lower), 720)
const byName = (parts: Part[], name: string) => parts.filter((p) => p.name === name)

describe('applyPanelOverrides', () => {
  test('without panel sizes the model is the computed one', () => {
    expect(applyPanelOverrides(model, {})).toBe(model)
    expect(cabinetModelFor(lower, 720)).toEqual(model)
  })

  test('the two sizes go to the part axes in edge order, per orientation; origins stay', () => {
    const panels: ItemMaterials['panels'] = {
      'Bok#2': { dims: [700, 500] },
      'Wieniec dolny#1': { dims: [560, 490] },
      'Półka#1': { dims: [550, 450] },
      'Plecy#1': { dims: [590, 710] },
    }
    const parts = applyPanelOverrides(model, { panels }).parts
    const [left, right] = byName(parts, 'Bok')
    expect(left.size).toEqual([18, 720, 510])
    expect(right.size).toEqual([18, 700, 500])
    expect(right.origin).toEqual(byName(model.parts, 'Bok')[1].origin)
    expect(byName(parts, 'Wieniec dolny')[0].size).toEqual([560, 18, 490])
    expect(byName(parts, 'Półka')[0].size).toEqual([550, 18, 450])
    expect(byName(parts, 'Plecy')[0].size).toEqual([590, 710, 3])
    for (const [key, { dims }] of Object.entries(panels)) expect(edgeDims(parts.find((p) => p.key === key)!)).toEqual(dims)
  })

  test('a computed cut size is replaced by the edited one', () => {
    const drawer: Cabinet = { ...lower, sections: [{ kind: 'drawer', drawer_id: 'd', drawer_name: 'Szuflada', back_height_mm: 199, accessories: [] }, { kind: 'drawer', drawer_id: 'd', drawer_name: 'Szuflada', back_height_mm: 199, accessories: [] }, { kind: 'drawer', drawer_id: 'd', drawer_name: 'Szuflada', back_height_mm: 199, accessories: [] }] }
    const base = buildCabinetModel(cabinetSpec(drawer), 720)
    const cut = base.parts.find((p) => p.cutSize)!
    expect(cut.name).toBe('Plecy szuflady')
    const key = partKeys(base.parts)[base.parts.indexOf(cut)]
    const edited = applyPanelOverrides(base, { panels: { [key]: { dims: [400, 150] } } }).parts.find((p) => p.key === key)!
    expect(edited.cutSize).toBeUndefined()
    expect(edited.size).toEqual([400, 150, 16])
    expect(edgeDims(edited)).toEqual([400, 150])
  })

  test('fronts and metal drawer sides are never resized', () => {
    const parts = applyPanelOverrides(model, { panels: { 'Drzwi#1': { dims: [100, 100] } } }).parts
    expect(byName(parts, 'Drzwi')[0].size).toEqual(byName(model.parts, 'Drzwi')[0].size)
  })
})

describe('editablePanels', () => {
  test('every cut part except fronts, numbered within its name', () => {
    expect(editablePanels(model).map((p) => [p.key, p.label, p.dims])).toEqual([
      ['Bok#1', 'Bok 1', [720, 510]],
      ['Bok#2', 'Bok 2', [720, 510]],
      ['Wieniec dolny#1', 'Wieniec dolny 1', [564, 510]],
      ['Szpros#1', 'Szpros 1', [564, 100]],
      ['Szpros#2', 'Szpros 2', [564, 100]],
      ['Plecy#1', 'Plecy 1', [595, 715]],
      ['Półka#1', 'Półka 1', [564, 500]],
    ])
  })
})

describe('oversizePanels', () => {
  const box = { width_mm: 600, depth_mm: 510 }
  test('a size larger than the cabinet along the same axis is listed with that dimension', () => {
    const edited = applyPanelOverrides(model, { panels: { 'Półka#1': { dims: [780, 500] }, 'Bok#1': { dims: [730, 520] }, 'Plecy#1': { dims: [600, 715] } } })
    expect(oversizePanels(edited, box)).toEqual([
      { key: 'Bok#1', label: 'Bok 1', value: 730, dimension: 'wysokość', limit: 720 },
      { key: 'Bok#1', label: 'Bok 1', value: 520, dimension: 'głębokość', limit: 510 },
      { key: 'Półka#1', label: 'Półka 1', value: 780, dimension: 'szerokość', limit: 600 },
    ])
  })
  test('the computed model and sizes equal to the cabinet are fine', () => {
    expect(oversizePanels(model, box)).toEqual([])
    expect(oversizePanels(buildCabinetModel({ ...cabinetSpec(lower), back: 'overlay' }, 720), box)).toEqual([])
  })
})

describe('panel sizes in the project numbers', () => {
  const plate = { id: 'p1', name: 'Płyta', price: 80, vat_rate: 23, is_active: true, sheet_length_mm: 2800, sheet_width_mm: 2070, kind: 'board' as const }
  const refs: QuoteRefs = {
    cabinets: [lower],
    drawers: [],
    accessories: [],
    plates: [plate, { ...plate, id: 'f1', name: 'Front', kind: 'front' as const }],
    worktops: [],
    offerFronts: [{ id: 'o1', name: 'Akryl', price: 2400, vat_rate: 23, is_active: true }],
    prices: { accessories: [], plates: [], worktops: [], offer_fronts: [] },
  }
  const item = (materials?: ItemMaterials): QuoteItem => ({ cabinet_id: 'c1', wall: 'north', offset_mm: 0, island_side: null, height_mm: null, host_position: null, ...(materials ? { materials } : {}) })
  const quote = (items: QuoteItem[]) =>
    ({
      id: 'q1', plate_category_id: 'p1', front_plate_id: 'f1', worktop_category_id: null, worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720,
      edge_banding_price: 3, panel_cutting_price: 5, price_date: '2026-10-01', offer_front_id: 'o1', room_width_mm: 3000, room_length_mm: 3000,
      island_x_mm: null, island_y_mm: null, island_rotation: 0, frozen_prices: null, items, custom_cabinets: [],
    }) as unknown as Quote
  const computed = quote([item()])
  const edited = quote([item({ panels: { 'Półka#1': { dims: [500, 400] } }, panels_frozen: true })])

  test('totals, panels, stage totals and the scene follow an edited panel; the front offer keeps the computed fronts', () => {
    const before = totalsFor(computed, computed.items, refs, null, [])
    const after = totalsFor(edited, edited.items, refs, null, [])
    expect(after.plate_m2).toBeCloseTo(before.plate_m2 - (564 * 500 - 500 * 400) / 1e6, 1)
    expect(after.banding_m).toBeCloseTo(before.banding_m - 0.064, 1)
    expect(after.cut_count).toBe(before.cut_count)
    expect(panelsFor(edited, edited.items, refs).find((l) => l.name === 'Półka')).toMatchObject({ a: 500, b: 400 })
    expect(cabinetPanelsFor(edited, edited.items[0], refs).find((l) => l.name === 'Półka')).toMatchObject({ a: 500, b: 400 })
    expect(stageTotals(edited, refs, 15).banding_m).toBe(Math.ceil(after.banding_m))
    expect(frontOfferFor(edited, edited.items, refs)).toEqual(frontOfferFor(computed, computed.items, refs))
    const [scene] = quoteSceneItems(edited, new Map([['c1', lower]]))
    expect(byName(scene.model.parts, 'Półka')[0].size).toEqual([500, 18, 400])
  })

  test('a frozen cabinet frozen without a back plate keeps an uncounted back when the project later picks one', () => {
    const board = { ...edited, back_plate_id: 'p1' } as unknown as Quote
    const unfrozen = { ...computed, back_plate_id: 'p1' } as unknown as Quote
    const back = (q: Quote) => totalsFor(q, q.items, refs, null, []).materials.find((l) => l.role === 'back')
    expect(back(unfrozen)).toMatchObject({ plate_id: 'p1' })
    expect(back(board)).toMatchObject({ plate_id: null, net: 0 })
    expect(cabinetPanelsFor(board, board.items[0], refs).find((l) => l.name === 'Plecy')).toMatchObject({ thickness: 3, plate_name: 'nie liczone' })
    const pinned = { ...board, items: [item({ panels: { 'Półka#1': { dims: [500, 400] } }, panels_frozen: true, parts: { 'Plecy#1': 'p1' }, back_mount: 'overlay' })] } as unknown as Quote
    expect(back(pinned)).toMatchObject({ plate_id: 'p1' })
  })
})
