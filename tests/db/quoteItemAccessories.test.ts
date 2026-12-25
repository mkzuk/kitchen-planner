import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { QUOTE_COLUMNS } from '../../src/admin/quotes/api'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, mountingFor, newAccessory, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let cabinet: string
let hinge: string
let handle: string
let withdrawn: string
let hinged: string
let legs: string
let softHinge: string

const fields = {
  get name() {
    return `Dodatki ${crypto.randomUUID()}`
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

const item = (extra_accessories?: unknown) => ({ cabinet_id: cabinet, wall: null, offset_mm: null, ...(extra_accessories ? { extra_accessories } : {}) })
const save = (client: SupabaseClient, id: string, items: unknown[]) => client.rpc('save_quote', { p_id: id, p_fields: fields, p_items: items })
const newQuote = async (client = admin) => (await client.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
const extras = async (id: string) =>
  (await admin.from('quote_item_accessories').select('position, accessory_id, quantity').eq('quote_id', id).order('position').order('quantity')).data

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  hinge = await newAccessory('hinge', { price: 12 })
  handle = await newAccessory('handle', { price: 30 })
  withdrawn = await newAccessory('handle', { is_active: false })
  const { data, error } = await service().rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: 'lower',
    p_width_mm: 600,
    p_depth_mm: 510,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
    p_accessories: await mountingFor('lower'),
  })
  if (error) throw error
  cabinet = data as string
  const mounting = await mountingFor('lower')
  legs = mounting[0].accessory_id
  softHinge = await newAccessory('hinge', { price: 20 })
  const second = await service().rpc('create_cabinet', {
    p_name: unique('Szafka z zawiasami'),
    p_cabinet_type: 'lower',
    p_width_mm: 600,
    p_depth_mm: 510,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
    p_accessories: [...mounting, { accessory_id: hinge, quantity: 2 }],
  })
  if (second.error) throw second.error
  hinged = second.data as string
})

const own = (accessories: { accessory_id: string; quantity: number }[]) => ({ cabinet_id: hinged, wall: null, offset_mm: null, own_accessories: true, extra_accessories: accessories })
const ownFlag = async (id: string) => (await admin.from('quote_items').select('position, own_accessories').eq('quote_id', id).order('position')).data

