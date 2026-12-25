import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient

const newService = async (fields: Record<string, unknown> = {}) => {
  const { data, error } = await service()
    .from('services')
    .insert({ name: unique('Frezowanie'), unit: 'szt', price: 150, vat_rate: 23, ...fields })
    .select('id')
    .single()
  if (error) throw error
  return data.id as string
}

async function carpenterWith(granted: Record<string, boolean>) {
  const user = await createTestUser()
  await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  const all = ['settings.view', 'settings.edit', 'quotes.own', 'services.edit']
  const { error } = await service()
    .from('user_permissions')
    .insert(all.map((permission) => ({ user_id: user.id, permission, enabled: granted[permission] ?? false })))
  if (error) throw error
  return signedInClient(user.email, user.password)
}

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('extra services dictionary', () => {
  test('a service has a description, a unit and minutes per unit with sensible defaults', async () => {
    const name = unique('Gięty element')
    expect((await admin.from('services').insert({ name, unit: 'mb', price: 120, vat_rate: 8 })).error).toBeNull()
    const { data } = await admin.from('services').select('name, description, unit, minutes_per_unit, is_active, price:current_price').eq('name', name).single()
    expect({ ...data, price: Number(data!.price) }).toEqual({ name, description: '', unit: 'mb', minutes_per_unit: 0, is_active: true, price: 120 })
    for (const bad of [{ unit: 'kg' }, { minutes_per_unit: -1 }, { minutes_per_unit: 1441 }, { vat_rate: 101 }, { price: -1 }, { name: ' ' }]) {
      expect((await admin.from('services').insert({ name: unique('Zła'), unit: 'szt', price: 1, vat_rate: 23, ...bad })).error, JSON.stringify(bad)).not.toBeNull()
    }
  })

  test('names are unique regardless of case among live services', async () => {
    const name = unique('Frezowanie kratki')
    await newService({ name })
    expect((await admin.from('services').insert({ name: name.toUpperCase(), unit: 'szt', price: 1, vat_rate: 23 })).error?.code).toBe('23505')
  })

  test('the price keeps a history and a same-day price replaces the earlier one', async () => {
    const id = await newService({ price: 100 })
    expect((await admin.from('service_prices').insert({ item_id: id, price: 130, valid_from: '2026-01-01' })).error).toBeNull()
    expect((await admin.from('service_prices').insert({ item_id: id, price: 140, valid_from: '2026-01-01' })).error).toBeNull()
    expect(Number((await admin.rpc('service_prices_on', { p_item: id, p_date: '2025-06-01' })).data)).toBe(100)
    expect(Number((await admin.rpc('service_prices_on', { p_item: id, p_date: '2026-06-01' })).data)).toBe(140)
    const { data } = await admin.from('service_prices').select('price, is_active').eq('item_id', id).order('created_at')
    expect(data!.map((p) => [Number(p.price), p.is_active])).toEqual([[100, true], [130, false], [140, true]])
    const current = (await admin.from('service_prices').select('id').eq('item_id', id).eq('price', 140).single()).data!.id
    expect((await admin.from('service_prices').update({ is_active: false }).eq('item_id', id).eq('price', 100)).error).toBeNull()
    expect((await admin.from('service_prices').update({ is_active: false }).eq('id', current)).error?.code).toBe('23514')
  })

  test('settings.view or quotes.own reads the dictionary; only services.edit changes it', async () => {
    const id = await newService()
    const reads = async (client: SupabaseClient) => ((await client.from('services').select('id').eq('id', id)).data ?? []).length === 1
    const readsPrices = async (client: SupabaseClient) => ((await client.from('service_prices').select('id').eq('item_id', id)).data ?? []).length === 1

    const viewer = await carpenterWith({ 'settings.view': true })
    const owner = await carpenterWith({ 'quotes.own': true })
    const nobody = await carpenterWith({})
    const settingsEditor = await carpenterWith({ 'settings.view': true, 'settings.edit': true })
    const editor = await carpenterWith({ 'services.edit': true })
    for (const client of [viewer, owner, editor]) {
      expect(await reads(client)).toBe(true)
      expect(await readsPrices(client)).toBe(true)
    }
    expect(await reads(nobody)).toBe(false)

    for (const client of [viewer, settingsEditor]) {
      expect((await client.from('services').insert({ name: unique('Usługa'), unit: 'szt', price: 1, vat_rate: 23 })).error).not.toBeNull()
      expect((await client.from('services').update({ name: unique('Usługa') }).eq('id', id).select('id')).data ?? []).toEqual([])
      expect((await client.from('service_prices').insert({ item_id: id, price: 5, valid_from: '2026-02-01' })).error).not.toBeNull()
    }

    const name = unique('Usługa stolarza')
    const created = await editor.from('services').insert({ name, description: 'Opis', unit: 'godz', price: 80, vat_rate: 23, minutes_per_unit: 60 }).select('id').single()
    expect(created.error).toBeNull()
    expect((await editor.from('services').update({ description: 'Nowy opis', minutes_per_unit: 90, is_active: false }).eq('id', created.data!.id)).error).toBeNull()
    expect((await editor.from('services').update({ price: 1 }).eq('id', created.data!.id)).error?.code).toBe('42501')
    expect((await editor.from('service_prices').insert({ item_id: created.data!.id, price: 90, valid_from: '2026-02-01' })).error).toBeNull()
    expect((await editor.from('services').delete().eq('id', created.data!.id)).error).toBeNull()
    const trashed = (await service().from('services').select('deleted_at').eq('id', created.data!.id).single()).data!
    expect(trashed.deleted_at).not.toBeNull()
  })

  test('services.edit is a valid permission key, off for carpenters by default', async () => {
    expect((await service().from('role_permissions').upsert({ permission: 'services.edit', enabled: false }, { onConflict: 'permission' })).error).toBeNull()
    expect((await admin.rpc('my_permissions')).data).toContain('services.edit')
    const carpenter = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', carpenter.id)
    const client = await signedInClient(carpenter.email, carpenter.password)
    expect((await client.rpc('has_permission', { p: 'services.edit' })).data).toBe(false)
  })
})
