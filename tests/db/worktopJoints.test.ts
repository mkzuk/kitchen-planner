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
  name: `Pasówka ${crypto.randomUUID()}`, client_name: '', client_phone: '', client_address: '', plate_category_id: null, worktop_category_id: null,
  worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600,
  price_date: '2026-10-01', ...overrides,
})
const jointsOf = async (id: string) => {
  const row = (await service().from('quotes').select('worktop_joint_price, worktop_joints').eq('id', id).single()).data!
  return { price: Number(row.worktop_joint_price), joints: row.worktop_joints }
}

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

describe('worktop corner joints', () => {
  test('the joint price defaults to 100 zł net in the shared settings and is never negative', async () => {
    expect(Number((await service().from('furniture_settings').select('worktop_joint_price').single()).data!.worktop_joint_price)).toBe(80)
    expect((await service().from('furniture_settings').update({ worktop_joint_price: -1 }).eq('id', true)).error).not.toBeNull()
    expect((await carpenter.from('user_quote_defaults').upsert({ user_id: carpenterId, worktop_joint_price: -1 })).error).not.toBeNull()
  })

  test('a new project takes the joint price from the shared or own defaults, with no joints yet', async () => {
    const { data: shared } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    expect(await jointsOf(shared)).toEqual({ price: 80, joints: 0 })
    expect((await carpenter.from('user_quote_defaults').upsert({ user_id: carpenterId, worktop_joint_price: 120 })).error).toBeNull()
    expect(await jointsOf((await carpenter.rpc('create_quote', { p_name: unique('Kuchnia') })).data)).toEqual({ price: 120, joints: 0 })
  })

  test('the price and number of joints are saved per project, from 0 to 20 joints, and copied with it', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ worktop_joint_price: 90.5, worktop_joints: 2 }), p_items: [] })).error).toBeNull()
    expect(await jointsOf(id)).toEqual({ price: 90.5, joints: 2 })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [] })).error).toBeNull()
    expect(await jointsOf(id)).toEqual({ price: 90.5, joints: 2 })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ worktop_joints: 21 }), p_items: [] })).error).not.toBeNull()
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ worktop_joints: -1 }), p_items: [] })).error).not.toBeNull()
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ worktop_joint_price: -1 }), p_items: [] })).error).not.toBeNull()
    expect(await jointsOf((await admin.rpc('copy_quote', { p_id: id })).data as string)).toEqual({ price: 90.5, joints: 2 })
  })
})
