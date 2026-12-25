import { describe, expect, test } from 'vitest'
import { cabinetSpec, type Cabinet } from '../../src/admin/cabinets/cabinetLib'
import { buildCabinetModel } from '../../src/admin/cabinets/model/cabinetModel'
import { cabinetHeight, clientPrice, extraPanelLines, type QuoteCabinet, partColors, pruneAccessoryPrices, quoteAccessories, quotePanels, quoteTotals, withWaste } from '../../src/admin/quotes/model/quoteTotals'

const hinge = { accessory_id: 'h', name: 'Zawias', price: 12, quantity: 2 }
const lower: Cabinet = {
  id: 'c1',
  name: 'D60',
  cabinet_type: 'lower',
  width_mm: 600,
  depth_mm: 510,
  height_mm: null,
  is_active: true,
  sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }] }],
  accessories: [hinge],
}
const dishwasher: Cabinet = { ...lower, id: 'z1', name: 'Zmywarka 60', cabinet_type: 'dishwasher', sections: [], accessories: [] }
const heights = { lower_height_mm: 720, upper_height_mm: 700 }
const money = (v: number) => Math.round(v * 100) / 100

describe('cabinetHeight', () => {
  test('lower and upper come from the quote settings, tall from its own quote item', () => {
    expect(cabinetHeight(lower, heights)).toBe(720)
    expect(cabinetHeight({ ...lower, cabinet_type: 'upper' }, heights)).toBe(700)
    expect(cabinetHeight({ ...lower, cabinet_type: 'tall', item_height_mm: 2250 }, heights)).toBe(2250)
    expect(cabinetHeight({ ...lower, cabinet_type: 'tall', item_height_mm: null }, heights)).toBe(2100)
    expect(cabinetHeight({ ...lower, cabinet_type: 'topper', item_height_mm: 420 }, heights)).toBe(420)
    expect(cabinetHeight({ ...lower, cabinet_type: 'topper', item_height_mm: null }, heights)).toBe(360)
    expect(cabinetHeight({ ...lower, item_height_mm: 760 }, heights)).toBe(760)
    expect(cabinetHeight({ ...lower, cabinet_type: 'upper', item_height_mm: 900 }, heights)).toBe(900)
    expect(cabinetHeight(dishwasher, heights)).toBe(720)
    expect(cabinetHeight({ ...dishwasher, item_height_mm: 820 }, heights)).toBe(820)
    expect(cabinetHeight(dishwasher, { ...heights, plinth_height_mm: 100 })).toBe(820)
    expect(cabinetHeight({ ...dishwasher, item_height_mm: 830 }, { ...heights, plinth_height_mm: 100 })).toBe(830)
    expect(cabinetHeight(lower, { ...heights, plinth_height_mm: 100 })).toBe(720)
  })
})

