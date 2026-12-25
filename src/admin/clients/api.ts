import { db } from '../../lib/db'
import { blockerMessage } from '../dictionary/trashErrors'

export type Client = { id: string; name: string; phone: string; email: string; address: string }
export type ClientInput = Omit<Client, 'id'>

const COLUMNS = 'id, name, phone, email, address'
const MESSAGES: Record<string, string> = { '42501': 'Brak uprawnień do tego klienta.', '23503': 'Klienta z projektami nie można usunąć.' }

function fail(error: { code?: string; message?: string } | null): never {
  throw new Error((error && blockerMessage(error)) || (error?.code && MESSAGES[error.code]) || 'Nie udało się zapisać klienta. Spróbuj ponownie.')
}

export async function listClients(): Promise<Client[]> {
  const { data, error } = await db.from('clients').select(COLUMNS).order('name')
  if (error) fail(error)
  return data as Client[]
}

export async function createClient(input: ClientInput): Promise<Client> {
  const { data, error } = await db.from('clients').insert(input).select(COLUMNS).single()
  if (error) fail(error)
  return data as Client
}

export async function updateClient(id: string, input: ClientInput): Promise<Client> {
  const { data, error } = await db.from('clients').update(input).eq('id', id).select(COLUMNS).single()
  if (error) fail(error)
  return data as Client
}

export async function deleteClient(id: string): Promise<void> {
  const { error } = await db.from('clients').delete().eq('id', id)
  if (error) fail(error)
  const { data } = await db.from('clients').select('id').eq('id', id)
  if (data?.length) throw new Error('Nie udało się usunąć klienta — brak uprawnień.')
}
