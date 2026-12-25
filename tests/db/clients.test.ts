import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
let admin: SupabaseClient

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: unique('Kuchnia'), client_name: 'Jan Kowalski', client_phone: '600 100 200', client_address: 'ul. Długa 1', client_email: 'jan@example.com',
  plate_category_id: null, worktop_category_id: null, worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720,
  room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600, price_date: '2026-10-01', ...overrides,
})
const newQuote = async (client: SupabaseClient = admin) => (await client.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
const quoteClient = async (id: string) => (await admin.from('quotes').select('client_id, client_name, client_phone').eq('id', id).single()).data!

async function carpenter() {
  const user = await createTestUser()
  await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  await service().from('user_permissions').insert([
    { user_id: user.id, permission: 'quotes.view_all', enabled: false },
    { user_id: user.id, permission: 'quotes.own', enabled: true },
  ])
  return { id: user.id, client: await signedInClient(user.email, user.password) }
}

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('clients', () => {
  test('a project can save its client to the database and then points at it; edits in the project update the client', async () => {
    const id = await newQuote()
    const name = unique('Jan')
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ client_name: name, save_client: true }), p_items: [] })).error).toBeNull()
    const linked = await quoteClient(id)
    expect(linked.client_id).not.toBeNull()
    expect((await admin.from('clients').select('name, phone, email, address').eq('id', linked.client_id).single()).data).toEqual({ name, phone: '600 100 200', email: 'jan@example.com', address: 'ul. Długa 1' })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ client_id: linked.client_id, client_name: name, client_phone: '600 999 999' }), p_items: [] })).error).toBeNull()
    expect((await admin.from('clients').select('phone').eq('id', linked.client_id).single()).data).toEqual({ phone: '600 999 999' })
    expect((await admin.from('clients').select('id').eq('name', name)).data).toHaveLength(1)
    const { client_id: _omitted, ...older } = fields({ client_name: name })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: older, p_items: [] })).error).toBeNull()
    expect((await quoteClient(id)).client_id).toBe(linked.client_id)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ client_id: null, client_name: name }), p_items: [] })).error).toBeNull()
    expect((await quoteClient(id)).client_id).toBeNull()
  })

  test('changing a client updates every project that points at it; a copy points at it too; only a client without projects can be deleted', async () => {
    const { data: client } = await admin.from('clients').insert({ name: unique('Anna'), phone: '500' }).select('id, name').single()
    const [a, b] = [await newQuote(), await newQuote()]
    for (const q of [a, b]) await admin.rpc('save_quote', { p_id: q, p_fields: fields({ client_id: client!.id, client_name: client!.name, client_phone: '500' }), p_items: [] })
    expect((await admin.from('clients').update({ phone: '501' }).eq('id', client!.id)).error).toBeNull()
    expect((await quoteClient(a)).client_phone).toBe('501')
    expect((await quoteClient(b)).client_phone).toBe('501')
    const copy = (await admin.rpc('copy_quote', { p_id: a })).data as string
    expect((await quoteClient(copy)).client_id).toBe(client!.id)
    expect((await admin.from('clients').delete().eq('id', client!.id)).error?.code).toBe('23503')
    expect((await quoteClient(a)).client_id).toBe(client!.id)
    const { data: lonely } = await admin.from('clients').insert({ name: unique('Bez projektów') }).select('id').single()
    expect((await admin.from('clients').delete().eq('id', lonely!.id)).error).toBeNull()
  })

  test('an admin sees every client; a carpenter sees the clients they added and those of their projects, and can link only those', async () => {
    const { data: adminOnly } = await admin.from('clients').insert({ name: unique('Admina') }).select('id').single()
    const { id: carpenterId, client: carpenterClient } = await carpenter()
    const { data: own, error } = await carpenterClient.from('clients').insert({ name: unique('Stolarza') }).select('id, created_by').single()
    expect(error).toBeNull()
    expect(own!.created_by).toBe(carpenterId)
    const visible = async () => ((await carpenterClient.from('clients').select('id').in('id', [adminOnly!.id, own!.id])).data ?? []).map((c) => c.id)
    expect(await visible()).toEqual([own!.id])
    const q = await newQuote(carpenterClient)
    const { coefficient } = (await carpenterClient.from('quotes').select('coefficient').eq('id', q).single()).data!
    expect((await carpenterClient.rpc('save_quote', { p_id: q, p_fields: fields({ client_id: adminOnly!.id, coefficient: Number(coefficient) }), p_items: [] })).error?.code).toBe('23514')
    expect((await admin.from('clients').select('id').eq('id', own!.id)).data).toHaveLength(1)
  })
})
