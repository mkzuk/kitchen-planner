import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let cabinetId: string
let plateId: string
let worktopId: string

const setDefault = (permission: string, enabled: boolean) =>
  service().from('role_permissions').upsert({ permission, enabled }, { onConflict: 'permission' })

async function carpenter() {
  const user = await createTestUser()
  await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  return { id: user.id, client: await signedInClient(user.email, user.password) }
}

const createQuote = (client: SupabaseClient, name = unique('Kuchnia')) => client.rpc('create_quote', { p_name: name })

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: unique('Kuchnia'),
  client_name: 'Jan Kowalski',
  client_phone: '600 100 200',
  client_address: 'Długa 1, Kraków',
  plate_category_id: plateId,
  worktop_category_id: worktopId,
  worktop_m: 3.5,
  coefficient: 2.2,
  lower_height_mm: 760,
  upper_height_mm: 700,
  room_width_mm: 4000,
  room_length_mm: 3200,
  room_height_mm: 2700,
  ...overrides,
})

const save = (client: SupabaseClient, id: string, f: Record<string, unknown>, items: Record<string, unknown>[]) =>
  client.rpc('save_quote', { p_id: id, p_fields: f, p_items: items })

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  const { data, error } = await service().rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: 'lower',
    p_width_mm: 600,
    p_depth_mm: 510,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }] }],
    p_accessories: await mountingFor('lower'),
  })
  if (error) throw error
  cabinetId = data as string
  plateId = (await service().from('plate_categories').insert({ name: unique('Płyta'), price: 80, vat_rate: 23 }).select('id').single()).data!.id
  worktopId = (await service().from('worktop_categories').insert({ name: unique('Blat'), price: 250, vat_rate: 23 }).select('id').single()).data!.id
})

beforeEach(async () => {
  await setDefault('quotes.own', true)
  await setDefault('quotes.view_all', false)
  await setDefault('quotes.from_existing', false)
})