describe('quoteTotals', () => {
  test('counts cut parts, plate area without HDF, and prices the shown area with the coefficient and per-item VAT', () => {
    const totals = quoteTotals({
      cabinets: [lower],
      ...heights,
      coefficient: 2,
      plate: { price: 80, vat_rate: 23 },
      worktop: { price: 250, vat_rate: 8 },
      worktop_m: 2.5,
      accessoryVat: () => 23,
    })
    expect(totals).toMatchObject({
      cut_count: 7,
      plate_m2: 1.42,
      accessories_net: 24,
      drawer_accessories_net: 0,
      plate_net: 113.6,
      worktop_net: 625,
      base_net: 762.6,
      accessories_gross: 29.52,
      plate_gross: 139.73,
      worktop_gross: 675,
      base_gross: 844.25,
      net: 1525.2,
      gross: 1688.5,
    })
  })

  test('backs and fronts are priced by their own materials and a single part can take another one; fronts with a material are cut and banded around', () => {
    const plates = { k: { price: 80, vat_rate: 23 }, h: { price: 12, vat_rate: 23, kind: 'hdf' }, f: { price: 100, vat_rate: 23 } }
    const cabinet = { ...lower, materials: { carcass: 'k', back: 'h', front: 'f', parts: { 'Bok#2': 'f' } } }
    const totals = quoteTotals({ cabinets: [cabinet], ...heights, coefficient: 1, plate: null, plates, worktop: null, worktop_m: 0, accessoryVat: () => 23 })
    expect(totals.materials).toEqual([
      { role: 'carcass', plate_id: 'k', cut_count: 5, m2: 1.05, net: 84, gross: 103.32 },
      { role: 'carcass', plate_id: 'f', cut_count: 1, m2: 0.37, net: 37, gross: 45.51 },
      { role: 'back', plate_id: 'h', cut_count: 1, m2: 0.43, net: 5.16, gross: 6.35 },
      { role: 'front', plate_id: 'f', cut_count: 1, m2: 0.43, net: 43, gross: 52.89 },
    ])
    expect(totals).toMatchObject({ plate_net: 169.16, cut_count: 8, banding_m: 7.34 })
    expect(totals.groups.standard.plate_net).toBe(169.16)
  })

  test('without back and front materials backs are cut but not priced and fronts are neither cut nor priced', () => {
    const cabinet = { ...lower, materials: { carcass: 'k', back: null, front: null, parts: {} } }
    const totals = quoteTotals({ cabinets: [cabinet], ...heights, coefficient: 1, plate: null, plates: { k: { price: 80, vat_rate: 23 } }, worktop: null, worktop_m: 0, accessoryVat: () => 23 })
    expect(totals.materials).toEqual([
      { role: 'carcass', plate_id: 'k', cut_count: 6, m2: 1.42, net: 113.6, gross: 139.73 },
      { role: 'back', plate_id: null, cut_count: 1, m2: 0.43, net: 0, gross: 0 },
      { role: 'front', plate_id: null, cut_count: 1, m2: 0.43, net: 0, gross: 0 },
    ])
    expect(totals).toMatchObject({ plate_net: 113.6, plate_m2: 1.42, cut_count: 7, banding_m: 4.72 })
  })

  test('a glass or mirror front plate is ordered to size: no banding, cutting, cut list or waste, only its area × m² price', () => {
    const upper2 = { ...lower, id: 'u', cabinet_type: 'upper' as const, depth_mm: 350, sections: [{ kind: 'door' as const, leaf_count: 2 as const, items: [{ kind: 'shelf' as const, shelf_count: 1 }] }] }
    const plates = { board: { price: 100, vat_rate: 23 }, glass: { price: 200, vat_rate: 23, kind: 'front', no_banding: true } }
    const cabinet = (parts: Record<string, string>) => ({ ...upper2, materials: { carcass: 'board', back: null, front: 'board', parts } })
    const run = (parts: Record<string, string>, plate_waste_pct = 0) =>
      quoteTotals({
        cabinets: [cabinet(parts)],
        ...heights,
        coefficient: 1,
        plate: null,
        plates,
        worktop: null,
        worktop_m: 0,
        accessoryVat: () => 23,
        services: { banding_price: 1, pvc_price: 0, cutting_price: 1, vat_rate: 23 },
        plate_waste_pct,
      })
    const plain = run({})
    const glass = run({ 'Drzwi#2': 'glass' })
    expect(glass.materials.filter((l) => l.role === 'front')).toEqual([
      { role: 'front', plate_id: 'board', cut_count: 1, m2: 0.21, net: 21, gross: 25.83 },
      { role: 'front', plate_id: 'glass', cut_count: 1, m2: 0.21, net: 42, gross: 51.66 },
    ])
    const doors = (parts: Record<string, string>) => quotePanels([{ number: 1, cabinet: cabinet(parts) }], heights, null, plates).filter((l) => l.name === 'Drzwi')
    const [door] = doors({})
    expect(doors({ 'Drzwi#2': 'glass' })).toEqual([expect.objectContaining({ plate_id: 'board', quantity: 1 })])
    expect(plain.banding_m - glass.banding_m).toBeCloseTo((2 * (door.a + door.b)) / 1000, 2)
    expect(glass.cutting_count).toBe(plain.cutting_count - 1)
    expect(glass.cutting_net).toBe(money(plain.cutting_net - 1))
    expect(run({ 'Drzwi#2': 'glass' }, 20).materials.find((l) => l.plate_id === 'glass')).toMatchObject({ m2: 0.21, net: 42 })
  })

  test('a visible side is cut from the front plate instead of the carcass board', () => {
    const materials = { carcass: 'board', back: null, front: 'fp', parts: {} }
    const run = (visible_sides?: 'left' | 'right' | 'both') =>
      quoteTotals({
        cabinets: [{ ...lower, materials, visible_sides }],
        ...heights,
        coefficient: 1,
        plate: null,
        plates: { board: { price: 100, vat_rate: 23 }, fp: { price: 300, vat_rate: 23 } },
        worktop: null,
        worktop_m: 0,
        accessoryVat: () => 23,
      })
    const role = (t: ReturnType<typeof run>, r: string) => t.materials.find((l) => l.role === r)!
    const plain = run()
    const left = run('left')
    const both = run('both')
    expect(role(left, 'carcass').cut_count).toBe(role(plain, 'carcass').cut_count - 1)
    expect(role(left, 'front').cut_count).toBe(role(plain, 'front').cut_count + 1)
    expect(role(both, 'front').cut_count).toBe(role(plain, 'front').cut_count + 2)
    expect(role(left, 'front').m2).toBeCloseTo(0.596 * 0.716 + 0.72 * 0.51, 2)
    expect(left.cutting_count).toBe(plain.cutting_count)
  })

  test('the standard cabinets list each plate they use, and their plate area is the sum of the priced plates', () => {
    const totals = quoteTotals({
      cabinets: [{ ...lower, materials: { carcass: 'board', back: 'hdf', front: 'fp', parts: {} } }],
      ...heights,
      coefficient: 1,
      plate: null,
      plates: { board: { price: 100, vat_rate: 23 }, fp: { price: 300, vat_rate: 23 } },
      worktop: null,
      worktop_m: 0,
      accessoryVat: () => 23,
    })
    const plates = totals.groups.standard.plates
    expect(plates.map((p) => p.plate_id)).toEqual(['board', 'fp'])
    expect(totals.groups.standard.plate_m2).toBeCloseTo(plates.reduce((s, p) => s + p.m2, 0), 2)
    expect(totals.groups.standard.plate_net).toBeCloseTo(plates.reduce((s, p) => s + p.net, 0), 2)
  })

  test('a plinth runs along the lower and tall cabinets, not under dishwashers, at the project height, in the front plate', () => {
    const totals = quoteTotals({
      cabinets: [lower, { ...lower, cabinet_type: 'tall', item_height_mm: 2100 }, { ...lower, cabinet_type: 'upper' }, { ...dishwasher, width_mm: 450 }],
      ...heights,
      coefficient: 1,
      plate: null,
      worktop: null,
      worktop_m: 0,
      accessoryVat: () => 23,
      plinth: { height_mm: 100, plate: { price: 300, vat_rate: 23 } },
    })
    expect(totals).toMatchObject({ plinth_length_m: 1.2, plinth_m2: 0.12, plinth_net: 36, plinth_gross: 44.28 })
    const without = quoteTotals({ cabinets: [lower], ...heights, coefficient: 1, plate: null, worktop: null, worktop_m: 0, accessoryVat: () => 23 })
    expect(without).toMatchObject({ plinth_net: 0, plinth_m2: 0 })
    expect(totals.base_net).toBe(money(3 * 24 + 36))
    expect(totals.groups.standard.net).toBe(totals.base_net)
  })

  test('a dishwasher front is cut from the front material and banded around only when it has one, without carcass or back', () => {
    const plates = { k: { price: 80, vat_rate: 23 }, h: { price: 12, vat_rate: 23, kind: 'hdf' }, f: { price: 100, vat_rate: 23 } }
    const services = { banding_price: 3.5, pvc_price: 1.5, cutting_price: 4, vat_rate: 8 }
    const cabinet = { ...dishwasher, materials: { carcass: 'k', back: 'h', front: 'f', parts: {} } }
    const totals = quoteTotals({ cabinets: [cabinet], ...heights, coefficient: 1, plate: null, plates, worktop: null, worktop_m: 0, accessoryVat: () => 23, services })
    expect(totals.materials).toEqual([{ role: 'front', plate_id: 'f', cut_count: 1, m2: 0.43, net: 43, gross: 52.89 }])
    expect(totals).toMatchObject({ cut_count: 1, cutting_count: 1, banding_m: 2.62, banding_net: 13.12, plate_m2: 0, accessories_net: 0 })
    expect(totals.groups.standard.cabinets).toBe(1)
    const bareCabinet = { ...dishwasher, materials: { carcass: 'k', back: 'h', front: null, parts: {} } }
    const bare = quoteTotals({ cabinets: [bareCabinet], ...heights, coefficient: 1, plate: null, plates, worktop: null, worktop_m: 0, accessoryVat: () => 23 })
    expect(bare).toMatchObject({ cutting_count: 0, banding_m: 0, plate_m2: 0 })
    expect(quotePanels([{ number: 4, cabinet: bareCabinet }], heights, null, plates)).toEqual([])
    expect(quotePanels([{ number: 4, cabinet }], heights, null, plates)).toEqual([
      { name: 'Front', a: 716, b: 596, thickness: 18, quantity: 1, m2: 0.426736, plate: true, plate_id: 'f', cabinets: [4], net: 42.67, gross: 52.48 },
    ])
    expect(quotePanels([{ number: 4, cabinet }], { ...heights, plinth_height_mm: 100 }, null, plates)[0]).toMatchObject({ name: 'Front', a: 816, b: 596 })
    const withPlinth = quoteTotals({ cabinets: [cabinet], ...heights, coefficient: 1, plate: null, plates, worktop: null, worktop_m: 0, accessoryVat: () => 23, plinth: { height_mm: 100, plate: null } })
    expect(withPlinth.materials).toEqual([expect.objectContaining({ role: 'front', m2: 0.49 })])
  })

  test('an empty quote without plate or worktop costs nothing', () => {
    expect(quoteTotals({ cabinets: [], ...heights, coefficient: 2.5, plate: null, worktop: null, worktop_m: 3, accessoryVat: () => 23 })).toMatchObject({
      cut_count: 0,
      plate_m2: 0,
      accessories_net: 0,
      drawer_accessories_net: 0,
      plate_net: 0,
      worktop_net: 0,
      base_net: 0,
      accessories_gross: 0,
      plate_gross: 0,
      worktop_gross: 0,
      base_gross: 0,
      net: 0,
      gross: 0,
    })
  })

  test('drawer accessories count, and each accessory uses its own VAT rate', () => {
    const withDrawer: Cabinet = {
      ...lower,
      accessories: [],
      sections: [{ kind: 'drawer', drawer_id: 'd', drawer_name: 'Niska', back_height_mm: 84, accessories: [{ accessory_id: 'r', name: 'Prowadnica', price: 100, quantity: 1 }] }],
    }
    const totals = quoteTotals({ cabinets: [withDrawer, withDrawer], ...heights, coefficient: 1, plate: null, worktop: null, worktop_m: 0, accessoryVat: (id) => (id === 'r' ? 8 : 23) })
    expect(totals.accessories_net).toBe(200)
    expect(totals.drawer_accessories_net).toBe(200)
    expect(totals.gross).toBe(216)
    expect(totals.accessories_gross).toBe(216)
  })

  test('row grosses times the coefficient add up to the total gross within a grosz', () => {
    const odd = { accessory_id: 'o', name: 'Uchwyt', price: 13.37, quantity: 3 }
    const totals = quoteTotals({
      cabinets: [{ ...lower, accessories: [hinge, odd] }],
      ...heights,
      coefficient: 2.37,
      plate: { price: 91.13, vat_rate: 23 },
      worktop: { price: 333.33, vat_rate: 8 },
      worktop_m: 1.7,
      accessoryVat: (id) => (id === 'o' ? 8 : 23),
    })
    const rows = (totals.accessories_gross + totals.plate_gross + totals.worktop_gross) * 2.37
    expect(Math.abs(rows - totals.gross)).toBeLessThanOrEqual(0.03)
    expect(totals.base_gross).toBeCloseTo(totals.accessories_gross + totals.plate_gross + totals.worktop_gross, 1)
  })
})

