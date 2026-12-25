import { db } from '../../lib/db'
import type { DrawerSlide } from '../cabinets/model/cabinetModel'
import { drawerAccessoriesCost, type DrawerAccessory } from './cost'
import { drawerErrorMessage } from './errors'

export { drawerAccessoriesCost }

export type DrawerKind = 'box' | 'wooden'
export type Drawer = { id: string; name: string; kind: DrawerKind; slide: DrawerSlide | null; back_height_mm: number; is_active: boolean; accessories: DrawerAccessory[] }
export type NewDrawer = { name: string; back_height_mm: number; accessories: { accessory_id: string; quantity: number }[] } & ({ kind: 'box' } | { kind: 'wooden'; slide: DrawerSlide })

const COLUMNS = 'id, name, kind, slide, back_height_mm, is_active, drawer_accessories(quantity, accessories(id, name, price:current_price))'

type Row = {
  id: string
  name: string
  kind: DrawerKind
  slide: DrawerSlide | null
  back_height_mm: number
  is_active: boolean
  drawer_accessories: { quantity: number; accessories: { id: string; name: string; price: number | string } | null }[]
}

function toDrawer(row: Row): Drawer {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    slide: row.slide,
    back_height_mm: row.back_height_mm,
    is_active: row.is_active,
    accessories: row.drawer_accessories
      .filter((da) => da.accessories)
      .map((da) => ({ accessory_id: da.accessories!.id, name: da.accessories!.name, price: Number(da.accessories!.price), quantity: da.quantity })),
  }
}

function fail(error: { code?: string } | null): never {
  throw new Error(drawerErrorMessage(error))
}

async function getDrawer(id: string): Promise<Drawer> {
  const { data, error } = await db.from('drawers').select(COLUMNS).eq('id', id).single()
  if (error) fail(error)
  return toDrawer(data as unknown as Row)
}

export async function listDrawers(): Promise<Drawer[]> {
  const { data, error } = await db.from('drawers').select(COLUMNS)
  if (error) fail(error)
  return (data as unknown as Row[]).map(toDrawer)
}

export async function createDrawer(input: NewDrawer): Promise<Drawer> {
  const { data, error } = await db.rpc('create_drawer', {
    p_name: input.name.trim(),
    p_back_height_mm: input.back_height_mm,
    p_accessories: input.accessories,
    p_kind: input.kind,
    p_slide: input.kind === 'wooden' ? input.slide : null,
  })
  if (error) fail(error)
  return getDrawer(data as string)
}

export async function setDrawerActive(id: string, isActive: boolean): Promise<Drawer> {
  const { error } = await db.from('drawers').update({ is_active: isActive }).eq('id', id)
  if (error) fail(error)
  return getDrawer(id)
}

export async function deleteDrawer(id: string): Promise<void> {
  const { error } = await db.from('drawers').delete().eq('id', id)
  if (error) fail(error)
}
