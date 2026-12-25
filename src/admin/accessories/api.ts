import { db } from '../../lib/db'
import { fetchAll } from '../../lib/fetchAll'
import { accessoryErrorMessage } from './errors'

export { accessoryErrorMessage }

import type { PricedItem } from '../dictionary/PricedDictionary'
import type { AccessoryTypeCode } from './types'

export type Accessory = PricedItem & { type_id: string; type_code: AccessoryTypeCode | null; type_name?: string }

type AccessoryPatch = Partial<Pick<Accessory, 'name' | 'price' | 'vat_rate' | 'is_active' | 'type_id' | 'assembly_minutes'>>

const COLUMNS = 'id, name, price:current_price, vat_rate, is_active, type_id, assembly_minutes, type:accessory_types(code, name)'
const INSERTED_COLUMNS = 'id, name, price, vat_rate, is_active, type_id, assembly_minutes, type:accessory_types(code, name)'

type AccessoryRow = { id: string; name: string; price: number | string; vat_rate: number | string; is_active: boolean; type_id: string; assembly_minutes: number; type: unknown }

function toAccessory(row: AccessoryRow): Accessory {
  const type = row.type as { code: AccessoryTypeCode | null; name: string } | null
  return { id: row.id, name: row.name, price: Number(row.price), vat_rate: Number(row.vat_rate), is_active: row.is_active, type_id: row.type_id, assembly_minutes: row.assembly_minutes, type_code: type?.code ?? null, type_name: type?.name }
}

function fail(error: { code?: string; message?: string } | null): never {
  throw new Error(accessoryErrorMessage(error))
}

export async function listAccessories(): Promise<Accessory[]> {
  try {
    const rows = await fetchAll((from, to) => db.from('accessories').select(COLUMNS).order('name').order('id').range(from, to))
    return rows.map(toAccessory)
  } catch (error) {
    fail(error as { code?: string; message?: string })
  }
}

export async function createAccessory(input: { name: string; price: number; vat_rate: number; type_id?: string; assembly_minutes?: number }): Promise<Accessory> {
  const { data, error } = await db
    .from('accessories')
    .insert({ ...input, name: input.name.trim() })
    .select(INSERTED_COLUMNS)
    .single()
  if (error) fail(error)
  return toAccessory(data)
}

export async function updateAccessory(id: string, patch: AccessoryPatch): Promise<Accessory> {
  const body = patch.name === undefined ? patch : { ...patch, name: patch.name.trim() }
  const { data, error } = await db.from('accessories').update(body).eq('id', id).select(COLUMNS).single()
  if (error) fail(error)
  return toAccessory(data)
}

export async function deleteAccessory(id: string): Promise<void> {
  const { error } = await db.from('accessories').delete().eq('id', id)
  if (error) fail(error)
}