describe('custom cabinets in quoteTotals', () => {
  const runner = { accessory_id: 'r', name: 'Prowadnica', price: 100, quantity: 1 }
  const drawer = { kind: 'drawer' as const, drawer_id: 'd', drawer_name: 'Niska', back_height_mm: 84, accessories: [runner] }
  const fridge = {
    cabinet: { accessories: [{ ...hinge, quantity: 4 }], sections: [drawer, drawer] },
    panels: [
      { plate_id: 'pa', length_mm: 2100, width_mm: 560, quantity: 2, plate: { price: 80, vat_rate: 23 } },
      { plate_id: 'pb', length_mm: 600, width_mm: 560, quantity: 1, plate: { price: 120, vat_rate: 8 } },
    ],
  }
  const totals = quoteTotals({
    cabinets: [lower],
    custom: [fridge],
    ...heights,
    coefficient: 2,
    plate: { price: 80, vat_rate: 23 },
    worktop: null,
    worktop_m: 0,
    accessoryVat: () => 23,
  })

  test('their accessories, drawer accessories and panels priced by their own plates add to the quote', () => {
    expect(totals).toMatchObject({
      cut_count: 7,
      plate_m2: 1.42,
      accessories_net: 24 + 248,
      drawer_accessories_net: 200,
      plate_net: 342.4,
      plate_gross: Math.round((139.728 + 231.24 + 44.064) * 100) / 100,
    })
    expect(totals.custom_plates).toEqual([
      { plate_id: 'pa', cut_count: 2, plate_m2: 2.35, net: 188, gross: 231.24 },
      { plate_id: 'pb', cut_count: 1, plate_m2: 0.34, net: 40.8, gross: 44.06 },
    ])
  })

  test('standard and custom cabinets are summed up apart', () => {
    expect(totals.groups.standard).toEqual({ cabinets: 1, cut_count: 7, plate_m2: 1.42, accessories_net: 24, plate_net: 113.6, banding_net: 0, cutting_net: 0, net: 137.6, plates: [{ plate_id: 'project', m2: 1.42, net: 113.6 }] })
    expect(totals.groups.custom).toEqual({
      cabinets: 1,
      cut_count: 3,
      plate_m2: 2.69,
      accessories_net: 248,
      plate_net: 228.8,
      banding_net: 0,
      cutting_net: 0,
      net: 476.8,
      plates: [{ plate_id: 'pa', m2: 2.35, net: 188 }, { plate_id: 'pb', m2: 0.34, net: 40.8 }],
    })
  })
})

