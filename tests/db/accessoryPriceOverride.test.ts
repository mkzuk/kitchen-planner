import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, newAccessory, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let hinge: string

const fields = (accessory_prices?: unknown) => ({
  name: unique('Ceny'),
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
  ...(accessory_prices === undefined ? {} : { accessory_prices }),
})
const save = (client: SupabaseClient, id: string, f: Record<string, unknown>) => client.rpc('save_quote', { p_id: id, p_fields: f, p_items: [] })
const newQuote = async (client = admin) => (await client.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
const prices = async (id: string) => (await admin.from('quotes').select('accessory_prices').eq('id', id).single()).data!.accessory_prices

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  hinge = await newAccessory('hinge', { price: 12 })
})

describe('accessory prices set in a project', () => {
  test('a project stores its own accessory prices; older callers keep them and copies take them along', async () => {
    const id = await newQuote()
    expect(await prices(id)).toEqual({})
    expect((await save(admin, id, fields({ [hinge]: 9.5 }))).error).toBeNull()
    expect(await prices(id)).toEqual({ [hinge]: 9.5 })
    expect((await save(admin, id, fields())).error).toBeNull()
    expect(await prices(id)).toEqual({ [hinge]: 9.5 })
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect(await prices(copy)).toEqual({ [hinge]: 9.5 })
    expect((await save(admin, id, fields({}))).error).toBeNull()
    expect(await prices(id)).toEqual({})
  })

  test('invalid accessory prices are refused', async () => {
    const id = await newQuote()
    for (const bad of [[], { [hinge]: -1 }, { [hinge]: 'x' }, { [hinge]: 100000000 }]) {
      expect((await save(admin, id, fields(bad))).error, JSON.stringify(bad)).not.toBeNull()
    }
    expect(await prices(id)).toEqual({})
  })

  test('keys that are not uuids or point at missing or trashed accessories are dropped instead of refusing the save', async () => {
    const id = await newQuote()
    const trashed = await newAccessory('hinge', { price: 3 })
    expect((await save(admin, id, fields({ [hinge]: 9.5, [trashed]: 4 }))).error).toBeNull()
    expect((await service().from('accessories').update({ deleted_at: new Date().toISOString() }).eq('id', trashed)).error).toBeNull()
    expect((await save(admin, id, fields({ [hinge]: 9.5, [trashed]: 4, [crypto.randomUUID()]: 5, nie: 5 }))).error).toBeNull()
    expect(await prices(id)).toEqual({ [hinge]: 9.5 })
  })

  test('only quotes.override_accessory_price adds, changes or removes project prices; stale keys are dropped for everyone', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const grant = (permission: string, enabled: boolean) =>
      service().from('user_permissions').upsert({ user_id: user.id, permission, enabled }, { onConflict: 'user_id,permission' })
    await grant('quotes.own', true)
    await grant('quotes.margin_discount', true)
    await grant('quotes.override_accessory_price', false)
    const carpenter = await signedInClient(user.email, user.password)
    const id = await newQuote(carpenter)
    const trashed = await newAccessory('hinge', { price: 3 })
    expect((await save(carpenter, id, fields({ [hinge]: 5 }))).error?.code).toBe('42501')
    await grant('quotes.override_accessory_price', true)
    expect((await save(carpenter, id, fields({ [hinge]: 5, [trashed]: 4 }))).error).toBeNull()
    await grant('quotes.override_accessory_price', false)
    expect((await save(carpenter, id, fields({ [hinge]: 5, [trashed]: 4 }))).error).toBeNull()
    expect((await save(carpenter, id, fields())).error).toBeNull()
    expect((await save(carpenter, id, fields({ [hinge]: 6 }))).error?.code).toBe('42501')
    const latch = await newAccessory('hinge', { price: 2 })
    expect((await save(carpenter, id, fields({ [hinge]: 5, [latch]: 1 }))).error?.code).toBe('42501')
    expect(await prices(id)).toEqual({ [hinge]: 5, [trashed]: 4 })
    expect((await save(carpenter, id, fields({ [crypto.randomUUID()]: 7 }))).error).toBeNull()
    expect(await prices(id)).toEqual({ [hinge]: 5, [trashed]: 4 })
    expect((await service().from('accessories').update({ deleted_at: new Date().toISOString() }).eq('id', trashed)).error).toBeNull()
    expect((await save(carpenter, id, fields({ [hinge]: 5, [trashed]: 4 }))).error).toBeNull()
    expect(await prices(id)).toEqual({ [hinge]: 5 })
    await grant('quotes.override_accessory_price', true)
    expect((await save(carpenter, id, fields({}))).error).toBeNull()
    expect(await prices(id)).toEqual({})
  })
})
