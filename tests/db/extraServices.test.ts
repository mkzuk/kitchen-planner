import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
let admin: SupabaseClient
let before: Record<string, number>

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: `Usługi ${crypto.randomUUID()}`, client_name: '', client_phone: '', client_address: '', plate_category_id: null, worktop_category_id: null,
  worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600,
  price_date: '2026-10-01', ...overrides,
})
const COLUMNS = 'thick_banding_price, panel_gluing_price, thick_banding_m, panel_gluing_m2'

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  before = (await service().from('furniture_settings').select('thick_banding_price, panel_gluing_price').single()).data!
})

describe('36 mm edge banding and panel gluing', () => {
  test('start at the default prices, are copied into a project with no quantity, saved with their quantities and copied', async () => {
    expect(before).toEqual({ thick_banding_price: 8, panel_gluing_price: 45 })
    await service().from('furniture_settings').update({ thick_banding_price: 10, panel_gluing_price: 55 }).eq('id', true)
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    const read = async (q: string) => (await admin.from('quotes').select(COLUMNS).eq('id', q).single()).data
    expect(await read(id)).toEqual({ thick_banding_price: 10, panel_gluing_price: 55, thick_banding_m: 0, panel_gluing_m2: 0 })
    const own = { thick_banding_price: 12, panel_gluing_price: 60, thick_banding_m: 3.5, panel_gluing_m2: 1.2 }
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(own), p_items: [] })).error).toBeNull()
    expect(await read(id)).toEqual(own)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [] })).error).toBeNull()
    expect(await read(id)).toEqual(own)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ panel_gluing_m2: -1 }), p_items: [] })).error).not.toBeNull()
    expect(await read((await admin.rpc('copy_quote', { p_id: id })).data as string)).toEqual(own)
  })
})
