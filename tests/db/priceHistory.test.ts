import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { accessoryTypeId, adminClient, createTestUser, ensureSharedDefaults, newAccessory, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })
const shift = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

let admin: SupabaseClient

const KINDS = [
  { table: 'accessories', prices: 'accessory_prices', edit: 'accessories.edit' },
  { table: 'plate_categories', prices: 'plate_prices', edit: 'settings.edit' },
  { table: 'worktop_categories', prices: 'worktop_prices', edit: 'settings.edit' },
] as const

const setDefault = (permission: string, enabled: boolean) =>
  service().from('role_permissions').upsert({ permission, enabled }, { onConflict: 'permission' })

async function newItem(table: string, price = 100) {
  const type = table === 'accessories' ? { type_id: await accessoryTypeId('hinge') } : {}
  const { data, error } = await admin.from(table).insert({ name: unique('Pozycja'), price, vat_rate: 23, ...type }).select('id').single()
  if (error) throw error
  return data.id as string
}

const current = async (table: string, id: string) =>
  Number((await admin.from(table).select('price:current_price').eq('id', id).single()).data!.price)

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

beforeEach(async () => {
  await setDefault('settings.view', true)
  await setDefault('settings.edit', false)
  await setDefault('accessories.edit', false)
})

describe.each(KINDS)('price history of $table', ({ table, prices, edit }) => {
  test('a new item starts with its price valid from the beginning', async () => {
    const id = await newItem(table, 120)
    expect((await admin.from(prices).select('price, valid_from, is_active').eq('item_id', id)).data).toEqual([
      { price: 120, valid_from: '2000-01-01', is_active: true },
    ])
    expect(await current(table, id)).toBe(120)
  })

  test('today’s price follows the latest active entry not in the future', async () => {
    const id = await newItem(table, 100)
    expect((await admin.from(prices).insert({ item_id: id, price: 110, valid_from: shift(-10) })).error).toBeNull()
    expect((await admin.from(prices).insert({ item_id: id, price: 150, valid_from: shift(30) })).error).toBeNull()
    expect(await current(table, id)).toBe(110)
    const { data: entry } = await admin.from(prices).select('id').eq('item_id', id).eq('price', 110).single()
    expect((await admin.from(prices).update({ is_active: false }).eq('id', entry!.id)).error).toBeNull()
    expect(await current(table, id)).toBe(100)
    expect((await admin.from(prices).update({ is_active: true }).eq('id', entry!.id)).error).toBeNull()
    expect(await current(table, id)).toBe(110)
  })

  test('an item never loses its price for today, even when a later price is planned', async () => {
    const id = await newItem(table, 100)
    await admin.from(prices).insert({ item_id: id, price: 120, valid_from: shift(60) })
    const { data: first } = await admin.from(prices).select('id').eq('item_id', id).eq('price', 100).single()
    expect((await admin.from(prices).update({ is_active: false }).eq('id', first!.id)).error?.code).toBe('23514')
    expect(await current(table, id)).toBe(100)
  })

  test('the inserted row already carries its price', async () => {
    const type = table === 'accessories' ? { type_id: await accessoryTypeId('hinge') } : {}
    const { data } = await admin.from(table).insert({ name: unique('Pozycja'), price: 77, vat_rate: 23, ...type }).select('price').single()
    expect(Number(data!.price)).toBe(77)
  })

  test('a new price on a day that already has one replaces it; the last price cannot be cancelled', async () => {
    const id = await newItem(table, 100)
    expect((await admin.from(prices).insert({ item_id: id, price: 90, valid_from: '2000-01-01' })).error).toBeNull()
    expect(await current(table, id)).toBe(90)
    const rows = (await admin.from(prices).select('price, is_active').eq('item_id', id).order('price')).data
    expect(rows).toEqual([
      { price: 90, is_active: true },
      { price: 100, is_active: false },
    ])
    const { data: only } = await admin.from(prices).select('id').eq('item_id', id).eq('is_active', true).single()
    expect((await admin.from(prices).update({ is_active: false }).eq('id', only!.id)).error?.code).toBe('23514')
  })

  test('prices change only through history entries, and entries are never deleted', async () => {
    const id = await newItem(table)
    expect((await admin.from(table).update({ price: 1 }).eq('id', id)).error).not.toBeNull()
    expect((await admin.from(table).update({ name: unique('Nowa nazwa') }).eq('id', id)).error).toBeNull()
    const { data: entry } = await admin.from(prices).select('id').eq('item_id', id).single()
    await admin.from(prices).delete().eq('id', entry!.id)
    expect((await admin.from(prices).select('id').eq('item_id', id)).data).toHaveLength(1)
    expect((await admin.from(prices).update({ price: 1 }).eq('id', entry!.id)).error).not.toBeNull()
  })

  test('carpenters read prices with settings.view and add them only with edit permission', async () => {
    const id = await newItem(table)
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const carpenter = await signedInClient(user.email, user.password)
    expect((await carpenter.from(prices).select('id').eq('item_id', id)).data).toHaveLength(1)
    expect((await carpenter.from(prices).insert({ item_id: id, price: 5, valid_from: today() })).error).not.toBeNull()
    await setDefault(edit, true)
    expect((await carpenter.from(prices).insert({ item_id: id, price: 5, valid_from: today() })).error).toBeNull()
  })
})