describe('quotes', () => {
  test('a new quote copies the coefficient and cabinet heights from the settings', async () => {
    await service().from('furniture_settings').update({ quote_coefficient: 2.5, lower_height_mm: 720, upper_height_mm: 720 }).eq('id', true)
    const name = unique('Kuchnia Nowak')
    const { data: id, error } = await createQuote(admin, name)
    expect(error).toBeNull()
    const quote = await admin.from('quotes').select('name, status, coefficient, lower_height_mm, upper_height_mm, worktop_m').eq('id', id).single()
    expect(quote.data).toEqual({ name, status: 'active', coefficient: 2.5, lower_height_mm: 720, upper_height_mm: 720, worktop_m: 0 })
  })

  test('saving replaces fields and items atomically, in order', async () => {
    const { data: id } = await createQuote(admin)
    const f = fields()
    const items = [
      { cabinet_id: cabinetId, wall: 'north', offset_mm: 0 },
      { cabinet_id: cabinetId, wall: null, offset_mm: null },
    ]
    expect((await save(admin, id, f, items)).error).toBeNull()
    expect((await save(admin, id, f, [items[0], { cabinet_id: cabinetId, wall: 'east', offset_mm: 1200 }])).error).toBeNull()
    const quote = await admin
      .from('quotes')
      .select('name, worktop_m, coefficient, room_width_mm, quote_items(position, cabinet_id, wall, offset_mm)')
      .eq('id', id)
      .order('position', { referencedTable: 'quote_items' })
      .single()
    expect(quote.data).toEqual({
      name: f.name,
      worktop_m: 3.5,
      coefficient: 2.2,
      room_width_mm: 4000,
      quote_items: [
        { position: 1, cabinet_id: cabinetId, wall: 'north', offset_mm: 0 },
        { position: 2, cabinet_id: cabinetId, wall: 'east', offset_mm: 1200 },
      ],
    })
  })

  test('invalid fields or items are rejected and nothing changes', async () => {
    const { data: id } = await createQuote(admin)
    const before = await admin.from('quotes').select('name').eq('id', id).single()
    for (const [f, items] of [
      [fields({ name: '  ' }), []],
      [fields({ coefficient: 0 }), []],
      [fields({ worktop_m: -1 }), []],
      [fields({ lower_height_mm: 50 }), []],
      [fields({ room_width_mm: 100 }), []],
      [fields(), [{ cabinet_id: crypto.randomUUID(), wall: null, offset_mm: null }]],
      [fields(), [{ cabinet_id: cabinetId, wall: 'up', offset_mm: 0 }]],
      [fields(), [{ cabinet_id: cabinetId, wall: 'north', offset_mm: null }]],
    ] as const) {
      expect((await save(admin, id, f, [...items])).error, JSON.stringify([f, items])).not.toBeNull()
    }
    expect((await admin.from('quotes').select('name').eq('id', id).single()).data).toEqual(before.data)
  })

  test('archived quotes cannot be saved or deleted, only copied into a new active quote', async () => {
    const { data: id } = await createQuote(admin)
    const name = unique('Archiwum test')
    await save(admin, id, fields({ name }), [{ cabinet_id: cabinetId, wall: 'north', offset_mm: 100 }])
    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    expect((await admin.from('quotes').select('status').eq('id', id).single()).data).toEqual({ status: 'archived' })
    expect((await save(admin, id, fields(), [])).error?.code).toBe('42501')

    const { data: copyId, error } = await admin.rpc('copy_quote', { p_id: id })
    expect(error).toBeNull()
    const copy = await admin.from('quotes').select('name, status, copied_from, worktop_m, quote_items(cabinet_id, wall, offset_mm)').eq('id', copyId).single()
    expect(copy.data).toEqual({
      name: `${name} (kopia)`,
      status: 'active',
      copied_from: id,
      worktop_m: 3.5,
      quote_items: [{ cabinet_id: cabinetId, wall: 'north', offset_mm: 100 }],
    })

    expect((await admin.from('quotes').delete().eq('id', id)).error).toBeNull()
    expect((await admin.from('quotes').select('id').eq('id', id)).data).toEqual([])
    expect((await service().from('quotes').select('deleted_at').eq('id', id).single()).data?.deleted_at).not.toBeNull()
  })

  test('active quotes can be deleted; cabinets, plates and worktops in a quote cannot', async () => {
    const { data: id } = await createQuote(admin)
    await save(admin, id, fields(), [{ cabinet_id: cabinetId, wall: null, offset_mm: null }])
    expect((await admin.from('cabinets').delete().eq('id', cabinetId)).error?.code).toBe('23503')
    expect((await admin.from('plate_categories').delete().eq('id', plateId)).error?.code).toBe('23503')
    expect((await admin.from('worktop_categories').delete().eq('id', worktopId)).error?.code).toBe('23503')
    expect((await admin.from('quotes').delete().eq('id', id)).error).toBeNull()
    expect((await admin.from('quotes').select('id').eq('id', id)).data).toEqual([])
    expect((await service().from('quotes').select('deleted_at').eq('id', id).single()).data?.deleted_at).not.toBeNull()
    expect((await service().from('quote_items').select('position').eq('quote_id', id)).data).toHaveLength(1)
  })

  test('withdrawn cabinets, plates and worktops cannot be newly added, but may stay', async () => {
    const { data: cab } = await service().rpc('create_cabinet', {
      p_name: unique('Wycofana'),
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 510,
      p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
      p_accessories: await mountingFor('lower'),
    })
    const plate = (await service().from('plate_categories').insert({ name: unique('Płyta'), price: 80, vat_rate: 23 }).select('id').single()).data!.id
    const { data: id } = await createQuote(admin)
    expect((await save(admin, id, fields({ plate_category_id: plate }), [{ cabinet_id: cab, wall: null, offset_mm: null }])).error).toBeNull()
    await service().from('cabinets').update({ is_active: false }).eq('id', cab)
    await service().from('plate_categories').update({ is_active: false }).eq('id', plate)
    expect((await save(admin, id, fields({ plate_category_id: plate }), [{ cabinet_id: cab, wall: 'north', offset_mm: 0 }])).error).toBeNull()
    const { data: other } = await createQuote(admin)
    expect((await save(admin, other, fields(), [{ cabinet_id: cab, wall: null, offset_mm: null }])).error?.code).toBe('23514')
    expect((await save(admin, other, fields({ plate_category_id: plate }), [])).error?.code).toBe('23514')
  })

  test('quotes are written only through the functions', async () => {
    const { data: id } = await createQuote(admin)
    expect((await admin.from('quotes').update({ name: 'X' }).eq('id', id)).error).not.toBeNull()
    expect((await admin.from('quotes').insert({ name: 'X', coefficient: 2, lower_height_mm: 720, upper_height_mm: 720 })).error).not.toBeNull()
    expect((await admin.from('quote_items').insert({ quote_id: id, position: 1, cabinet_id: cabinetId })).error).not.toBeNull()
  })

  test('carpenters see and edit only their own quotes unless they may view all', async () => {
    const a = await carpenter()
    const b = await carpenter()
    const { data: own, error } = await createQuote(a.client)
    expect(error).toBeNull()
    expect((await b.client.from('quotes').select('id').eq('id', own)).data).toHaveLength(0)
    expect((await save(b.client, own, fields(), [])).error?.code).toBe('42501')
    expect((await b.client.rpc('archive_quote', { p_id: own })).error?.code).toBe('42501')
    expect((await save(a.client, own, fields(), [])).error).toBeNull()
    await setDefault('quotes.view_all', true)
    expect((await b.client.from('quotes').select('id').eq('id', own)).data).toHaveLength(1)
    expect((await save(b.client, own, fields(), [])).error?.code).toBe('42501')
    expect((await b.client.rpc('copy_quote', { p_id: own })).error?.code).toBe('42501')
    await setDefault('quotes.from_existing', true)
    expect((await b.client.rpc('copy_quote', { p_id: own })).error).toBeNull()
    await setDefault('quotes.own', false)
    expect((await createQuote(a.client)).error?.code).toBe('42501')
  })
})
