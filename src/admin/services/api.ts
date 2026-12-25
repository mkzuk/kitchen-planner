import { db } from '../../lib/db'
import { fetchAll } from '../../lib/fetchAll'
import type { PricedItem } from '../dictionary/PricedDictionary'
import { blockerMessage } from '../dictionary/trashErrors'

export type ServiceUnit = 'szt' | 'mb' | 'm2' | 'godz'
export const UNIT_LABELS: Record<ServiceUnit, string> = { szt: 'szt.', mb: 'mb', m2: 'm²', godz: 'godz.' }
export type Service = PricedItem & { description: string; unit: ServiceUnit; minutes_per_unit: number }

type Row = { id: string; name: string; description: string; unit: ServiceUnit; price: number | string; vat_rate: number | string; minutes_per_unit: number; is_active: boolean }
type Patch = Partial<Pick<Service, 'name' | 'description' | 'unit' | 'vat_rate' | 'minutes_per_unit' | 'is_active'>>
type Input = { name: string; price: number; vat_rate: number; description?: string; unit?: string; minutes_per_unit?: number }

const COLUMNS = 'id, name, description, unit, price:current_price, vat_rate, minutes_per_unit, is_active'
const INSERTED_COLUMNS = 'id, name, description, unit, price, vat_rate, minutes_per_unit, is_active'
const MESSAGES: Record<string, string> = {
  '23505': 'Usługa o tej nazwie już jest w cenniku',
  '23514': 'Sprawdź jednostkę i czas (od 0 do 1440 min)',
  '42501': 'Brak uprawnień do edycji cennika usług',
}

const toService = (row: Row): Service => ({ ...row, price: Number(row.price), vat_rate: Number(row.vat_rate) })

function fail(error: { code?: string; message?: string } | null): never {
  throw new Error((error && blockerMessage(error)) || (error?.code && MESSAGES[error.code]) || 'Nie udało się zapisać zmian. Spróbuj ponownie.')
}

export async function listServices(): Promise<Service[]> {
  try {
    const rows = await fetchAll((from, to) => db.from('services').select(COLUMNS).order('name').order('id').range(from, to))
    return (rows as unknown as Row[]).map(toService)
  } catch (error) {
    fail(error as { code?: string; message?: string })
  }
}

export async function createService(input: Input): Promise<Service> {
  const { data, error } = await db.from('services').insert({ ...input, name: input.name.trim() }).select(INSERTED_COLUMNS).single()
  if (error) fail(error)
  return toService(data as unknown as Row)
}

export async function updateService(id: string, patch: Patch): Promise<Service> {
  const body = patch.name === undefined ? patch : { ...patch, name: patch.name.trim() }
  const { data, error } = await db.from('services').update(body).eq('id', id).select(COLUMNS).single()
  if (error) fail(error)
  return toService(data as unknown as Row)
}

export async function deleteService(id: string): Promise<void> {
  const { error } = await db.from('services').delete().eq('id', id)
  if (error) fail(error)
}
