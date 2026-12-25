import { PostgrestClient } from '@supabase/postgrest-js'
import { userToken } from '../../worker/auth/jwt.ts'

export const DEMO_QUOTES = [
  { name: 'Demo: kuchnia Kowalscy', client_name: 'Jan Kowalski (demo)', client_phone: '600 000 001', client_address: 'Przykładowa 1, Kraków', cabinets: 3 },
  { name: 'Demo: kuchnia Nowak', client_name: 'Anna Nowak (demo)', client_phone: '600 000 002', client_address: 'Testowa 2, Wieliczka', cabinets: 5 },
  { name: 'Demo: aneks Wiśniewski', client_name: 'Piotr Wiśniewski (demo)', client_phone: '600 000 003', client_address: 'Pokazowa 3, Niepołomice', cabinets: 2 },
] as const

const firstId = async (db: PostgrestClient, table: string) => {
  const { data, error } = await db.from(table).select('id').is('deleted_at', null).order('name').limit(1).single()
  if (error) throw new Error(`${table}: ${error.message}`)
  return (data as { id: string }).id
}

// Synthetic quotes owned by the admin, saved through the same RPCs as the app.
export async function seedDemoQuotes(dataApiUrl: string, jwk: string, admin: { id: string; email: string }): Promise<void> {
  const { jwt } = await userToken(jwk, 'furniture-scripts', admin)
  const db = new PostgrestClient(dataApiUrl, { headers: { Authorization: `Bearer ${jwt}` } })
  const plate = await firstId(db, 'plate_categories')
  const worktop = await firstId(db, 'worktop_categories')
  const cabinets = await db.from('cabinets').select('id').is('deleted_at', null).eq('listed', true).eq('cabinet_type', 'lower').order('name').limit(5)
  if (cabinets.error || !cabinets.data?.length) throw new Error(`cabinets: ${cabinets.error?.message ?? 'none seeded'}`)

  for (const quote of DEMO_QUOTES) {
    const created = await db.rpc('create_quote', { p_name: quote.name })
    if (created.error) throw new Error(`create_quote: ${created.error.message}`)
    const items = cabinets.data.slice(0, quote.cabinets).map((c, i) => ({ cabinet_id: c.id, wall: 'north', offset_mm: i * 600 }))
    const fields = {
      name: quote.name,
      client_name: quote.client_name,
      client_phone: quote.client_phone,
      client_address: quote.client_address,
      plate_category_id: plate,
      worktop_category_id: worktop,
      worktop_m: (items.length * 0.6).toFixed(1),
      coefficient: 2.2,
      lower_height_mm: 720,
      upper_height_mm: 720,
      room_width_mm: 4000,
      room_length_mm: 3200,
      room_height_mm: 2600,
    }
    const saved = await db.rpc('save_quote', { p_id: created.data, p_fields: fields, p_items: items })
    if (saved.error) throw new Error(`save_quote: ${saved.error.message}`)
  }
}
