import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
const COLUMNS = 'architect_commission_pct, factory_discount_pct, installation_pct, customer_service_pct'
let admin: SupabaseClient
let before: Record<string, number>

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: unique('Ceny'), client_name: '', client_phone: '', client_address: '', plate_category_id: null, worktop_category_id: null,
  worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600, price_date: '2026-10-01', ...overrides,
})

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  before = (await service().from('furniture_settings').select(COLUMNS).single()).data!
})

describe('derived prices', () => {
  test('start at the default percentages, are copied into a project, the commission is saved and copied', async () => {
    expect(before).toEqual({ architect_commission_pct: 0, factory_discount_pct: 30, installation_pct: 10, customer_service_pct: 15 })
    await service().from('furniture_settings').update({ architect_commission_pct: 5, factory_discount_pct: 25 }).eq('id', true)
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    const read = async (q: string) => (await admin.from('quotes').select(COLUMNS).eq('id', q).single()).data
    expect(await read(id)).toEqual({ architect_commission_pct: 5, factory_discount_pct: 25, installation_pct: 10, customer_service_pct: 15 })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ architect_commission_pct: 10 }), p_items: [] })).error).toBeNull()
    expect((await read(id))!.architect_commission_pct).toBe(10)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [] })).error).toBeNull()
    expect((await read(id))!.architect_commission_pct).toBe(10)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ architect_commission_pct: 101 }), p_items: [] })).error).not.toBeNull()
    expect(await read((await admin.rpc('copy_quote', { p_id: id })).data as string)).toEqual({ architect_commission_pct: 10, factory_discount_pct: 25, installation_pct: 10, customer_service_pct: 15 })
  })

  test('changing the commission needs the margin and discount permission', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    await service().from('user_permissions').insert([
      { user_id: user.id, permission: 'quotes.own', enabled: true },
      { user_id: user.id, permission: 'quotes.margin_discount', enabled: false },
    ])
    const carpenter = await signedInClient(user.email, user.password)
    const { data: id } = await carpenter.rpc('create_quote', { p_name: unique('Kuchnia') })
    const q = (await carpenter.from('quotes').select('coefficient, architect_commission_pct').eq('id', id).single()).data!
    const same = { coefficient: Number(q.coefficient) }
    expect((await carpenter.rpc('save_quote', { p_id: id, p_fields: fields({ ...same, architect_commission_pct: Number(q.architect_commission_pct) + 1 }), p_items: [] })).error?.code).toBe('42501')
    expect((await carpenter.rpc('save_quote', { p_id: id, p_fields: fields(same), p_items: [] })).error).toBeNull()
  })
})
