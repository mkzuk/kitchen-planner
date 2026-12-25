import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
const door = [{ kind: 'door', leaf_count: 1, items: [] }]

let admin: SupabaseClient

const create = async (cabinet_type: string, extra: Record<string, unknown> = {}) =>
  admin.rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: cabinet_type,
    p_width_mm: 600,
    p_depth_mm: 560,
    p_sections: door,
    p_accessories: await mountingFor(cabinet_type),
    ...extra,
  })

const sinkOf = async (id: string) => (await service().from('cabinets').select('sink').eq('id', id).single()).data!.sink

const fields = () => ({
  name: unique('Zmywarki'),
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
  island_x_mm: 1000,
  island_y_mm: 1000,
  island_rotation: 0,
})

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('sink cabinets and dishwashers', () => {
  test('a lower cabinet can be marked as a sink cabinet; other types cannot', async () => {
    const { data: id, error } = await create('lower', { p_sink: true })
    expect(error).toBeNull()
    expect(await sinkOf(id)).toBe(true)
    expect((await create('upper', { p_sink: true })).error?.code).toBe('23514')
  })

  test('a dishwasher has no sections and needs no legs', async () => {
    expect((await create('dishwasher', { p_sections: [] })).error).toBeNull()
    expect((await create('dishwasher')).error?.code).toBe('23514')
    expect((await create('dishwasher', { p_sections: [], p_accessories: await mountingFor('lower') })).error?.code).toBe('23514')
  })

  test('banding overrides accept the sink rail and the dishwasher front', async () => {
    const { data: sink, error: sinkError } = await create('lower', { p_sink: true, p_edge_banding: { szpros_zlew: [1, 0] } })
    expect(sinkError).toBeNull()
    expect((await service().from('cabinets').select('edge_banding').eq('id', sink).single()).data!.edge_banding).toEqual({ szpros_zlew: [1, 0] })
    expect((await create('dishwasher', { p_sections: [], p_edge_banding: { front: [1, 1] } })).error).toBeNull()
    expect((await create('lower', { p_edge_banding: { nieznany: [1, 0] } })).error?.code).toBe('23514')
  })

  test('the old create_cabinet call without p_sink still works', async () => {
    const { data: id, error } = await admin.rpc('create_cabinet', {
      p_name: unique('Dolna'),
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 560,
      p_sections: door,
      p_accessories: await mountingFor('lower'),
      p_listed: true,
      p_edge_banding: {},
      p_labels: [],
      p_assembly_minutes: 15,
    })
    expect(error).toBeNull()
    expect(await sinkOf(id)).toBe(false)
  })

  test('a dishwasher in a project takes the lower height rule', async () => {
    const { data: cabinet } = await create('dishwasher', { p_sections: [] })
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    const save = (height_mm: number | null) =>
      admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [{ cabinet_id: cabinet, wall: 'north', offset_mm: 0, height_mm }] })
    expect((await save(null)).error).toBeNull()
    expect((await save(820)).error).toBeNull()
    expect((await save(250)).error?.code).toBe('23514')
  })

  test('a dishwasher can be placed on the island like a lower cabinet', async () => {
    const { data: dishwasher } = await create('dishwasher', { p_sections: [] })
    const { data: upper } = await create('upper')
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Wyspa') })
    const save = (cabinet_id: string) =>
      admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [{ cabinet_id, wall: null, offset_mm: null, island_side: 'a', height_mm: null }] })
    expect((await save(dishwasher)).error).toBeNull()
    expect((await save(upper)).error?.code).toBe('P0I01')
  })
})