describe('plate waste allowance in quoteTotals', () => {
  const plates = { k: { price: 80, vat_rate: 23 }, h: { price: 12, vat_rate: 23, kind: 'hdf' }, f: { price: 100, vat_rate: 23 } }
  const custom = [{
    cabinet: { accessories: [], sections: [] },
    panels: [
      { plate_id: 'pa', length_mm: 2100, width_mm: 560, quantity: 2, plate: { price: 80, vat_rate: 23 } },
      { plate_id: 'pb', length_mm: 600, width_mm: 560, quantity: 1, plate: { price: 120, vat_rate: 8 } },
    ],
  }]
  const input = {
    cabinets: [{ ...lower, materials: { carcass: 'k', back: 'h', front: 'f', parts: { 'Bok#2': 'f' } } }],
    custom,
    ...heights,
    coefficient: 1,
    plate: null,
    plates,
    worktop: null,
    worktop_m: 0,
    accessoryVat: () => 23,
    plinth: { height_mm: 100, plate: { price: 300, vat_rate: 23 } },
  }

  test('without waste every plate line, custom panel and the plinth cost what they did before', () => {
    const totals = quoteTotals({ ...input, plate_waste_pct: 0 })
    expect(totals.materials).toEqual([
      { role: 'carcass', plate_id: 'k', cut_count: 5, m2: 1.05, net: 84, gross: 103.32 },
      { role: 'carcass', plate_id: 'f', cut_count: 1, m2: 0.37, net: 37, gross: 45.51 },
      { role: 'back', plate_id: 'h', cut_count: 1, m2: 0.43, net: 5.16, gross: 6.35 },
      { role: 'front', plate_id: 'f', cut_count: 1, m2: 0.43, net: 43, gross: 52.89 },
    ])
    expect(totals.custom_plates).toEqual([
      { plate_id: 'pa', cut_count: 2, plate_m2: 2.35, net: 188, gross: 231.24 },
      { plate_id: 'pb', cut_count: 1, plate_m2: 0.34, net: 40.8, gross: 44.06 },
    ])
    expect(totals).toMatchObject({ plate_net: 397.96, plinth_m2: 0.06, plinth_net: 18, base_net: 439.96 })
    expect(quoteTotals(input)).toEqual(totals)
  })

  test('the waste is bought on top of every plate area, the plinth included', () => {
    const totals = quoteTotals({ ...input, plate_waste_pct: 20 })
    expect(totals.materials).toEqual([
      { role: 'carcass', plate_id: 'k', cut_count: 5, m2: 1.05, net: 100.8, gross: 123.98 },
      { role: 'carcass', plate_id: 'f', cut_count: 1, m2: 0.37, net: 44, gross: 54.12 },
      { role: 'back', plate_id: 'h', cut_count: 1, m2: 0.43, net: 6.24, gross: 7.68 },
      { role: 'front', plate_id: 'f', cut_count: 1, m2: 0.43, net: 52, gross: 63.96 },
    ])
    expect(totals.custom_plates).toEqual([
      { plate_id: 'pa', cut_count: 2, plate_m2: 2.35, net: 225.6, gross: 277.49 },
      { plate_id: 'pb', cut_count: 1, plate_m2: 0.34, net: 49.2, gross: 53.14 },
    ])
    expect(totals).toMatchObject({ plate_net: 477.84, plate_m2: 1.42, plinth_m2: 0.06, plinth_net: 21 })
    expect(withWaste(0.43, 20)).toBe(0.52)
    expect(withWaste(0.43, 0)).toBe(0.43)
  })
})

