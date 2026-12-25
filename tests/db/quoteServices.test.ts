import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { QUOTE_COLUMNS } from '../../src/admin/quotes/api'
import { adminClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let milling: string
let bending: string
let withdrawn: string

const fields = {
  get name() {
    return unique('Usługi')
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
}

const row = (service_id: string, overrides: Record<string, unknown> = {}) => ({ service_id, quantity: 2, price: 150, vat_rate: 23, note: '', ...overrides })
const save = (client: SupabaseClient, id: string, services: unknown) => client.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [], p_custom: [], p_services: services })
const newQuote = async (client = admin) => (await client.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
const read = async (id: string) =>
  (await admin.from('quote_services').select('position, service_id, quantity, price, vat_rate, note').eq('quote_id', id).order('position')).data!.map((r) => ({
    ...r,
    quantity: Number(r.quantity),
    price: Number(r.price),
    vat_rate: Number(r.vat_rate),
  }))
const newService = async (extra: Record<string, unknown> = {}) =>
  (await service().from('services').insert({ name: unique('Usługa'), unit: 'szt', price: 150, vat_rate: 23, ...extra }).select('id').single()).data!.id as string

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  milling = await newService({ minutes_per_unit: 30 })
  bending = await newService({ unit: 'mb', price: 90, vat_rate: 8 })
  withdrawn = await newService({ is_active: false })
})

describe('extra services in a project', () => {
  test('a project stores its services in order with the pinned price and a trimmed note; copies keep them; the app select embeds them', async () => {
    const id = await newQuote()
    expect((await save(admin, id, [row(milling, { note: '  kratka  ' }), row(bending, { quantity: 1.5, price: 95.5, vat_rate: 8 })])).error).toBeNull()
    const expected = [
      { position: 1, service_id: milling, quantity: 2, price: 150, vat_rate: 23, note: 'kratka' },
      { position: 2, service_id: bending, quantity: 1.5, price: 95.5, vat_rate: 8, note: '' },
    ]
    expect(await read(id)).toEqual(expected)
    expect((await save(admin, id, [row(bending)])).error).toBeNull()
    expect((await read(id)).map((r) => r.service_id)).toEqual([bending])
    await save(admin, id, expected.map(({ position: _p, ...r }) => r))
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect(await read(copy)).toEqual(expected)
    const { data, error } = await admin.from('quotes').select(QUOTE_COLUMNS).eq('id', id).single()
    expect(error).toBeNull()
    expect((data as unknown as { quote_services: unknown[] }).quote_services).toHaveLength(2)
  })

  test('saving without services keeps working for older callers and clears them', async () => {
    const id = await newQuote()
    await save(admin, id, [row(milling)])
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [] })).error).toBeNull()
    expect(await read(id)).toEqual([])
  })

  test('invalid services are refused', async () => {
    const id = await newQuote()
    const trashed = await newService()
    await admin.from('services').delete().eq('id', trashed)
    const cases = [
      [row(crypto.randomUUID())],
      [row(trashed)],
      [row(withdrawn)],
      [row(milling), row(milling, { quantity: 1 })],
      [row(milling, { quantity: 0 })],
      [row(milling, { quantity: -1 })],
      [row(milling, { quantity: 10000 })],
      [row(milling, { quantity: null })],
      [row(milling, { price: -1 })],
      [row(milling, { price: 100000000 })],
      [row(milling, { price: null })],
      [row(milling, { vat_rate: 101 })],
      [row(milling, { vat_rate: null })],
      Array.from({ length: 51 }, () => row(milling)),
      { service_id: milling },
      ['x'],
    ]
    for (const c of cases) expect((await save(admin, id, c)).error?.code, JSON.stringify(c).slice(0, 120)).toBe('23514')
    expect(await read(id)).toEqual([])
  })

  test('a withdrawn service stays on the project that already has it but cannot be added to another', async () => {
    const id = await newQuote()
    const later = await newService()
    await save(admin, id, [row(later)])
    await service().from('services').update({ is_active: false }).eq('id', later)
    expect((await save(admin, id, [row(later, { quantity: 3 })])).error).toBeNull()
    expect((await save(admin, await newQuote(), [row(later)])).error?.code).toBe('23514')
  })

  test('a service used by a project cannot be deleted, and other carpenters do not see the rows', async () => {
    const used = await newService()
    const id = await newQuote()
    await save(admin, id, [row(used)])
    const { error } = await admin.from('services').delete().eq('id', used)
    expect(error?.code).toBe('23503')
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    await service().from('user_permissions').insert({ user_id: user.id, permission: 'quotes.view_all', enabled: false })
    const carpenter = await signedInClient(user.email, user.password)
    expect((await carpenter.from('quote_services').select('service_id').eq('quote_id', id)).data).toEqual([])
    expect((await carpenter.from('quote_services').insert({ quote_id: id, position: 9, service_id: used, quantity: 1, price: 1, vat_rate: 23 })).error).not.toBeNull()
  })

  test('without quotes.extra_services a carpenter keeps the services as they are and may only change their notes and order', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const grant = (permission: string, enabled: boolean) =>
      service().from('user_permissions').upsert({ user_id: user.id, permission, enabled }, { onConflict: 'user_id,permission' })
    await grant('quotes.own', true)
    await grant('quotes.extra_services', true)
    const carpenter = await signedInClient(user.email, user.password)
    expect(((await carpenter.rpc('my_permissions')).data as string[])).toContain('quotes.extra_services')
    const id = await newQuote(carpenter)
    const saved = [row(milling), row(bending, { quantity: 1.5, price: 90, vat_rate: 8 })]
    expect((await save(carpenter, id, saved)).error).toBeNull()
    expect((await save(carpenter, id, [row(milling, { price: 120 }), saved[1]])).error).toBeNull()
    expect((await save(carpenter, id, saved)).error).toBeNull()
    await grant('quotes.extra_services', false)
    expect((await save(carpenter, id, saved)).error).toBeNull()
    expect((await save(carpenter, id, [{ ...saved[1], note: 'od lewej' }, saved[0]])).error).toBeNull()
    for (const changed of [
      [...saved, row(await newService())],
      [saved[0]],
      [],
      [row(milling, { price: 120 }), saved[1]],
      [row(milling, { quantity: 3 }), saved[1]],
      [row(milling, { vat_rate: 8 }), saved[1]],
    ]) {
      expect((await save(carpenter, id, changed)).error?.code, JSON.stringify(changed)).toBe('42501')
    }
    expect((await read(id)).map((r) => [r.service_id, r.note])).toEqual([[bending, 'od lewej'], [milling, '']])
  })

  test('the permission is off for carpenters by default and named in my_permissions for admins', async () => {
    const { data } = await service().from('role_permissions').select('enabled').eq('permission', 'quotes.extra_services').single()
    expect(data!.enabled).toBe(false)
    expect(((await admin.rpc('my_permissions')).data as string[])).toContain('quotes.extra_services')
  })
})
