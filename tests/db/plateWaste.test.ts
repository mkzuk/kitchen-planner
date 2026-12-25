import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
let admin: SupabaseClient
let carpenter: SupabaseClient
let carpenterId: string

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: `Zapas ${crypto.randomUUID()}`, client_name: '', client_phone: '', client_address: '', plate_category_id: null, worktop_category_id: null,
  worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600,
  price_date: '2026-10-01', ...overrides,
})
const wasteOf = async (id: string) => Number((await service().from('quotes').select('plate_waste_pct').eq('id', id).single()).data!.plate_waste_pct)

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  const user = await createTestUser()
  await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  for (const permission of ['quotes.own', 'settings.own']) {
    await service().from('user_permissions').upsert({ user_id: user.id, permission, enabled: true }, { onConflict: 'user_id,permission' })
  }
  carpenterId = user.id
  carpenter = await signedInClient(user.email, user.password)
})

describe('plates priced per square metre', () => {
  test('a plate priced per sheet before is converted to its net price per m², history included', async () => {
    const board = (await service().from('plate_categories').select('id, price, sheet_length_mm, sheet_width_mm').eq('name', 'Płyta 18 mm (45 zł/m²)').single()).data!
    expect([Number(board.price), board.sheet_length_mm, board.sheet_width_mm]).toEqual([45, 2800, 2070])
    const history = (await service().from('plate_prices').select('price').eq('item_id', board.id)).data!
    expect(history.map((p) => Number(p.price))).toEqual([45])
    expect(Number((await service().rpc('plate_m2_price_on', { p_item: board.id, p_date: '2026-10-01' })).data)).toBe(45)
  })

  test('the price per m² does not depend on the sheet size', async () => {
    const { data } = await admin.from('plate_categories').insert({ name: unique('Płyta'), price: 45, vat_rate: 23 }).select('id').single()
    expect(Number((await admin.rpc('plate_m2_price_on', { p_item: data!.id, p_date: '2026-10-01' })).data)).toBe(45)
    expect((await admin.from('plate_categories').update({ sheet_length_mm: 2800, sheet_width_mm: 1300 }).eq('id', data!.id)).error).toBeNull()
    expect(Number((await admin.rpc('plate_m2_price_on', { p_item: data!.id, p_date: '2026-10-01' })).data)).toBe(45)
  })
})

describe('plate waste allowance', () => {
  test('defaults to 20 % in the shared settings and stays between 0 and 100', async () => {
    expect(Number((await service().from('furniture_settings').select('plate_waste_pct').single()).data!.plate_waste_pct)).toBe(20)
    expect((await service().from('furniture_settings').update({ plate_waste_pct: 101 }).eq('id', true)).error).not.toBeNull()
    expect((await service().from('furniture_settings').update({ plate_waste_pct: -1 }).eq('id', true)).error).not.toBeNull()
    expect((await carpenter.from('user_quote_defaults').upsert({ user_id: carpenterId, plate_waste_pct: 101 })).error).not.toBeNull()
  })

  test('is copied into a new project from the shared or own defaults, saved per project and copied with it', async () => {
    const { data: shared } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    expect(await wasteOf(shared)).toBe(20)
    expect((await carpenter.from('user_quote_defaults').upsert({ user_id: carpenterId, plate_waste_pct: 15 })).error).toBeNull()
    expect(await wasteOf((await carpenter.rpc('create_quote', { p_name: unique('Kuchnia') })).data)).toBe(15)
    const id = shared
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ plate_waste_pct: 12.5 }), p_items: [] })).error).toBeNull()
    expect(await wasteOf(id)).toBe(12.5)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [] })).error).toBeNull()
    expect(await wasteOf(id)).toBe(12.5)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ plate_waste_pct: 100.5 }), p_items: [] })).error).not.toBeNull()
    expect(await wasteOf((await admin.rpc('copy_quote', { p_id: id })).data as string)).toBe(12.5)
  })
})