describe('archived quotes keep their prices', () => {
  test('archiving freezes the prices of the price date; later back-dated changes do not touch them', async () => {
    const hinge = (await service().from('accessories').insert({ type_id: await accessoryTypeId('hinge'), name: unique('Zawias'), price: 10, vat_rate: 23 }).select('id').single()).data!.id
    const runner = (await service().from('accessories').insert({ type_id: await accessoryTypeId('hinge'), name: unique('Prowadnica'), price: 100, vat_rate: 23 }).select('id').single()).data!.id
    const drawer = (await service().from('drawers').insert({ name: unique('Szuflada'), back_height_mm: 84 }).select('id').single()).data!.id
    await service().from('drawer_accessories').insert({ drawer_id: drawer, accessory_id: runner, quantity: 1 })
    const plate = (await service().from('plate_categories').insert({ name: unique('Płyta'), price: 80, vat_rate: 23 }).select('id').single()).data!.id
    const legs = await newAccessory('legs')
    const { data: cabinet } = await service().rpc('create_cabinet', {
      p_name: unique('Szafka'),
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 510,
      p_sections: [{ kind: 'drawer', drawer_id: drawer }, { kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', drawer_id: drawer }] }],
      p_accessories: [{ accessory_id: hinge, quantity: 2 }, { accessory_id: legs, quantity: 4 }],
    })
    await service().from('accessory_prices').insert({ item_id: hinge, price: 15, valid_from: '2025-01-01' })
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    const fields = {
      name: `Archiwum cen ${crypto.randomUUID()}`, client_name: '', client_phone: '', client_address: '', plate_category_id: plate, worktop_category_id: null,
      worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600,
      price_date: '2025-06-01',
    }
    await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [{ cabinet_id: cabinet, wall: null, offset_mm: null }] })
    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    const frozen = { accessories: { [hinge]: 15, [runner]: 100, [legs]: 1 }, plate: 80, worktop: null, plates: { [plate]: 80 }, finishes: {}, offer_fronts: {} }
    expect((await admin.from('quotes').select('frozen_prices').eq('id', id).single()).data).toEqual({ frozen_prices: frozen })
    await service().from('accessory_prices').insert({ item_id: hinge, price: 99, valid_from: '2025-03-01' })
    expect((await admin.from('quotes').select('frozen_prices').eq('id', id).single()).data).toEqual({ frozen_prices: frozen })
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect((await admin.from('quotes').select('frozen_prices').eq('id', copy).single()).data).toEqual({ frozen_prices: null })
  })
})

describe('quote price date', () => {
  test('defaults to today, is saved with the quote and resets to today on copy', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    expect((await admin.from('quotes').select('price_date').eq('id', id).single()).data).toEqual({ price_date: today() })
    const fields = {
      name: `Z datą ${crypto.randomUUID()}`,
      client_name: '',
      client_phone: '',
      client_address: '',
      plate_category_id: null,
      worktop_category_id: null,
      worktop_m: 0,
      coefficient: 2,
      lower_height_mm: 720,
      upper_height_mm: 720,
      room_width_mm: 3600,
      room_length_mm: 3000,
      room_height_mm: 2600,
      price_date: '2024-03-15',
    }
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [] })).error).toBeNull()
    expect((await admin.from('quotes').select('price_date').eq('id', id).single()).data).toEqual({ price_date: '2024-03-15' })
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect((await admin.from('quotes').select('price_date').eq('id', copy).single()).data).toEqual({ price_date: today() })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: { ...fields, price_date: '1999-12-31' }, p_items: [] })).error?.code).toBe('23514')
  })
})
