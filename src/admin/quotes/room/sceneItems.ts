import { effectiveCabinet, type Cabinet } from '../../cabinets/cabinetLib'
import type { CabinetModel } from '../../cabinets/model/cabinetModel'
import { cabinetLegs, itemLegCount, legHeightOf, type CabinetLegs } from '../../cabinets/model/legs'
import type { QuoteFields, QuoteItem } from '../api'
import { clampIsland, islandLayout, islandOf } from '../model/island'
import { colorsFor } from '../model/materials'
import { cabinetModelFor } from '../model/panelOverrides'
import { cabinetHeight, DEFAULT_TALL_HEIGHT_MM, partColors } from '../model/quoteTotals'
import { clampToRoom, footprint, footprintAt, UPPER_BOTTOM_MM, WALLS, type Footprint, type Layer, type Wall } from '../model/room'
import { layerOf } from '../quoteRefs'

export type SceneItem = { key: number; model: CabinetModel; layer: Layer; at: Footprint; bottom_mm?: number; colors?: (string | undefined)[]; legs?: CabinetLegs | null }
export type WallSceneItem = SceneItem & { wall: Wall | null }

export type SceneCabinet = Pick<QuoteItem, 'height_mm' | 'visible_sides' | 'materials' | 'own_accessories' | 'extra_accessories'> & { cabinet: Cabinet }
type SceneFields = Pick<QuoteFields, 'lower_height_mm' | 'upper_height_mm' | 'material_colors' | 'plinth_height_mm'>

const NO_LEGS: ReadonlySet<string> = new Set()

const legsFor = (item: SceneCabinet, fields: Pick<SceneFields, 'plinth_height_mm'>, legIds: ReadonlySet<string>) =>
  cabinetLegs(item.cabinet, itemLegCount(item.cabinet, item, legIds), legHeightOf(fields.plinth_height_mm))

const liftOf = (item: SceneCabinet, fields: Pick<SceneFields, 'plinth_height_mm'>, legIds: ReadonlySet<string>) => legsFor(item, fields, legIds)?.height_mm ?? 0

export const overheadBottomOf = (list: SceneCabinet[], fields: Pick<SceneFields, 'plinth_height_mm'> = {}, legIds = NO_LEGS) =>
  Math.max(DEFAULT_TALL_HEIGHT_MM, ...list.flatMap((i) => (i.cabinet.cabinet_type === 'tall' ? [(i.height_mm ?? DEFAULT_TALL_HEIGHT_MM) + liftOf(i, fields, legIds)] : [])))

export function sceneItemFor(key: number, at: Footprint, item: SceneCabinet, host: SceneCabinet | null, fields: SceneFields, overheadBottom: number, legIds = NO_LEGS): SceneItem {
  const c = item.cabinet
  const legs = legsFor(item, fields, legIds)
  const hostTop = host ? cabinetHeight({ ...host.cabinet, item_height_mm: host.height_mm }, fields) + liftOf(host, fields, legIds) : 0
  const bottom_mm = c.cabinet_type === 'overhead' ? overheadBottom : host ? (host.cabinet.cabinet_type === 'upper' ? UPPER_BOTTOM_MM : 0) + hostTop : legs?.height_mm
  // Carcasses stand on legs, so the dishwasher front reaches the floor from the same top.
  const plinth_height_mm = legIds.size ? legHeightOf(fields.plinth_height_mm) : 0
  const model = cabinetModelFor({ ...c, materials: item.materials }, cabinetHeight({ ...c, item_height_mm: item.height_mm }, { ...fields, plinth_height_mm }))
  return { key, model, layer: layerOf(c), at, bottom_mm, legs, colors: partColors(model.parts, colorsFor(fields.material_colors, c.cabinet_type), item.visible_sides, item.materials?.side_color) }
}

type SavedRoom = SceneFields & Pick<QuoteFields, 'room_width_mm' | 'room_length_mm' | 'island_x_mm' | 'island_y_mm' | 'island_rotation'> & { items: QuoteItem[] }

export function quoteSceneItems(quote: SavedRoom, byId: Map<string, Cabinet>, legIds = NO_LEGS): WallSceneItem[] {
  const room = { width_mm: quote.room_width_mm, length_mm: quote.room_length_mm }
  const list = clampToRoom(quote.items, room, byId).map((item) => {
    const cabinet = byId.get(item.cabinet_id)
    return { item, cabinet: cabinet && effectiveCabinet(cabinet, item) }
  })
  const members = list.flatMap(({ item, cabinet }, key) => (cabinet && item.island_side ? [{ key, side: item.island_side, box: cabinet }] : []))
  const saved = islandOf(quote)
  const island = saved ? clampIsland(saved, islandLayout(saved, members), room) : null
  const layout = island ? islandLayout(island, members) : null
  const base = list.map(({ item, cabinet }, key) => {
    if (!cabinet) return null
    if (item.wall && item.offset_mm !== null) return footprint({ wall: item.wall, offset_mm: item.offset_mm }, cabinet, room)
    return (item.island_side && layout?.at.get(key)) || null
  })
  const hostOf = (item: QuoteItem) => (item.host_position && list[item.host_position - 1]?.cabinet ? item.host_position - 1 : -1)
  const placed = list.flatMap(({ item, cabinet }) => (cabinet ? [{ ...item, cabinet }] : []))
  const overheadBottom = overheadBottomOf(placed, quote, legIds)
  return list.flatMap(({ item, cabinet }, n) => {
    const h = hostOf(item)
    const host = h >= 0 ? { ...list[h].item, cabinet: list[h].cabinet! } : null
    const hostRect = h >= 0 ? base[h] : null
    const at = cabinet && hostRect ? footprintAt(hostRect.anchor, hostRect.rotation, cabinet) : base[n]
    if (!cabinet || !at) return []
    return [{ ...sceneItemFor(n, at, { ...item, cabinet }, host, quote, overheadBottom, legIds), wall: item.wall ?? host?.wall ?? null }]
  })
}

export const wallsWithCabinets = (items: WallSceneItem[]): Wall[] => WALLS.filter((w) => items.some((i) => i.wall === w))