describe('extra accessories on project cabinets', () => {
  test('each project cabinet stores its own extra accessories; copies keep them and archiving freezes their prices', async () => {
    const id = await newQuote()
    expect((await save(admin, id, [item([{ accessory_id: hinge, quantity: 2 }, { accessory_id: handle, quantity: 1 }]), item(), item([{ accessory_id: handle, quantity: 3 }])])).error).toBeNull()
    const expected = [
      { position: 1, accessory_id: handle, quantity: 1 },
      { position: 1, accessory_id: hinge, quantity: 2 },
      { position: 3, accessory_id: handle, quantity: 3 },
    ]
    expect(await extras(id)).toEqual(expected)
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect(await extras(copy)).toEqual(expected)
    expect((await admin.from('accessories').delete().eq('id', handle)).error?.code).toBe('23503')
    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    const { data } = await admin.from('quotes').select('frozen_prices').eq('id', id).single()
    expect(data!.frozen_prices.accessories).toMatchObject({ [hinge]: 12, [handle]: 30 })
  })

  test('invalid extra accessories are refused', async () => {
    const id = await newQuote()
    for (const bad of [
      [{ accessory_id: hinge, quantity: 0 }],
      [{ accessory_id: hinge, quantity: 1000 }],
      [{ accessory_id: hinge, quantity: 1 }, { accessory_id: hinge, quantity: 2 }],
      [{ accessory_id: crypto.randomUUID(), quantity: 1 }],
      [{ accessory_id: withdrawn, quantity: 1 }],
      { accessory_id: hinge, quantity: 1 },
    ]) {
      expect((await save(admin, id, [item(bad)])).error, JSON.stringify(bad)).not.toBeNull()
    }
    expect(await extras(id)).toEqual([])
  })

  test('without quotes.extra_accessories a carpenter may keep, move or remove extra accessories but not add more', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const grant = (permission: string, enabled: boolean) =>
      service().from('user_permissions').upsert({ user_id: user.id, permission, enabled }, { onConflict: 'user_id,permission' })
    await grant('quotes.own', true)
    await grant('quotes.margin_discount', true)
    await grant('quotes.extra_accessories', true)
    const carpenter = await signedInClient(user.email, user.password)
    const id = await newQuote(carpenter)
    expect((await save(carpenter, id, [item([{ accessory_id: hinge, quantity: 2 }]), item()])).error).toBeNull()
    await grant('quotes.extra_accessories', false)
    expect((await save(carpenter, id, [item(), item([{ accessory_id: hinge, quantity: 2 }])])).error).toBeNull()
    for (const items of [
      [item([{ accessory_id: hinge, quantity: 3 }]), item()],
      [item([{ accessory_id: hinge, quantity: 2 }]), item([{ accessory_id: hinge, quantity: 1 }])],
      [item([{ accessory_id: handle, quantity: 1 }]), item()],
    ]) {
      expect((await save(carpenter, id, items)).error?.code, JSON.stringify(items)).toBe('42501')
    }
    expect((await save(carpenter, id, [item([{ accessory_id: hinge, quantity: 1 }]), item()])).error).toBeNull()
    expect(await extras(id)).toEqual([{ position: 1, accessory_id: hinge, quantity: 1 }])
  })

  test('a project cabinet may replace its dictionary accessories with its own list, which copies keep', async () => {
    const id = await newQuote()
    const list = [{ accessory_id: softHinge, quantity: 3 }, { accessory_id: legs, quantity: 4 }]
    expect((await save(admin, id, [own(list), item()])).error).toBeNull()
    expect(await ownFlag(id)).toEqual([{ position: 1, own_accessories: true }, { position: 2, own_accessories: false }])
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect(await ownFlag(copy)).toEqual([{ position: 1, own_accessories: true }, { position: 2, own_accessories: false }])
    expect((await extras(copy))!.map(({ accessory_id, quantity }) => ({ accessory_id, quantity })).sort((a, b) => a.quantity - b.quantity)).toEqual([
      { accessory_id: softHinge, quantity: 3 },
      { accessory_id: legs, quantity: 4 },
    ])
    expect((await save(admin, id, [{ ...own([]), own_accessories: 'tak' }])).error).not.toBeNull()
  })

  test('without quotes.extra_accessories a carpenter may drop, reduce or restore dictionary accessories but not swap or exceed them', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const grant = (permission: string, enabled: boolean) =>
      service().from('user_permissions').upsert({ user_id: user.id, permission, enabled }, { onConflict: 'user_id,permission' })
    await grant('quotes.own', true)
    await grant('quotes.margin_discount', true)
    await grant('quotes.extra_accessories', false)
    const carpenter = await signedInClient(user.email, user.password)
    const id = await newQuote(carpenter)
    expect((await save(carpenter, id, [{ cabinet_id: hinged, wall: null, offset_mm: null }])).error).toBeNull()
    expect((await save(carpenter, id, [own([{ accessory_id: hinge, quantity: 1 }, { accessory_id: legs, quantity: 4 }])])).error).toBeNull()
    expect((await save(carpenter, id, [own([{ accessory_id: hinge, quantity: 1 }])])).error).toBeNull()
    expect((await save(carpenter, id, [own([{ accessory_id: softHinge, quantity: 1 }])])).error?.code).toBe('42501')
    expect((await save(carpenter, id, [own([{ accessory_id: hinge, quantity: 3 }, { accessory_id: legs, quantity: 4 }])])).error?.code).toBe('42501')
    expect((await save(carpenter, id, [{ cabinet_id: hinged, wall: null, offset_mm: null }])).error).toBeNull()
  })
})

