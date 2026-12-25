import { describe, expect, test } from 'vitest'
import { buildCabinetModel, type CabinetSpec } from '../../src/admin/cabinets/model/cabinetModel'
import { bandingRows, bandingMetres, defaultEdges, edgeDims, EDGE_ELEMENTS } from '../../src/admin/cabinets/model/edgeBanding'

const door = (count: number) => ({ kind: 'door' as const, leaf_count: 1 as const, items: count ? [{ kind: 'shelf' as const, count }] : [] })
const spec = (cabinet_type: CabinetSpec['cabinet_type'], width_mm: number, depth_mm: number, shelves: number): CabinetSpec => ({
  cabinet_type,
  width_mm,
  depth_mm,
  sections: [door(shelves)],
})

describe('edge banding', () => {
  test('default rules: sides front and top (upper: front, top and bottom), horizontal parts the front only, backs none', () => {
    expect(defaultEdges('lower', 'bok')).toEqual([1, 1])
    expect(defaultEdges('tall', 'bok')).toEqual([1, 1])
    expect(defaultEdges('topper', 'bok')).toEqual([1, 1])
    expect(defaultEdges('upper', 'bok')).toEqual([1, 2])
    for (const key of ['wieniec_dolny', 'wieniec_gorny', 'szpros', 'polka', 'plecy_szuflady', 'dno_szuflady'] as const) expect(defaultEdges('lower', key)).toEqual([1, 0])
    expect(defaultEdges('lower', 'plecy')).toEqual([0, 0])
    for (const type of ['lower', 'upper', 'tall', 'topper', 'overhead', 'dishwasher'] as const) expect(defaultEdges(type, 'szpros_zlew')).toEqual([2, 0])
    expect(EDGE_ELEMENTS.szpros_zlew).toEqual({ name: 'Szpros pod zlew', dims: ['przód / tył (szerokość)', 'boki (głębokość)'] })
    expect(EDGE_ELEMENTS.bok.dims).toEqual(['przód / tył (wysokość)', 'góra / dół (głębokość)'])
  })

  test('the edge lengths follow each part: height and depth for sides, width and depth for horizontal parts', () => {
    const parts = buildCabinetModel(spec('lower', 300, 510, 1), 720).parts
    expect(edgeDims(parts.find((p) => p.name === 'Bok')!)).toEqual([720, 510])
    expect(edgeDims(parts.find((p) => p.name === 'Półka')!)).toEqual([264, 500])
    expect(edgeDims(parts.find((p) => p.name === 'Plecy')!)).toEqual([295, 715])
  })

  test('metres per cabinet match the workshop spreadsheet', () => {
    expect(bandingMetres(buildCabinetModel(spec('lower', 600, 510, 1), 720))).toBeCloseTo(4.716, 6)
    expect(bandingMetres(buildCabinetModel(spec('upper', 600, 350, 2), 900))).toBeCloseTo(5.456, 6)
    expect(bandingMetres(buildCabinetModel(spec('topper', 600, 400, 1), 500))).toBeCloseTo(3.492, 6)
  })

  test('a cabinet can override the edges of a part type', () => {
    const model = buildCabinetModel(spec('lower', 600, 510, 1), 720)
    expect(bandingMetres(model, { bok: [2, 2] })).toBeCloseTo(4.716 + 2 * (0.72 + 0.51), 6)
    expect(bandingMetres(model, { szpros: [0, 0], polka: [2, 0] })).toBeCloseTo(4.716 - 1.128 + 0.564, 6)
    const rows = bandingRows(model, { bok: [2, 2] })
    expect(rows.find((r) => r.key === 'bok')).toMatchObject({ name: 'Bok', edges: [2, 2], quantity: 2 })
    expect(rows.map((r) => r.key)).toEqual(['bok', 'wieniec_dolny', 'szpros', 'plecy', 'polka'])
  })
})
