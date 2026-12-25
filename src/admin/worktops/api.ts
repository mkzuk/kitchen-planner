import { db } from '../../lib/db'
import type { PricedItem } from '../dictionary/PricedDictionary'
import { worktopErrorMessage } from './errors'

export type WorktopCategory = PricedItem

type WorktopPatch = Partial<Pick<WorktopCategory, 'name' | 'price' | 'vat_rate' | 'is_active'>>

const COLUMNS = 'id, name, price:current_price, vat_rate, is_active'
const INSERTED_COLUMNS = 'id, name, price, vat_rate, is_active'

function toWorktop(row: { id: string; name: string; price: number | string; vat_rate: number | string; is_active: boolean }): WorktopCategory {
  return { id: row.id, name: row.name, price: Number(row.price), vat_rate: Number(row.vat_rate), is_active: row.is_active }
}

function fail(error: { code?: string } | null): never {
  throw new Error(worktopErrorMessage(error))
}

export async function listWorktopCategories(): Promise<WorktopCategory[]> {
  const { data, error } = await db.from('worktop_categories').select(COLUMNS)
  if (error) fail(error)
  return data.map(toWorktop)
}

export async function createWorktopCategory(input: { name: string; price: number; vat_rate: number }): Promise<WorktopCategory> {
  const { data, error } = await db
    .from('worktop_categories')
    .insert({ ...input, name: input.name.trim() })
    .select(INSERTED_COLUMNS)
    .single()
  if (error) fail(error)
  return toWorktop(data)
}

export async function updateWorktopCategory(id: string, patch: WorktopPatch): Promise<WorktopCategory> {
  const body = patch.name === undefined ? patch : { ...patch, name: patch.name.trim() }
  const { data, error } = await db.from('worktop_categories').update(body).eq('id', id).select(COLUMNS).single()
  if (error) fail(error)
  return toWorktop(data)
}

export async function deleteWorktopCategory(id: string): Promise<void> {
  const { error } = await db.from('worktop_categories').delete().eq('id', id)
  if (error) fail(error)
}
