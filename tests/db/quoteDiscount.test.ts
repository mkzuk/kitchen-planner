import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: `Rabat ${crypto.randomUUID()}`,
  client_name: '',
  client_phone: '',
  client_address: '',
  plate_category_id: null,
  worktop_category_id: null,
  worktop_m: 0,
  coefficient: 2,
  discount_pct: 0,
  lower_height_mm: 720,
  upper_height_mm: 720,
  room_width_mm: 4000,
  room_length_mm: 3000,
  room_height_mm: 2600,
  price_date: '2026-10-01',
  island_x_mm: null,
  island_y_mm: null,
  island_rotation: 0,
  ...overrides,
})

const discount = async (client: SupabaseClient, id: string) =>
  Number((await client.from('quotes').select('discount_pct').eq('id', id).single()).data!.discount_pct)

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('quote discount', () => {
  test('starts at 0, is saved in 0–99.99 %, and copies keep it', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    expect(await discount(admin, id)).toBe(0)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ discount_pct: 10 }), p_items: [] })).error).toBeNull()
    expect(await discount(admin, id)).toBe(10)
    for (const bad of [-1, 100, 150]) {
      expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ discount_pct: bad }), p_items: [] })).error, String(bad)).not.toBeNull()
    }
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: { ...fields(), discount_pct: undefined }, p_items: [] })).error).toBeNull()
    expect(await discount(admin, id)).toBe(0)
    await admin.rpc('save_quote', { p_id: id, p_fields: fields({ discount_pct: 7.5 }), p_items: [] })
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect(await discount(admin, copy)).toBe(7.5)
  })

  test('without the margin and discount permission the coefficient and discount stay as they are', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    await service().from('user_permissions').insert({ user_id: user.id, permission: 'quotes.margin_discount', enabled: false })
    await service().from('user_permissions').insert({ user_id: user.id, permission: 'quotes.own', enabled: true })
    const carpenter = await signedInClient(user.email, user.password)
    const { data: id } = await carpenter.rpc('create_quote', { p_name: unique('Stolarza') })
    const { data: start } = await carpenter.from('quotes').select('coefficient').eq('id', id).single()
    const same = { coefficient: Number(start!.coefficient), discount_pct: 0 }
    expect((await carpenter.rpc('save_quote', { p_id: id, p_fields: fields({ ...same, name: `Zmieniona nazwa ${crypto.randomUUID()}` }), p_items: [] })).error).toBeNull()
    expect((await carpenter.rpc('save_quote', { p_id: id, p_fields: fields({ ...same, discount_pct: 5 }), p_items: [] })).error?.code).toBe('42501')
    expect((await carpenter.rpc('save_quote', { p_id: id, p_fields: fields({ ...same, coefficient: same.coefficient + 1 }), p_items: [] })).error?.code).toBe('42501')
    expect(await discount(carpenter, id)).toBe(0)
  })
})
