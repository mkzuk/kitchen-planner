import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, newAccessory, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let hinge: string
let runner: string
let withdrawn: string
let drawer: string
let plate: string
let otherPlate: string

const fields = {
  get name() {
    return `Niestandardowe ${crypto.randomUUID()}`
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

const custom = (overrides: Record<string, unknown> = {}) => ({
  name: 'Obudowa lodówki',
  accessories: [{ accessory_id: hinge, quantity: 4 }],
  drawers: [{ drawer_id: drawer, quantity: 2 }],
  panels: [
    { plate_category_id: plate, length_mm: 2100, width_mm: 560, quantity: 2 },
    { plate_category_id: otherPlate, length_mm: 600, width_mm: 560, quantity: 1 },
  ],
  ...overrides,
})

const save = async (client: SupabaseClient, id: string, customCabinets: unknown) =>
  client.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [], p_custom: customCabinets })

const newQuote = async (client = admin) => (await client.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string

const read = async (id: string) =>
  (
    await admin
      .from('quote_custom_cabinets')
      .select('position, name, quote_custom_accessories(accessory_id, quantity), quote_custom_drawers(drawer_id, quantity), quote_custom_panels(position, plate_category_id, length_mm, width_mm, quantity)')
      .eq('quote_id', id)
      .order('position')
      .order('position', { referencedTable: 'quote_custom_panels' })
  ).data

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  hinge = await newAccessory('hinge', { price: 12 })
  runner = await newAccessory('runner', { price: 100 })
  withdrawn = await newAccessory('hinge', { is_active: false })
  drawer = (await service().from('drawers').insert({ name: unique('Szuflada'), back_height_mm: 84 }).select('id').single()).data!.id
  await service().from('drawer_accessories').insert({ drawer_id: drawer, accessory_id: runner, quantity: 1 })
  plate = (await service().from('plate_categories').insert({ name: unique('Płyta'), price: 80, vat_rate: 23 }).select('id').single()).data!.id
  otherPlate = (await service().from('plate_categories').insert({ name: unique('Płyta'), price: 120, vat_rate: 23 }).select('id').single()).data!.id
})

describe('custom cabinets in quotes', () => {
  test('a quote stores named custom cabinets with accessories, drawers and panels; copies keep them', async () => {
    const id = await newQuote()
    expect((await save(admin, id, [custom(), custom({ name: 'Półka', accessories: [], drawers: [], panels: [] })])).error).toBeNull()
    const expected = [
      {
        position: 1,
        name: 'Obudowa lodówki',
        quote_custom_accessories: [{ accessory_id: hinge, quantity: 4 }],
        quote_custom_drawers: [{ drawer_id: drawer, quantity: 2 }],
        quote_custom_panels: [
          { position: 1, plate_category_id: plate, length_mm: 2100, width_mm: 560, quantity: 2 },
          { position: 2, plate_category_id: otherPlate, length_mm: 600, width_mm: 560, quantity: 1 },
        ],
      },
      { position: 2, name: 'Półka', quote_custom_accessories: [], quote_custom_drawers: [], quote_custom_panels: [] },
    ]
    expect(await read(id)).toEqual(expected)
    expect((await save(admin, id, [custom({ name: 'Tylko jedna' })])).error).toBeNull()
    expect((await read(id))!.map((c) => c.name)).toEqual(['Tylko jedna'])
    expect((await save(admin, id, [custom(), custom({ name: 'Półka', accessories: [], drawers: [], panels: [] })])).error).toBeNull()
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect(await read(copy)).toEqual(expected)
  })

  test('saving without custom cabinets keeps working for older callers', async () => {
    const id = await newQuote()
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [] })).error).toBeNull()
  })

  test('invalid custom cabinets are refused', async () => {
    const id = await newQuote()
    const cases = [
      custom({ name: '  ' }),
      custom({ accessories: [{ accessory_id: hinge, quantity: 1 }, { accessory_id: hinge, quantity: 2 }] }),
      custom({ accessories: [{ accessory_id: hinge, quantity: 0 }] }),
      custom({ accessories: [{ accessory_id: withdrawn, quantity: 1 }] }),
      custom({ drawers: [{ drawer_id: drawer, quantity: 1 }, { drawer_id: drawer, quantity: 1 }] }),
      custom({ panels: [{ plate_category_id: plate, length_mm: 0, width_mm: 500, quantity: 1 }] }),
      custom({ panels: [{ plate_category_id: plate, length_mm: 5001, width_mm: 500, quantity: 1 }] }),
      custom({ panels: [{ plate_category_id: plate, length_mm: 500, width_mm: 500, quantity: 0 }] }),
      custom({ panels: [{ plate_category_id: crypto.randomUUID(), length_mm: 500, width_mm: 500, quantity: 1 }] }),
    ]
    for (const c of cases) expect((await save(admin, id, [c])).error, JSON.stringify(c)).not.toBeNull()
    expect(await read(id)).toEqual([])
  })

  test('archiving freezes the prices of custom accessories, their drawers and their plates', async () => {
    const id = await newQuote()
    await save(admin, id, [custom()])
    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    const { data } = await admin.from('quotes').select('frozen_prices').eq('id', id).single()
    expect(data!.frozen_prices.accessories).toMatchObject({ [hinge]: 12, [runner]: 100 })
    expect(data!.frozen_prices.plates).toEqual({ [plate]: 80, [otherPlate]: 120 })
  })

  test('an accessory used by a custom cabinet cannot be deleted, and other carpenters do not see the cabinet', async () => {
    const id = await newQuote()
    await save(admin, id, [custom()])
    expect((await admin.from('accessories').delete().eq('id', hinge)).error?.code).toBe('23503')
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    await service().from('user_permissions').insert({ user_id: user.id, permission: 'quotes.view_all', enabled: false })
    const carpenter = await signedInClient(user.email, user.password)
    expect((await carpenter.from('quote_custom_cabinets').select('name').eq('quote_id', id)).data).toEqual([])
    expect((await carpenter.from('quote_custom_panels').select('length_mm')).data).toEqual([])
  })

  test('without quotes.custom_cabinet a carpenter may keep or remove custom cabinets but not add or change them', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const grant = (permission: string, enabled: boolean) =>
      service().from('user_permissions').upsert({ user_id: user.id, permission, enabled }, { onConflict: 'user_id,permission' })
    await grant('quotes.own', true)
    await grant('quotes.margin_discount', true)
    await grant('quotes.custom_cabinet', true)
    const carpenter = await signedInClient(user.email, user.password)
    const id = await newQuote(carpenter)
    const shelf = custom({ name: 'Półka', accessories: [], drawers: [], panels: [] })
    expect((await save(carpenter, id, [custom(), shelf])).error).toBeNull()
    await grant('quotes.custom_cabinet', false)
    expect((await save(carpenter, id, [custom(), shelf])).error).toBeNull()
    expect((await save(carpenter, id, [shelf, custom()])).error).toBeNull()
    for (const changed of [
      [custom(), shelf, custom({ name: 'Nowa' })],
      [custom({ name: 'Inna nazwa' }), shelf],
      [custom({ accessories: [{ accessory_id: hinge, quantity: 5 }] }), shelf],
      [custom({ panels: [{ plate_category_id: plate, length_mm: 2100, width_mm: 561, quantity: 2 }] }), shelf],
      [custom(), custom(), shelf],
    ]) {
      expect((await save(carpenter, id, changed)).error?.code, JSON.stringify(changed)).toBe('42501')
    }
    expect((await save(carpenter, id, [shelf])).error).toBeNull()
    expect((await read(id))!.map((c) => c.name)).toEqual(['Półka'])
  })
})