describe('edge banding and cutting in quoteTotals', () => {
  const services = { banding_price: 3.5, pvc_price: 1.5, cutting_price: 4, vat_rate: 8 }
  const base = { ...heights, coefficient: 2, plate: { price: 80, vat_rate: 23 }, worktop: null, worktop_m: 0, accessoryVat: () => 23, services }

  test('banded metres follow the rules or the cabinet overrides; every cut panel, backs included, is a cutting piece', () => {
    const totals = quoteTotals({ ...base, cabinets: [lower] })
    expect(totals).toMatchObject({ banding_m: 4.72, banding_net: 23.58, banding_gross: 25.47, cutting_count: 7, cutting_net: 28, cutting_gross: 30.24 })
    expect(totals.base_net).toBe(24 + 113.6 + 23.58 + 28)
    const banded = quoteTotals({ ...base, cabinets: [{ ...lower, edge_banding: { bok: [2, 2] } }] })
    expect(banded.banding_m).toBe(7.18)
    const materials = { carcass: 'project', back: null, front: null, parts: {} }
    const own = (edges: Record<string, [number, number]>) => quoteTotals({ ...base, cabinets: [{ ...lower, edge_banding: { bok: [2, 2] }, materials: { ...materials, edges } }] }).banding_m
    expect(own({ polka: [0, 0] })).toBe(6.61)
    expect(own({ bok: [1, 1] })).toBe(4.72)
  })

  test('custom panels add their banded edges and pieces; the groups carry their own services', () => {
    const fridge = {
      cabinet: { accessories: [], sections: [] },
      panels: [
        { plate_id: 'pa', length_mm: 2100, width_mm: 560, quantity: 2, edges_length: 2, edges_width: 1, plate: { price: 80, vat_rate: 23 } },
        { plate_id: 'pb', length_mm: 600, width_mm: 560, quantity: 1, edges_length: 0, edges_width: 0, plate: { price: 80, vat_rate: 23 } },
      ],
    }
    const totals = quoteTotals({ ...base, cabinets: [lower], custom: [fridge] })
    expect(totals.banding_m).toBe(14.24)
    expect(totals.cutting_count).toBe(10)
    expect(totals.groups.standard).toMatchObject({ banding_net: 23.58, cutting_net: 28, net: 189.18 })
    expect(totals.groups.custom).toMatchObject({ banding_net: 47.6, cutting_net: 12 })
  })

  test('36 mm edge banding and panel gluing are charged for the quantities entered in the project, with the services VAT', () => {
    const totals = quoteTotals({ ...base, cabinets: [], services: { banding_price: 0, pvc_price: 0, cutting_price: 0, vat_rate: 8, thick_banding: { quantity: 3.5, price: 9 }, gluing: { quantity: 1.25, price: 50 } } })
    expect(totals).toMatchObject({ thick_banding_net: 31.5, gluing_net: 62.5, base_net: 94, base_gross: 101.52 })
  })

  test('worktop corner joints are a service charged per joint, with the services VAT and the project coefficient', () => {
    const totals = quoteTotals({ ...base, cabinets: [], services: { banding_price: 0, pvc_price: 0, cutting_price: 0, vat_rate: 8, worktop_joints: { quantity: 2, price: 100 } } })
    expect(totals).toMatchObject({ worktop_joints_net: 200, base_net: 200, base_gross: 216, net: 400, gross: 432 })
    expect(quoteTotals({ ...base, cabinets: [] }).worktop_joints_net).toBe(0)
  })

  test('extra services cost quantity × their pinned price with their own VAT, inside the cost the coefficient multiplies', () => {
    const extra_services = [
      { service_id: 's1', name: 'Frezowanie kratki', unit: 'szt' as const, quantity: 2, price: 150, vat_rate: 23, note: '' },
      { service_id: 's2', name: 'Gięty element', unit: 'mb' as const, quantity: 1.5, price: 40, vat_rate: 8, note: 'blat' },
    ]
    const totals = quoteTotals({ ...base, cabinets: [], extra_services })
    expect(totals.extra_services).toEqual([
      { ...extra_services[0], net: 300, gross: 369 },
      { ...extra_services[1], net: 60, gross: 64.8 },
    ])
    expect(totals).toMatchObject({ extra_services_net: 360, extra_services_gross: 433.8, base_net: 360, base_gross: 433.8, net: 720, gross: 867.6 })
    expect(quoteTotals({ ...base, cabinets: [] })).toMatchObject({ extra_services: [], extra_services_net: 0, base_net: 0 })
  })

  test('without service prices nothing is charged', () => {
    expect(quoteTotals({ ...base, services: undefined, cabinets: [lower] })).toMatchObject({ banding_m: 4.72, banding_net: 0, cutting_net: 0 })
  })
})

