import type { Appliance, DrawerSlide } from './model/cabinetModel'
import { fetchAll } from '../../lib/fetchAll'
import type { EdgeOverrides } from './model/edgeBanding'
import { db } from '../../lib/db'
import { woodenOf, type Cabinet, type CabinetDrawer, type CabinetSection, type DoorItem, type NewCabinet } from './cabinetLib'
import { cabinetErrorMessage } from './errors'

type AccessoryRow = { quantity: number; accessories: { id: string; name: string; price: number | string } | null }
type DrawerRow = { id: string; name: string; kind: 'box' | 'wooden'; slide: DrawerSlide | null; back_height_mm: number; drawer_accessories: AccessoryRow[] } | null
type Row = Omit<Cabinet, 'sections' | 'accessories'> & {
  cabinet_sections: {
    position: number
    kind: 'drawer' | 'door' | 'niche'
    leaf_count: 1 | 2 | null
    appliance: Appliance | null
    niche_height_mm: number | null
    has_front: boolean | null
    front_height_mm: number | null
    drawers: DrawerRow
    cabinet_door_items: { position: number; kind: 'shelf' | 'drawer'; shelf_count: number | null; drawers: DrawerRow }[]
  }[]
  cabinet_accessories: AccessoryRow[]
  edge_banding?: EdgeOverrides
}

const DRAWER = 'id, name, kind, slide, back_height_mm, drawer_accessories(quantity, accessories(id, name, price:current_price))'
export const CABINET_COLUMNS =
  'id, name, cabinet_type, width_mm, depth_mm, sink, hanger_setback_mm, is_active, listed, edge_banding, labels, assembly_minutes, ' +
  `cabinet_sections(position, kind, leaf_count, appliance, niche_height_mm, has_front, front_height_mm, drawers!cabinet_sections_drawer_id_fkey(${DRAWER}), ` +
  `cabinet_door_items(position, kind, shelf_count, drawers!cabinet_door_items_drawer_id_fkey(${DRAWER}))), ` +
  'cabinet_accessories(quantity, accessories(id, name, price:current_price))'

const toAccessories = (rows: AccessoryRow[]) =>
  rows
    .filter((r) => r.accessories)
    .map((r) => ({ accessory_id: r.accessories!.id, name: r.accessories!.name, price: Number(r.accessories!.price), quantity: r.quantity }))

const toDrawer = (d: DrawerRow): CabinetDrawer => ({
  drawer_id: d?.id ?? '',
  drawer_name: d?.name ?? 'Szuflada',
  back_height_mm: d?.back_height_mm ?? 84,
  ...woodenOf(d ?? {}),
  accessories: toAccessories(d?.drawer_accessories ?? []),
})

const byPosition = <T extends { position: number }>(rows: T[]) => [...rows].sort((a, b) => a.position - b.position)

function toCabinet(row: Row): Cabinet {
  const sections = byPosition(row.cabinet_sections).map(
    (s): CabinetSection =>
      s.kind === 'drawer'
        ? { kind: 'drawer', ...toDrawer(s.drawers), ...(s.front_height_mm != null && { front_height_mm: s.front_height_mm }) }
        : s.kind === 'niche'
          ? { kind: 'niche', appliance: s.appliance!, niche_height_mm: s.niche_height_mm!, has_front: s.has_front! }
          : {
            kind: 'door',
            leaf_count: s.leaf_count ?? 1,
            items: byPosition(s.cabinet_door_items).map((i): DoorItem =>
              i.kind === 'shelf' ? { kind: 'shelf', shelf_count: i.shelf_count ?? 1 } : { kind: 'drawer', ...toDrawer(i.drawers) },
            ),
          },
  )
  return {
    id: row.id,
    name: row.name,
    cabinet_type: row.cabinet_type,
    width_mm: row.width_mm,
    depth_mm: row.depth_mm,
    sink: row.sink ?? false,
    hanger_setback_mm: row.hanger_setback_mm ?? 15,
    is_active: row.is_active,
    listed: row.listed,
    sections,
    accessories: toAccessories(row.cabinet_accessories),
    edge_banding: row.edge_banding ?? {},
    labels: row.labels ?? [],
    assembly_minutes: row.assembly_minutes,
  }
}

function fail(error: { code?: string } | null): never {
  throw new Error(cabinetErrorMessage(error))
}

async function getCabinet(id: string): Promise<Cabinet> {
  const { data, error } = await db.from('cabinets').select(CABINET_COLUMNS).eq('id', id).single()
  if (error) fail(error)
  return toCabinet(data as unknown as Row)
}

export async function listCabinets(): Promise<Cabinet[]> {
  try {
    const rows = await fetchAll((from, to) => db.from('cabinets').select(CABINET_COLUMNS).order('name').order('id').range(from, to))
    return (rows as unknown as Row[]).map(toCabinet)
  } catch (error) {
    fail(error as { code?: string })
  }
}

export async function createCabinet(input: NewCabinet): Promise<Cabinet> {
  const { data, error } = await db.rpc('create_cabinet', {
    p_name: input.name.trim(),
    p_cabinet_type: input.cabinet_type,
    p_width_mm: input.width_mm,
    p_depth_mm: input.depth_mm,
    p_sections: input.sections,
    p_accessories: input.accessories,
    p_listed: input.listed ?? true,
    p_edge_banding: input.edge_banding ?? {},
    p_labels: input.labels ?? [],
    p_assembly_minutes: input.assembly_minutes ?? 15,
    p_sink: input.sink ?? false,
    p_hanger_setback_mm: input.hanger_setback_mm ?? 15,
  })
  if (error) fail(error)
  return getCabinet(data as string)
}

export async function setCabinetActive(id: string, isActive: boolean): Promise<Cabinet> {
  const { error } = await db.from('cabinets').update({ is_active: isActive }).eq('id', id)
  if (error) fail(error)
  return getCabinet(id)
}

export async function updateCabinetLabels(id: string, labels: string[]): Promise<Cabinet> {
  const { error } = await db.from('cabinets').update({ labels }).eq('id', id)
  if (error) fail(error)
  return getCabinet(id)
}

export async function deleteCabinet(id: string): Promise<void> {
  const { error } = await db.from('cabinets').delete().eq('id', id)
  if (error) fail(error)
}
