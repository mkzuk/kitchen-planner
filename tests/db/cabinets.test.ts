import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { CABINET_COLUMNS } from '../../src/admin/cabinets/api'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { accessoryTypeId, adminClient, createTestUser, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let hingeId: string
let inactiveAccessoryId: string
let drawerId: string
let inactiveDrawerId: string

async function carpenter() {
  const user = await createTestUser()
  await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  return signedInClient(user.email, user.password)
}

const setDefault = (permission: string, enabled: boolean) =>
  service().from('role_permissions').upsert({ permission, enabled }, { onConflict: 'permission' })

async function insert(table: string, row: Record<string, unknown>) {
  const { data, error } = await service().from(table).insert(row).select('id').single()
  if (error) throw error
  return data.id as string
}

type Item = { kind: 'shelf'; shelf_count: number } | { kind: 'drawer'; drawer_id: string }
type Section = { kind: 'drawer'; drawer_id: string } | { kind: 'door'; leaf_count: number; items: Item[] } | Record<string, unknown>

const create = async (
  client: SupabaseClient,
  name: string,
  sections: Section[],
  {
    type = 'lower',
    width = 600,
    depth = 510,
    accessories = [] as { accessory_id: string; quantity: number }[],
  }: { type?: string; width?: number; depth?: number; accessories?: { accessory_id: string; quantity: number }[] } = {},
) =>
  client.rpc('create_cabinet', {
    p_name: name,
    p_cabinet_type: type,
    p_width_mm: width,
    p_depth_mm: depth,
    p_sections: sections,
    p_accessories: [...accessories, ...(await mountingFor(type))],
  })

const door = (shelf_count = 1, leaf_count = 1): Section => ({ kind: 'door', leaf_count, items: shelf_count ? [{ kind: 'shelf', shelf_count }] : [] })

beforeAll(async () => {
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  hingeId = await insert('accessories', { type_id: await accessoryTypeId('hinge'), name: unique('Zawias'), price: 12 })
  inactiveAccessoryId = await insert('accessories', { type_id: await accessoryTypeId('hinge'), name: unique('Zawias'), price: 12, is_active: false })
  drawerId = await insert('drawers', { name: unique('Szuflada'), back_height_mm: 84 })
  inactiveDrawerId = await insert('drawers', { name: unique('Szuflada'), back_height_mm: 199, is_active: false })
})

beforeEach(async () => {
  await setDefault('cabinets.edit', false)
  await setDefault('settings.view', true)
})

describe('cabinets', () => {
  test('admin creates a cabinet with ordered sections, door interiors and accessories atomically', async () => {
    const name = unique('Szafka')
    const interior: Item[] = [{ kind: 'shelf', shelf_count: 2 }, { kind: 'drawer', drawer_id: drawerId }, { kind: 'shelf', shelf_count: 1 }]
    const { data: id, error } = await create(admin, name, [{ kind: 'drawer', drawer_id: drawerId }, { kind: 'door', leaf_count: 2, items: interior }], {
      accessories: [{ accessory_id: hingeId, quantity: 4 }],
    })
    expect(error).toBeNull()
    const cabinet = await admin
      .from('cabinets')
      .select(
        'name, cabinet_type, width_mm, depth_mm, is_active, cabinet_sections(position, kind, drawer_id, leaf_count, cabinet_door_items(position, kind, shelf_count, drawer_id)), cabinet_accessories(accessory_id, quantity)',
      )
      .eq('id', id)
      .order('position', { referencedTable: 'cabinet_sections' })
      .order('position', { referencedTable: 'cabinet_sections.cabinet_door_items' })
      .single()
    expect(cabinet.data).toEqual({
      name,
      cabinet_type: 'lower',
      width_mm: 600,
      depth_mm: 510,
      is_active: true,
      cabinet_sections: [
        { position: 1, kind: 'drawer', drawer_id: drawerId, leaf_count: null, cabinet_door_items: [] },
        {
          position: 2,
          kind: 'door',
          drawer_id: null,
          leaf_count: 2,
          cabinet_door_items: [
            { position: 1, kind: 'shelf', shelf_count: 2, drawer_id: null },
            { position: 2, kind: 'drawer', shelf_count: null, drawer_id: drawerId },
            { position: 3, kind: 'shelf', shelf_count: 1, drawer_id: null },
          ],
        },
      ],
      cabinet_accessories: expect.arrayContaining([{ accessory_id: hingeId, quantity: 4 }, { accessory_id: expect.any(String), quantity: 4 }]),
    })
  })

  test('a cabinet kept only in a quote is unlisted and does not take a dictionary name', async () => {
    const name = unique('Szafka')
    expect((await create(admin, name, [door()])).error).toBeNull()
    const { data: id, error } = await admin.rpc('create_cabinet', {
      p_name: name.toUpperCase(),
      p_cabinet_type: 'lower',
      p_width_mm: 450,
      p_depth_mm: 510,
      p_sections: [door()],
      p_accessories: await mountingFor('lower'),
      p_listed: false,
    })
    expect(error).toBeNull()
    expect((await admin.from('cabinets').select('listed').eq('id', id).single()).data).toEqual({ listed: false })
    expect((await create(admin, name.toLowerCase(), [door()])).error?.code).toBe('23505')
  })

  test('duplicate name is rejected case-insensitively', async () => {
    const name = unique('Szafka')
    expect((await create(admin, name, [door()])).error).toBeNull()
    expect((await create(admin, name.toUpperCase(), [door()])).error?.code).toBe('23505')
  })

  test('invalid input is rejected and nothing is saved', async () => {
    const cases: [Section[], Parameters<typeof create>[3]][] = [
      [[], {}],
      [[{ kind: 'drawer', drawer_id: inactiveDrawerId }], {}],
      [[door(1, 3)], {}],
      [[door(-1, 1)], {}],
      [[door(11, 1)], {}],
      [[{ kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', drawer_id: inactiveDrawerId }] }], {}],
      [[{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 0 }] }], {}],
      [Array(31).fill(door()), {}],
      [[door()], { type: 'sink' }],
      [[door()], { width: 50 }],
      [[door()], { accessories: [{ accessory_id: inactiveAccessoryId, quantity: 1 }] }],
      [[door()], { accessories: [{ accessory_id: hingeId, quantity: 0 }] }],
    ]
    for (const [sections, options] of cases) {
      const name = unique('Zła')
      const { error } = await create(admin, name, sections, options)
      expect(error, JSON.stringify(sections) + JSON.stringify(options)).not.toBeNull()
      expect((await service().from('cabinets').select('id').eq('name', name)).data).toHaveLength(0)
    }
  })

  test('appliance niches keep their appliance, clear height and front; invalid niches are refused', async () => {
    const oven = { kind: 'niche', appliance: 'oven', niche_height_mm: 595, has_front: false }
    const fridge = { kind: 'niche', appliance: 'fridge', niche_height_mm: 1780, has_front: true }
    const { data: id, error } = await create(admin, unique('Słupek AGD'), [door(2), oven, fridge], { type: 'tall' })
    expect(error).toBeNull()
    const { data } = await admin.from('cabinet_sections').select('position, kind, appliance, niche_height_mm, has_front, leaf_count, drawer_id').eq('cabinet_id', id).order('position')
    expect(data).toEqual([
      { position: 1, kind: 'door', appliance: null, niche_height_mm: null, has_front: null, leaf_count: 1, drawer_id: null },
      { position: 2, kind: 'niche', appliance: 'oven', niche_height_mm: 595, has_front: false, leaf_count: null, drawer_id: null },
      { position: 3, kind: 'niche', appliance: 'fridge', niche_height_mm: 1780, has_front: true, leaf_count: null, drawer_id: null },
    ])
    for (const bad of [
      { ...oven, appliance: 'pralka' },
      { ...oven, niche_height_mm: 50 },
      { ...oven, niche_height_mm: 2500 },
      { ...oven, has_front: null },
      { kind: 'niche', appliance: 'oven', has_front: false },
    ]) {
      expect((await create(admin, unique('Zła nisza'), [door(1), bad], { type: 'tall' })).error, JSON.stringify(bad)).not.toBeNull()
    }
    const { data: withBanding, error: bandingError } = await admin.rpc('create_cabinet', {
      p_name: unique('Okleina półki stałej'),
      p_cabinet_type: 'tall',
      p_width_mm: 600,
      p_depth_mm: 560,
      p_sections: [door(1), oven],
      p_accessories: await mountingFor('tall'),
      p_edge_banding: { polka_stala: [2, 0] },
    })
    expect(bandingError).toBeNull()
    expect((await admin.from('cabinets').select('edge_banding').eq('id', withBanding).single()).data).toEqual({ edge_banding: { polka_stala: [2, 0] } })
  })

  test('a cabinet loads the kind and slide of its drawers, with a front of their own or behind a door', async () => {
    const wooden = await insert('drawers', { name: unique('Skrzynkowa'), back_height_mm: 199, kind: 'wooden', slide: 'movento' })
    const sections: Section[] = [{ kind: 'drawer', drawer_id: wooden }, { kind: 'drawer', drawer_id: drawerId }, { kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', drawer_id: wooden }] }]
    const { data: id, error } = await create(admin, unique('Szafka'), sections)
    expect(error).toBeNull()
    const loaded = await admin.from('cabinets').select(CABINET_COLUMNS).eq('id', id).single()
    expect(loaded.error).toBeNull()
    type Loaded = { cabinet_sections: { position: number; drawers: unknown; cabinet_door_items: { drawers: unknown }[] }[] }
    const rows = [...(loaded.data as unknown as Loaded).cabinet_sections].sort((a, b) => a.position - b.position)
    expect(rows[0].drawers).toMatchObject({ id: wooden, kind: 'wooden', slide: 'movento', back_height_mm: 199 })
    expect(rows[1].drawers).toMatchObject({ id: drawerId, kind: 'box', slide: null, back_height_mm: 84 })
    expect(rows[2].cabinet_door_items[0].drawers).toMatchObject({ id: wooden, kind: 'wooden', slide: 'movento' })
  })

  test('a drawer section may carry a front height of 60 to 1200 mm, empty by default, and loads back with it', async () => {
    const sections: Section[] = [
      { kind: 'drawer', drawer_id: drawerId, front_height_mm: 60 },
      { kind: 'drawer', drawer_id: drawerId, front_height_mm: 1200 },
      { kind: 'drawer', drawer_id: drawerId },
      { kind: 'drawer', drawer_id: drawerId, front_height_mm: null },
      { kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', drawer_id: drawerId, front_height_mm: 300 }] },
    ]
    const { data: id, error } = await create(admin, unique('Szafka'), sections)
    expect(error).toBeNull()
    const loaded = await admin.from('cabinets').select(CABINET_COLUMNS).eq('id', id).single()
    expect(loaded.error).toBeNull()
    type Loaded = { cabinet_sections: { position: number; front_height_mm: number | null }[] }
    const rows = [...(loaded.data as unknown as Loaded).cabinet_sections].sort((a, b) => a.position - b.position)
    expect(rows.map((r) => r.front_height_mm)).toEqual([60, 1200, null, null, null])

    for (const wrong of [59, 1201, 0, -140, 140.5, '140', 'wysoki', true, [140], { mm: 140 }]) {
      const rejected = await create(admin, unique('Szafka'), [{ kind: 'drawer', drawer_id: drawerId, front_height_mm: wrong }, door()])
      expect(rejected.error?.code, JSON.stringify(wrong)).toBe('23514')
    }
    for (const other of [{ kind: 'door', leaf_count: 1, items: [], front_height_mm: 300 }, { kind: 'niche', appliance: 'oven', niche_height_mm: 595, has_front: false, front_height_mm: 300 }]) {
      expect((await create(admin, unique('Szafka'), [other, door()], { type: 'tall' })).error?.code, other.kind).toBe('23514')
    }

    const set = (position: number, front_height_mm: number) => service().from('cabinet_sections').update({ front_height_mm }).eq('cabinet_id', id).eq('position', position)
    expect((await set(1, 59)).error?.code).toBe('23514')
    expect((await set(1, 1201)).error?.code).toBe('23514')
    expect((await set(5, 300)).error?.code).toBe('23514')
    expect((await set(3, 300)).error).toBeNull()
  })

  test('upper cabinets may have drawers, also behind the door', async () => {
    const sections: Section[] = [{ kind: 'drawer', drawer_id: drawerId }, { kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', drawer_id: drawerId }] }]
    expect((await create(admin, unique('Górna'), sections, { type: 'upper', depth: 350 })).error).toBeNull()
  })

  test('the same accessory twice is reported as invalid input, not as a taken name', async () => {
    const { error } = await create(admin, unique('Szafka'), [door()], {
      accessories: [
        { accessory_id: hingeId, quantity: 1 },
        { accessory_id: hingeId, quantity: 2 },
      ],
    })
    expect(error?.code).toBe('23514')
  })

  test('the service role can create cabinets, e.g. for seeding', async () => {
    expect((await create(service(), unique('Seed'), [door()])).error).toBeNull()
  })

  test('cabinets are immutable except for the active flag', async () => {
    const { data: id } = await create(admin, unique('Szafka'), [door()])
    expect((await admin.from('cabinets').update({ width_mm: 900 }).eq('id', id)).error).not.toBeNull()
    expect((await admin.from('cabinet_sections').update({ leaf_count: 2 }).eq('cabinet_id', id)).error).not.toBeNull()
    expect((await admin.from('cabinet_door_items').update({ shelf_count: 5 }).eq('cabinet_id', id)).error).not.toBeNull()
    expect((await admin.from('cabinets').insert({ name: unique('Bezpośrednio'), cabinet_type: 'lower', width_mm: 600, depth_mm: 510 })).error).not.toBeNull()
    expect((await admin.from('cabinets').update({ is_active: false }).eq('id', id)).error).toBeNull()
  })

  test('a drawer used by a cabinet cannot be deleted', async () => {
    const used = await insert('drawers', { name: unique('Szuflada'), back_height_mm: 84 })
    const inside = await insert('drawers', { name: unique('Szuflada'), back_height_mm: 84 })
    const sections: Section[] = [{ kind: 'drawer', drawer_id: used }, { kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', drawer_id: inside }] }]
    expect((await create(admin, unique('Szafka'), sections)).error).toBeNull()
    expect((await admin.from('drawers').delete().eq('id', used)).error?.code).toBe('23503')
    expect((await admin.from('drawers').delete().eq('id', inside)).error?.code).toBe('23503')
  })

  test('deleting a cabinet marks it and keeps its sections and accessories', async () => {
    const { data: id } = await create(admin, unique('Szafka'), [door()], { accessories: [{ accessory_id: hingeId, quantity: 2 }] })
    expect((await admin.from('cabinets').delete().eq('id', id)).error).toBeNull()
    expect((await admin.from('cabinets').select('id').eq('id', id)).data).toEqual([])
    expect((await service().from('cabinets').select('deleted_at').eq('id', id).single()).data?.deleted_at).not.toBeNull()
    expect((await service().from('cabinet_sections').select('position').eq('cabinet_id', id)).data).toHaveLength(1)
    expect((await service().from('cabinet_accessories').select('quantity').eq('cabinet_id', id).eq('accessory_id', hingeId)).data).toEqual([{ quantity: 2 }])
  })

  test('a cabinet keeps its assembly minutes, 15 by default', async () => {
    const withMinutes = (minutes?: number) =>
      admin.rpc('create_cabinet', {
        p_name: unique('Szafka'), p_cabinet_type: 'topper', p_width_mm: 600, p_depth_mm: 510, p_sections: [door()], p_accessories: [],
        ...(minutes === undefined ? {} : { p_assembly_minutes: minutes }),
      })
    const minutesOf = async (id: string) => (await admin.from('cabinets').select('assembly_minutes').eq('id', id).single()).data!.assembly_minutes
    const { data: custom } = await withMinutes(40)
    expect(await minutesOf(custom)).toBe(40)
    const { data: plain } = await create(admin, unique('Szafka'), [door()])
    expect(await minutesOf(plain)).toBe(15)
    for (const minutes of [0, 1441]) expect((await withMinutes(minutes)).error, String(minutes)).not.toBeNull()
  })

  test('carpenter reads with settings.view and writes only with cabinets.edit', async () => {
    const client = await carpenter()
    const { data: id } = await create(admin, unique('Szafka'), [door()])
    expect((await client.from('cabinets').select('id').eq('id', id)).data).toHaveLength(1)
    expect((await create(client, unique('Stolarza'), [door()])).error?.code).toBe('42501')
    await setDefault('settings.view', false)
    expect((await client.from('cabinets').select('id').eq('id', id)).data).toHaveLength(0)
    await setDefault('cabinets.edit', true)
    expect((await create(client, unique('Stolarza'), [door()])).error).toBeNull()
  })
})