describe('extra panels in quoteTotals', () => {
  const plates = { k: { price: 80, vat_rate: 23 }, f: { price: 100, vat_rate: 23 } }
  const services = { banding_price: 3.5, pvc_price: 1.5, cutting_price: 4, vat_rate: 8 }
  const base = { ...heights, coefficient: 2, plate: null, plates, worktop: null, worktop_m: 0, accessoryVat: () => 23, services, plate_waste_pct: 0 }
  const blenda = { name: 'Blenda', length_mm: 720, width_mm: 100, quantity: 2, edges_length: 2, edges_width: 0, role: 'front' as const, plate_id: 'f' }
  const shelf = { name: 'Półka', length_mm: 564, width_mm: 300, quantity: 3, edges_length: 1, edges_width: 0, role: 'carcass' as const, plate_id: 'k' }

  test('a project with only a loose panel pays its plate area with the waste, its banded edges and its cut pieces', () => {
    const totals = quoteTotals({ ...base, cabinets: [], extra_panels: [blenda] })
    // 2 × 720 × 100 mm = 0.144 m², which the Fronty line rounds to 0.14 m² like every material line
    expect(totals.materials).toEqual([{ role: 'front', plate_id: 'f', cut_count: 2, m2: 0.14, net: 14, gross: 17.22, extra_count: 2 }])
    expect(totals).toMatchObject({
      plate_net: 14,
      plate_m2: 0,
      banding_m: 2.88,
      banding_net: 14.4,
      banding_gross: 15.55,
      cutting_count: 2,
      cutting_net: 8,
      cutting_gross: 8.64,
      base_net: 36.4,
      base_gross: 41.41,
      net: 72.8,
      gross: 82.82,
    })
    expect(totals.groups.standard).toEqual({ cabinets: 0, cut_count: 2, plate_m2: 0.14, accessories_net: 0, plate_net: 14, banding_net: 14.4, cutting_net: 8, net: 36.4, plates: [{ plate_id: 'f', m2: 0.14, net: 14 }] })
    expect(totals.groups.custom.cabinets).toBe(0)
    expect(quoteTotals({ ...base, plate_waste_pct: 20, cabinets: [], extra_panels: [blenda] }).materials).toEqual([{ role: 'front', plate_id: 'f', cut_count: 2, m2: 0.14, net: 17, gross: 20.91, extra_count: 2 }])
  })

  test('loose panels join the material line of the role they are cut from, next to the cabinet parts, and add their edges and cuts', () => {
    const cabinet = { ...lower, materials: { carcass: 'k', back: null, front: 'f', parts: {} } }
    const alone = quoteTotals({ ...base, cabinets: [cabinet] })
    const both = quoteTotals({ ...base, cabinets: [cabinet], extra_panels: [blenda, shelf] })
    expect(alone.materials).toEqual([
      { role: 'carcass', plate_id: 'k', cut_count: 6, m2: 1.42, net: 113.6, gross: 139.73 },
      { role: 'back', plate_id: null, cut_count: 1, m2: 0.43, net: 0, gross: 0 },
      { role: 'front', plate_id: 'f', cut_count: 1, m2: 0.43, net: 43, gross: 52.89 },
    ])
    expect(both.materials).toEqual([
      { role: 'carcass', plate_id: 'k', cut_count: 9, m2: 1.92, net: 153.6, gross: 188.93, extra_count: 3 },
      { role: 'back', plate_id: null, cut_count: 1, m2: 0.43, net: 0, gross: 0 },
      { role: 'front', plate_id: 'f', cut_count: 3, m2: 0.57, net: 57, gross: 70.11, extra_count: 2 },
    ])
    expect(both).toMatchObject({ plate_net: 210.6, plate_m2: 1.92, cutting_count: alone.cutting_count + 5, cutting_net: money(alone.cutting_net + 20) })
    expect(both.banding_m).toBeCloseTo(alone.banding_m + 2.88 + 1.692, 1)
    expect(both.banding_net).toBeCloseTo(alone.banding_net + (2.88 + 1.692) * 5, 1)
    expect(both.groups.standard).toMatchObject({ cabinets: 1, cut_count: alone.groups.standard.cut_count + 5, plates: [{ plate_id: 'k', m2: 1.92, net: 153.6 }, { plate_id: 'f', m2: 0.57, net: 57 }] })
    expect(both.groups.custom).toEqual(alone.groups.custom)
  })

  test('a loose panel without a plate for its role is cut and banded but not priced; one from a plate ordered to size is priced by its area only', () => {
    const unpriced = quoteTotals({ ...base, cabinets: [], extra_panels: [{ ...blenda, plate_id: null }, { ...shelf, plate_id: 'gone' }] })
    expect(unpriced.materials).toEqual([
      { role: 'front', plate_id: null, cut_count: 2, m2: 0.14, net: 0, gross: 0, extra_count: 2 },
      { role: 'carcass', plate_id: null, cut_count: 3, m2: 0.51, net: 0, gross: 0, extra_count: 3 },
    ])
    expect(unpriced).toMatchObject({ plate_net: 0, banding_m: 4.57, cutting_count: 5 })
    const glass = { g: { price: 200, vat_rate: 23, kind: 'front', no_banding: true } }
    const toSize = quoteTotals({ ...base, plates: { ...plates, ...glass }, plate_waste_pct: 20, cabinets: [], extra_panels: [{ ...blenda, plate_id: 'g' }] })
    expect(toSize.materials).toEqual([{ role: 'front', plate_id: 'g', cut_count: 2, m2: 0.14, net: 28, gross: 34.44, extra_count: 2 }])
    expect(toSize).toMatchObject({ banding_m: 0, cutting_count: 0, cutting_net: 0 })
  })

  test('the cut list names each loose panel with its size, the thickness of its plate, its quantity and its price; equal panels merge', () => {
    const hdf = { h: { price: 12, vat_rate: 23, kind: 'hdf' } }
    const glass = { g: { price: 200, vat_rate: 23, kind: 'front', no_banding: true } }
    expect(extraPanelLines([blenda], plates)).toEqual([{ name: 'Blenda', a: 720, b: 100, thickness: 18, quantity: 2, m2: 0.144, plate: true, plate_id: 'f', cabinets: [], net: 14.4, gross: 17.71 }])
    expect(extraPanelLines([{ ...blenda, length_mm: 100, width_mm: 720, plate_id: null }], plates)).toEqual([
      { name: 'Blenda', a: 720, b: 100, thickness: 18, quantity: 2, m2: 0.144, plate: false, plate_id: null, cabinets: [], net: null, gross: null },
    ])
    const lines = extraPanelLines(
      [shelf, { ...shelf, quantity: 1, edges_length: 2 }, { ...shelf, name: 'Plecy', role: 'back', plate_id: 'h' }, { ...shelf, name: 'Dno', role: 'drawer' }, { ...blenda, plate_id: 'g' }],
      { ...plates, ...hdf, ...glass },
    )
    expect(lines.map((l) => [l.name, l.thickness, l.quantity, l.plate_id])).toEqual([
      ['Półka', 18, 4, 'k'],
      ['Plecy', 3, 3, 'h'],
      ['Dno', 16, 3, 'k'],
    ])
  })
})

