import { isHung, type CabinetModel, type CabinetType, type Part } from './cabinetModel'

export type EdgeKey = 'bok' | 'wieniec_dolny' | 'wieniec_gorny' | 'szpros' | 'szpros_zlew' | 'polka' | 'polka_stala' | 'plecy' | 'dno_szuflady' | 'plecy_szuflady' | 'bok_skrzynki' | 'przod_skrzynki' | 'tyl_skrzynki' | 'dno_skrzynki' | 'front'
export type Edges = [number, number]
export type EdgeOverrides = Partial<Record<EdgeKey, Edges>>

const SIDE_DIMS: [string, string] = ['przód / tył (wysokość)', 'góra / dół (głębokość)']
const FLAT_DIMS: [string, string] = ['przód / tył (szerokość)', 'boki (głębokość)']
const WALL_DIMS: [string, string] = ['góra / dół (szerokość)', 'boki (wysokość)']
const BOX_SIDE_DIMS: [string, string] = ['przód / tył (wysokość)', 'góra / dół (długość)']
const BOX_BOTTOM_DIMS: [string, string] = ['przód / tył (szerokość)', 'boki (długość)']

export const EDGE_ELEMENTS: Record<EdgeKey, { name: string; dims: [string, string] }> = {
  bok: { name: 'Bok', dims: SIDE_DIMS },
  wieniec_dolny: { name: 'Wieniec dolny', dims: FLAT_DIMS },
  wieniec_gorny: { name: 'Wieniec górny', dims: FLAT_DIMS },
  szpros: { name: 'Szpros', dims: FLAT_DIMS },
  szpros_zlew: { name: 'Szpros pod zlew', dims: FLAT_DIMS },
  polka: { name: 'Półka', dims: FLAT_DIMS },
  polka_stala: { name: 'Półka stała', dims: FLAT_DIMS },
  plecy: { name: 'Plecy', dims: WALL_DIMS },
  dno_szuflady: { name: 'Dno szuflady', dims: FLAT_DIMS },
  plecy_szuflady: { name: 'Plecy szuflady', dims: WALL_DIMS },
  bok_skrzynki: { name: 'Bok skrzynki', dims: BOX_SIDE_DIMS },
  przod_skrzynki: { name: 'Przód skrzynki', dims: WALL_DIMS },
  tyl_skrzynki: { name: 'Tył skrzynki', dims: WALL_DIMS },
  dno_skrzynki: { name: 'Dno skrzynki', dims: BOX_BOTTOM_DIMS },
  front: { name: 'Front', dims: WALL_DIMS },
}
export const EDGE_KEYS = Object.keys(EDGE_ELEMENTS) as EdgeKey[]
export const MAX_EDGES = 2

const KEY_BY_NAME = new Map(EDGE_KEYS.map((k) => [EDGE_ELEMENTS[k].name, k]))
export const edgeKeyOf = (part: Pick<Part, 'name' | 'role'>): EdgeKey | null => (part.role === 'front' ? 'front' : (KEY_BY_NAME.get(part.name) ?? null))

export function defaultEdges(type: CabinetType, key: EdgeKey): Edges {
  if (key === 'bok') return isHung(type) ? [1, 2] : [1, 1]
  if (key === 'front') return [2, 2]
  if (key === 'szpros_zlew') return [2, 0]
  if (key === 'bok_skrzynki') return [0, 2]
  if (key === 'plecy' || key === 'dno_skrzynki') return [0, 0]
  return [1, 0]
}

export const edgesFor = (type: CabinetType, key: EdgeKey, overrides: EdgeOverrides = {}): Edges => overrides[key] ?? defaultEdges(type, key)

export function edgeAxes(part: Pick<Part, 'size' | 'cutSize'>): [number, number] {
  const size = part.cutSize ?? part.size
  const thin = size.indexOf(Math.min(...size))
  return thin === 0 ? [1, 2] : thin === 1 ? [0, 2] : [0, 1]
}

export function edgeDims(part: Pick<Part, 'size' | 'cutSize'>): [number, number] {
  const size = part.cutSize ?? part.size
  return edgeAxes(part).map((axis) => Math.round(size[axis] * 10) / 10) as [number, number]
}

export type BandingRow = { key: EdgeKey; name: string; dims: [number, number]; edges: Edges; quantity: number; metres: number }

export type CabinetModelEdges = Pick<CabinetModel, 'cabinet_type' | 'parts'>

export function bandingRows(model: CabinetModelEdges, overrides: EdgeOverrides = {}): BandingRow[] {
  const rows = new Map<string, BandingRow>()
  for (const part of model.parts.filter((p) => p.cut)) {
    const key = edgeKeyOf(part)
    if (!key) continue
    const dims = edgeDims(part)
    const edges = edgesFor(model.cabinet_type, key, overrides)
    const id = `${key}|${dims.join('x')}`
    const metres = (edges[0] * dims[0] + edges[1] * dims[1]) / 1000
    const seen = rows.get(id)
    if (seen) {
      seen.quantity += 1
      seen.metres += metres
    } else rows.set(id, { key, name: part.name, dims, edges, quantity: 1, metres })
  }
  return [...rows.values()]
}

export const bandingMetres = (model: CabinetModelEdges, overrides: EdgeOverrides = {}) =>
  bandingRows(model, overrides).reduce((sum, r) => sum + r.metres, 0)
