import { db } from '../../lib/db'
import type { PricedItem } from '../dictionary/PricedDictionary'
import { blockerMessage } from '../dictionary/trashErrors'

export type OfferFrontItem = PricedItem

type Row = { id: string; name: string; price: number | string; vat_rate: number | string; is_active: boolean }
type Patch = Partial<Pick<OfferFrontItem, 'name' | 'vat_rate' | 'is_active'>>

const COLUMNS = 'id, name, price:current_price, vat_rate, is_active'
const INSERTED_COLUMNS = 'id, name, price, vat_rate, is_active'
const MESSAGES: Record<string, string> = {
  '23505': 'Front o tej nazwie już jest w cenniku',
  '23503': 'Ten front jest używany w projektach — możesz go tylko wycofać.',
}

const toItem = (row: Row): OfferFrontItem => ({ ...row, price: Number(row.price), vat_rate: Number(row.vat_rate) })

function fail(error: { code?: string; message?: string } | null): never {
  throw new Error((error && blockerMessage(error)) || (error?.code && MESSAGES[error.code]) || 'Nie udało się zapisać zmian. Spróbuj ponownie.')
}

export async function listOfferFronts(): Promise<OfferFrontItem[]> {
  const { data, error } = await db.from('offer_fronts').select(COLUMNS)
  if (error) fail(error)
  return (data as unknown as Row[]).map(toItem)
}

export async function createOfferFront(input: { name: string; price: number; vat_rate: number }): Promise<OfferFrontItem> {
  const { data, error } = await db.from('offer_fronts').insert({ ...input, name: input.name.trim() }).select(INSERTED_COLUMNS).single()
  if (error) fail(error)
  return toItem(data as unknown as Row)
}

export async function updateOfferFront(id: string, patch: Patch): Promise<OfferFrontItem> {
  const body = patch.name === undefined ? patch : { ...patch, name: patch.name.trim() }
  const { data, error } = await db.from('offer_fronts').update(body).eq('id', id).select(COLUMNS).single()
  if (error) fail(error)
  return toItem(data as unknown as Row)
}

export async function deleteOfferFront(id: string): Promise<void> {
  const { error } = await db.from('offer_fronts').delete().eq('id', id)
  if (error) fail(error)
}