describe('quoteAccessories', () => {
  const runner = { accessory_id: 'r', name: 'Prowadnica', price: 100, quantity: 1 }
  const drawer = { drawer_id: 'd', drawer_name: 'Niska', back_height_mm: 84, accessories: [runner] }
  const withDrawers: Cabinet = {
    ...lower,
    accessories: [hinge, { ...hinge, quantity: 1 }],
    sections: [
      { kind: 'drawer', ...drawer },
      { kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', ...drawer }, { kind: 'shelf', shelf_count: 1 }] },
    ],
  }

  test('aggregates every accessory of the quote, keeping drawer accessories apart, with each own VAT', () => {
    expect(quoteAccessories([withDrawers, lower], (id) => (id === 'r' ? 8 : 23))).toEqual([
      { accessory_id: 'h', name: 'Zawias', price: 12, quantity: 5, drawer: false, net: 60, gross: 73.8, cabinets: [] },
      { accessory_id: 'r', name: 'Prowadnica', price: 100, quantity: 2, drawer: true, net: 200, gross: 216, cabinets: [] },
    ])
  })

  test('the same accessory on the cabinet and in a drawer is listed in both groups', () => {
    const both: Cabinet = { ...lower, accessories: [runner], sections: [{ kind: 'drawer', ...drawer }] }
    expect(quoteAccessories([both], () => 23).map((l) => [l.name, l.drawer, l.quantity])).toEqual([
      ['Prowadnica', false, 1],
      ['Prowadnica', true, 1],
    ])
  })

  test('each accessory line names the cabinets it comes from, in project order and once each', () => {
    const lines = quoteAccessories([withDrawers, lower, withDrawers], () => 23, ['1', '2', 'N1'])
    expect(lines.map((l) => [l.name, l.drawer, l.cabinets])).toEqual([
      ['Zawias', false, ['1', '2', 'N1']],
      ['Prowadnica', true, ['1', 'N1']],
    ])
  })

  test('a quote without accessories lists nothing', () => {
    expect(quoteAccessories([{ ...lower, accessories: [] }], () => 23)).toEqual([])
  })
})

describe('pruneAccessoryPrices', () => {
  test('keeps prices of used accessories, drops the rest and leaves the input untouched', () => {
    const prices = { h: 9.5, r: 3, gone: 7 }
    expect(pruneAccessoryPrices(prices, new Set(['h', 'r', 'x']))).toEqual({ h: 9.5, r: 3 })
    expect(pruneAccessoryPrices(prices, [])).toEqual({})
    expect(prices).toEqual({ h: 9.5, r: 3, gone: 7 })
  })
})

describe('quotePanels', () => {
  const plate = { price: 80, vat_rate: 23 }
  const tall: Cabinet = { ...lower, id: 'c2', cabinet_type: 'tall' }

  test('merges identical panels across cabinets and names the cabinets they come from', () => {
    const lines = quotePanels([{ number: 1, cabinet: lower }, { number: 3, cabinet: lower }], heights, plate)
    const single = quotePanels([{ number: 1, cabinet: lower }], heights, plate)
    expect(lines).toHaveLength(single.length)
    for (const [i, line] of lines.entries()) {
      expect(line.quantity).toBe(2 * single[i].quantity)
      expect(line.cabinets).toEqual([1, 3])
    }
    expect(lines.reduce((n, l) => n + l.quantity, 0)).toBe(14)
  })

  test('plate panels come first and their area matches the quote total; thinner ones are listed without a price', () => {
    const lines = quotePanels([{ number: 1, cabinet: lower }], heights, plate)
    const totals = quoteTotals({ cabinets: [lower], ...heights, coefficient: 1, plate, worktop: null, worktop_m: 0, accessoryVat: () => 23 })
    const platePanels = lines.filter((l) => l.plate)
    expect(lines.slice(0, platePanels.length)).toEqual(platePanels)
    expect(platePanels.reduce((s, l) => s + l.m2, 0)).toBeCloseTo(totals.plate_m2, 2)
    const side = platePanels.find((l) => l.name === 'Bok')!
    expect(side).toMatchObject({ a: 720, quantity: 2, thickness: 18 })
    expect(side.net).toBe(Math.round(side.m2 * 80 * 100) / 100)
    expect(side.gross).toBe(Math.round(side.net! * 123) / 100)
    for (const thin of lines.filter((l) => !l.plate)) expect(thin).toMatchObject({ net: null, gross: null })
  })

  test('each panel is priced by its own material, and fronts with a material are listed as panels', () => {
    const plates = { k: { price: 80, vat_rate: 23 }, h: { price: 12, vat_rate: 23, kind: 'hdf' }, f: { price: 100, vat_rate: 23 } }
    const cabinet = { ...lower, materials: { carcass: 'k', back: 'h', front: 'f', parts: { 'Bok#2': 'f' } } }
    const lines = quotePanels([{ number: 1, cabinet }], heights, null, plates)
    expect(lines.filter((l) => l.name === 'Bok').map((l) => [l.quantity, l.plate_id])).toEqual([[1, 'k'], [1, 'f']])
    expect(lines.find((l) => l.name === 'Plecy')).toMatchObject({ plate: true, plate_id: 'h', net: 5.11 })
    expect(lines.find((l) => l.name === 'Drzwi')).toMatchObject({ a: 716, b: 596, thickness: 18, plate_id: 'f', net: 42.67 })
    expect(quotePanels([{ number: 1, cabinet: { ...cabinet, materials: { ...cabinet.materials, front: null } } }], heights, null, plates).some((l) => l.name === 'Drzwi')).toBe(false)
  })

  test('a back cut from a board is as thick as the board, sized by its mounting and priced by its own area', () => {
    const plates = { k: { price: 80, vat_rate: 23, kind: 'board' }, h: { price: 12, vat_rate: 23, kind: 'hdf' } }
    const withBack = (back: string, mount?: 'overlay' | 'inset'): QuoteCabinet => ({ ...lower, ...(mount && { back: mount }), materials: { carcass: 'k', back, front: null, parts: {} } })
    const panels = (c: QuoteCabinet) => quotePanels([{ number: 1, cabinet: c }], heights, null, plates)
    const back = (c: QuoteCabinet) => panels(c).find((l) => l.name === 'Plecy')
    expect(back(withBack('h'))).toMatchObject({ a: 715, b: 595, thickness: 3, plate_id: 'h' })
    expect(back(withBack('k', 'overlay'))).toMatchObject({ a: 720, b: 600, thickness: 18, plate_id: 'k', net: 34.56 })
    expect(back(withBack('k', 'inset'))).toMatchObject({ a: 720, b: 564, thickness: 18, plate_id: 'k', net: 32.49 })
    expect(panels(withBack('k', 'overlay')).find((l) => l.name === 'Wieniec dolny')).toMatchObject({ a: 564, b: 510 })
    expect(panels(withBack('k', 'inset')).find((l) => l.name === 'Wieniec dolny')).toMatchObject({ a: 564, b: 492 })
    const totals = (c: QuoteCabinet) => quoteTotals({ cabinets: [c], ...heights, coefficient: 1, plate: null, plates, worktop: null, worktop_m: 0, accessoryVat: () => 23 })
    expect(totals(withBack('k', 'overlay')).materials.find((l) => l.role === 'back')).toEqual({ role: 'back', plate_id: 'k', cut_count: 1, m2: 0.43, net: 34.4, gross: 42.31 })
    expect(totals(withBack('k', 'inset')).materials.find((l) => l.role === 'back')).toEqual({ role: 'back', plate_id: 'k', cut_count: 1, m2: 0.41, net: 32.8, gross: 40.34 })
    expect(totals(withBack('k', 'inset')).banding_m).toBe(4.72)
  })

  test('the same panel at a different tall height is a separate line; without a plate nothing is priced', () => {
    const lines = quotePanels(
      [{ number: 1, cabinet: { ...tall, item_height_mm: 2100 } }, { number: 2, cabinet: { ...tall, item_height_mm: 2400 } }],
      heights,
      null,
    )
    expect(lines.filter((l) => l.name === 'Bok').map((l) => [l.a, l.cabinets])).toEqual([
      [2400, [2]],
      [2100, [1]],
    ])
    expect(lines.every((l) => l.net === null)).toBe(true)
  })
})

describe('client price', () => {
  test('the architect commission is added after the discount', () => {
    expect(clientPrice({ net: 1000, gross: 1230 }, 10, 5)).toEqual({ discount_net: 100, discount_gross: 123, commission_net: 45, commission_gross: 55.35, net: 945, gross: 1162.35 })
    expect(clientPrice({ net: 1000, gross: 1230 }, 0)).toMatchObject({ commission_net: 0, net: 1000, gross: 1230 })
  })
})

describe('part colours', () => {
  test('each part takes the colour of its material role; a visible side takes the front colour; drawer boxes keep their own', () => {
    const drawerCabinet = { ...lower, sections: [{ kind: 'drawer' as const, drawer_id: 'd', drawer_name: 'Niska', back_height_mm: 84, accessories: [] }, ...lower.sections] }
    const parts = buildCabinetModel(cabinetSpec(drawerCabinet), 720).parts
    const colors = partColors(parts, { carcass: '#ffffff', back: '#cccccc', front: '#2f5a4b' }, 'left')
    const byName = (name: string) => [...new Set(parts.flatMap((p, i) => (p.name === name ? [colors[i]] : [])))]
    expect(colors[parts.findIndex((p) => p.name === 'Bok')]).toBe('#2f5a4b')
    expect(colors[parts.findLastIndex((p) => p.name === 'Bok')]).toBe('#ffffff')
    expect(byName('Wieniec dolny')).toEqual(['#ffffff'])
    expect(byName('Półka')).toEqual(['#ffffff'])
    expect(byName('Plecy')).toEqual(['#cccccc'])
    expect(byName('Drzwi')).toEqual(['#2f5a4b'])
    expect(byName('Front szuflady')).toEqual(['#2f5a4b'])
    expect(byName('Dno szuflady')).toEqual([undefined])
    expect(partColors(parts, {}, null).every((c) => c === undefined)).toBe(true)
    const own = partColors(parts, { carcass: '#ffffff', front: '#2f5a4b' }, 'both', '#aa3300')
    expect(parts.flatMap((p, i) => (p.name === 'Bok' ? [own[i]] : []))).toEqual(['#aa3300', '#aa3300'])
    expect(own[parts.findIndex((p) => p.name === 'Drzwi')]).toBe('#2f5a4b')
  })
})