describe('drawer accessories on project cabinets', () => {
  let runner: string
  let fastRunner: string
  let oldRunner: string
  let drawered: string
  let oldDrawered: string
  let oldDoorDrawered: string

  const newDrawer = async (accessory_id: string) => {
    const { data, error } = await admin.rpc('create_drawer', { p_name: unique('Szuflada'), p_back_height_mm: 84, p_accessories: [{ accessory_id, quantity: 1 }] })
    if (error) throw error
    return data as string
  }
  const newCabinet = async (sections: unknown[]) => {
    const { data, error } = await service().rpc('create_cabinet', {
      p_name: unique('Szafka z szufladami'),
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 510,
      p_sections: sections,
      p_accessories: await mountingFor('lower'),
    })
    if (error) throw error
    return data as string
  }

  beforeAll(async () => {
    runner = await newAccessory('runner', { price: 50 })
    fastRunner = await newAccessory('runner', { price: 70 })
    oldRunner = await newAccessory('runner')
    const drawer = await newDrawer(runner)
    const oldDrawer = await newDrawer(oldRunner)
    await service().from('accessories').update({ is_active: false }).eq('id', oldRunner)
    drawered = await newCabinet([{ kind: 'drawer', drawer_id: drawer }, { kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', drawer_id: drawer }] }])
    oldDrawered = await newCabinet([{ kind: 'drawer', drawer_id: oldDrawer }])
    oldDoorDrawered = await newCabinet([{ kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', drawer_id: oldDrawer }] }])
  })

  const drawerItem = (list: unknown, own: unknown = true, cabinet_id = drawered) => ({ cabinet_id, wall: null, offset_mm: null, own_drawer_accessories: own, drawer_accessories: list })
  const plain = () => ({ cabinet_id: drawered, wall: null, offset_mm: null })
  const rows = async (id: string) =>
    (await admin.from('quote_item_accessories').select('position, kind, accessory_id, quantity').eq('quote_id', id).order('position').order('kind')).data
  const drawerFlag = async (id: string) => (await admin.from('quote_items').select('position, own_drawer_accessories').eq('quote_id', id).order('position')).data

  test('a project cabinet may replace its drawer accessories with its own list, which copies keep and archiving prices', async () => {
    const id = await newQuote()
    expect((await save(admin, id, [drawerItem([{ accessory_id: fastRunner, quantity: 2 }]), item()])).error).toBeNull()
    const expected = [{ position: 1, kind: 'drawer', accessory_id: fastRunner, quantity: 2 }]
    const flags = [{ position: 1, own_drawer_accessories: true }, { position: 2, own_drawer_accessories: false }]
    expect(await rows(id)).toEqual(expected)
    expect(await drawerFlag(id)).toEqual(flags)
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect(await rows(copy)).toEqual(expected)
    expect(await drawerFlag(copy)).toEqual(flags)
    const { data, error } = await admin.from('quotes').select(QUOTE_COLUMNS).eq('id', id).single()
    expect(error).toBeNull()
    expect(data!.quote_items.find((i: { position: number }) => i.position === 1)).toMatchObject({
      position: 1,
      own_drawer_accessories: true,
      quote_item_accessories: [{ kind: 'drawer', accessory_id: fastRunner, quantity: 2 }],
    })
    expect((await admin.from('accessories').delete().eq('id', fastRunner)).error?.code).toBe('23503')
    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    const frozen = await admin.from('quotes').select('frozen_prices').eq('id', id).single()
    expect(frozen.data!.frozen_prices.accessories).toMatchObject({ [fastRunner]: 70 })
  })

  test('one cabinet keeps its cabinet and drawer lists apart', async () => {
    const id = await newQuote()
    const both = { ...drawerItem([{ accessory_id: hinge, quantity: 3 }]), own_accessories: true, extra_accessories: [{ accessory_id: hinge, quantity: 1 }] }
    expect((await save(admin, id, [both])).error).toBeNull()
    expect(await rows(id)).toEqual([
      { position: 1, kind: 'cabinet', accessory_id: hinge, quantity: 1 },
      { position: 1, kind: 'drawer', accessory_id: hinge, quantity: 3 },
    ])
  })

  test('invalid drawer accessory lists are refused', async () => {
    const id = await newQuote()
    for (const [bad, code] of [
      [drawerItem([{ accessory_id: runner, quantity: 0 }]), '23514'],
      [drawerItem([{ accessory_id: runner, quantity: 1000 }]), '23514'],
      [drawerItem([{ accessory_id: runner, quantity: 1 }, { accessory_id: runner, quantity: 2 }]), '23514'],
      [drawerItem([{ accessory_id: crypto.randomUUID(), quantity: 1 }]), '23514'],
      [drawerItem([{ accessory_id: oldRunner, quantity: 1 }]), '23514'],
      [drawerItem({ accessory_id: runner, quantity: 1 }), '23514'],
      [drawerItem([{ accessory_id: runner, quantity: 1 }], false), '23514'],
      [drawerItem([{ accessory_id: runner, quantity: 1 }], 'tak'), '22P02'],
      [drawerItem([], 'tak'), '22P02'],
    ] as const) {
      expect((await save(admin, id, [bad])).error?.code, JSON.stringify(bad)).toBe(code)
    }
    expect(await rows(id)).toEqual([])
    for (const cabinet_id of [oldDrawered, oldDoorDrawered]) {
      const quote = await newQuote()
      expect((await save(admin, quote, [drawerItem([{ accessory_id: oldRunner, quantity: 2 }], true, cabinet_id)])).error).toBeNull()
      expect(await rows(quote)).toEqual([{ position: 1, kind: 'drawer', accessory_id: oldRunner, quantity: 2 }])
    }
  })

  test('without quotes.extra_accessories a carpenter may reduce, drop or restore drawer accessories but not swap or exceed them', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const grant = (permission: string, enabled: boolean) =>
      service().from('user_permissions').upsert({ user_id: user.id, permission, enabled }, { onConflict: 'user_id,permission' })
    await grant('quotes.own', true)
    await grant('quotes.margin_discount', true)
    await grant('quotes.extra_accessories', false)
    const carpenter = await signedInClient(user.email, user.password)
    const id = await newQuote(carpenter)
    expect((await save(carpenter, id, [plain()])).error).toBeNull()
    expect((await save(carpenter, id, [drawerItem([{ accessory_id: runner, quantity: 2 }])])).error).toBeNull()
    expect((await save(carpenter, id, [drawerItem([{ accessory_id: runner, quantity: 1 }])])).error).toBeNull()
    expect((await save(carpenter, id, [drawerItem([])])).error).toBeNull()
    expect((await save(carpenter, id, [drawerItem([{ accessory_id: fastRunner, quantity: 1 }])])).error?.code).toBe('42501')
    expect((await save(carpenter, id, [drawerItem([{ accessory_id: runner, quantity: 3 }])])).error?.code).toBe('42501')
    expect((await save(carpenter, id, [plain()])).error).toBeNull()
  })
})
