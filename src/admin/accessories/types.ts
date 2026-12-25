import { db } from '../../lib/db'
import { blockerMessage } from '../dictionary/trashErrors'

export type AccessoryTypeCode = 'legs' | 'hanger'
export type AccessoryType = { id: string; code: AccessoryTypeCode | null; name: string }

const MESSAGES: Record<string, string> = {
  '23505': 'Typ o tej nazwie już istnieje',
  '23503': 'Ten typ mają akcesoria — nie można go usunąć.',
}

function fail(error: { code?: string; message?: string }): never {
  throw new Error((error && blockerMessage(error)) || (error?.code && MESSAGES[error.code]) || 'Nie udało się zapisać zmian. Spróbuj ponownie.')
}

export async function listAccessoryTypes(): Promise<AccessoryType[]> {
  const { data, error } = await db.from('accessory_types').select('id, code, name').order('name')
  if (error) fail(error)
  return data as AccessoryType[]
}

export async function createAccessoryType(name: string): Promise<AccessoryType> {
  const { data, error } = await db.from('accessory_types').insert({ name: name.trim() }).select('id, code, name').single()
  if (error) fail(error)
  return data as AccessoryType
}

export async function deleteAccessoryType(id: string): Promise<void> {
  const { error } = await db.from('accessory_types').delete().eq('id', id)
  if (error) fail(error)
}
