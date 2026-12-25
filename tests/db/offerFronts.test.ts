import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient

const newFront = async (price: number, fields: Record<string, unknown> = {}) =>
  (await service().from('offer_fronts').insert({ name: unique('Front'), price, vat_rate: 23, ...fields }).select('id').single()).data!.id as string

const fields = (offer: Record<string, unknown> = {}) => ({
  name: unique('Oferta'),
  client_name: '',
  client_phone: '',
  client_address: '',
  plate_category_id: null,
  worktop_category_id: null,
  worktop_m: 0,
  coefficient: 2,
  lower_height_mm: 720,
  upper_height_mm: 720,
  room_width_mm: 4000,
  room_length_mm: 3000,
  room_height_mm: 2600,
  price_date: '2026-10-01',
  island_x_mm: null,
  island_y_mm: null,
  island_rotation: 0,
  ...offer,
})
const save = (id: string, f: Record<string, unknown>) => admin.rpc('save_quote', { p_id: id, p_fields: f, p_items: [] })
const newQuote = async () => (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
const offer = async (id: string) => (await admin.from('quotes').select('offer_mode, offer_front_id, offer_group_fronts').eq('id', id).single()).data

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('front price list for client offers', () => {
  test('the price list starts with the front types of the demo price list and keeps a price history', async () => {
    const seeded = (await admin.from('offer_fronts').select('name, price:current_price').in('name', ['Akryl mat', 'Laminat EGGER', 'Lakier mat MDF frezowany'])).data!
    expect(seeded.map((f) => [f.name, Number(f.price)]).sort()).toEqual([['Akryl mat', 2100], ['Lakier mat MDF frezowany', 1700], ['Laminat EGGER', 1500]])
    const id = await newFront(1000)
    await service().from('offer_front_prices').insert({ item_id: id, price: 1100, valid_from: '2026-01-01' })
    expect(Number((await admin.rpc('offer_front_prices_on', { p_item: id, p_date: '2025-06-01' })).data)).toBe(1000)
    expect(Number((await admin.rpc('offer_front_prices_on', { p_item: id, p_date: '2026-06-01' })).data)).toBe(1100)
  })

  test('carpenters read the price list and only settings.edit changes it', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    await service().from('user_permissions').insert([{ user_id: user.id, permission: 'settings.view', enabled: true }, { user_id: user.id, permission: 'settings.edit', enabled: false }])
    const carpenter = await signedInClient(user.email, user.password)
    expect((await carpenter.from('offer_fronts').select('id').eq('name', 'Akryl mat')).data).toHaveLength(1)
    expect((await carpenter.from('offer_fronts').insert({ name: unique('Front'), price: 1, vat_rate: 23 })).error).not.toBeNull()
  })

  test('a project keeps its offer method and front types; copies keep them and withdrawal freezes their prices', async () => {
    const [lower, upper] = [await newFront(2400), await newFront(1800)]
    const id = await newQuote()
    expect(await offer(id)).toEqual({ offer_mode: 'cost', offer_front_id: null, offer_group_fronts: {} })
    expect((await save(id, fields({ offer_mode: 'fronts', offer_front_id: lower, offer_group_fronts: { upper } })))).toMatchObject({ error: null })
    expect(await offer(id)).toEqual({ offer_mode: 'fronts', offer_front_id: lower, offer_group_fronts: { upper } })
    expect((await save(id, fields())).error).toBeNull()
    expect(await offer(id)).toEqual({ offer_mode: 'fronts', offer_front_id: lower, offer_group_fronts: { upper } })
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect(await offer(copy)).toEqual({ offer_mode: 'fronts', offer_front_id: lower, offer_group_fronts: { upper } })
    expect((await admin.from('offer_fronts').delete().eq('id', lower)).error?.code).toBe('23503')
    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    const { data } = await admin.from('quotes').select('frozen_prices').eq('id', id).single()
    expect(data!.frozen_prices.offer_fronts).toEqual({ [lower]: 2400, [upper]: 1800 })
  })

  test('invalid offer settings are refused', async () => {
    const front = await newFront(1500)
    const withdrawn = await newFront(1500, { is_active: false })
    const id = await newQuote()
    for (const bad of [
      { offer_mode: 'm2' },
      { offer_front_id: crypto.randomUUID() },
      { offer_front_id: withdrawn },
      { offer_group_fronts: { side: front } },
      { offer_group_fronts: { lower: crypto.randomUUID() } },
      { offer_group_fronts: [] },
    ]) {
      expect((await save(id, fields(bad))).error, JSON.stringify(bad)).not.toBeNull()
    }
    expect(await offer(id)).toEqual({ offer_mode: 'cost', offer_front_id: null, offer_group_fronts: {} })
  })
})
