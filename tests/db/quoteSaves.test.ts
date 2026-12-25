import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let adminEmail: string

const fields = {
  get name() {
    return `Historia ${crypto.randomUUID()}`
  },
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
}

const history = async (client: SupabaseClient, id: string) =>
  (await client.from('quote_saves').select('saved_by_email, saved_at').eq('quote_id', id).order('saved_at')).data

beforeAll(async () => {
  await ensureSharedDefaults()
  adminEmail = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), adminEmail, 'Haslo-123456')
  admin = await signedInClient(adminEmail, 'Haslo-123456')
})

describe('quote save history', () => {
  test('every save records who saved and when; a copy starts its own history', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    expect(await history(admin, id)).toEqual([])
    const before = Date.now()
    await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [] })
    await admin.rpc('save_quote', { p_id: id, p_fields: { ...fields, name: `Druga ${crypto.randomUUID()}` }, p_items: [] })
    const saves = await history(admin, id)
    expect(saves!.map((s) => s.saved_by_email)).toEqual([adminEmail, adminEmail])
    expect(new Date(saves![0].saved_at).getTime()).toBeGreaterThanOrEqual(before - 5000)
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect(await history(admin, copy)).toEqual([])
  })

  test('the history is written only by saving and read by those who see the quote', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    await service().from('user_permissions').insert({ user_id: user.id, permission: 'quotes.view_all', enabled: false })
    const carpenter = await signedInClient(user.email, user.password)
    const { data: own } = await carpenter.rpc('create_quote', { p_name: unique('Stolarza') })
    const { coefficient } = (await carpenter.from('quotes').select('coefficient').eq('id', own).single()).data!
    expect((await carpenter.rpc('save_quote', { p_id: own, p_fields: { ...fields, coefficient: Number(coefficient) }, p_items: [] })).error).toBeNull()
    expect((await history(carpenter, own))!.map((s) => s.saved_by_email)).toEqual([user.email])
    expect((await carpenter.from('quote_saves').insert({ quote_id: own, saved_by_email: 'fake@example.com' })).error).not.toBeNull()
    const { data: adminQuote } = await admin.rpc('create_quote', { p_name: unique('Admina') })
    await admin.rpc('save_quote', { p_id: adminQuote, p_fields: fields, p_items: [] })
    expect(await history(carpenter, adminQuote)).toEqual([])
  })
})
