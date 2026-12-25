import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
const ids: Record<string, string> = {}

const cabinet = async (type: string) => {
  const { data, error } = await service().rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: type,
    p_width_mm: 600,
    p_depth_mm: 350,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
    p_accessories: await mountingFor(type),
  })
  if (error) throw error
  return data as string
}

const fields = {
  get name() {
    return `Nadstawki ${crypto.randomUUID()}`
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
const onWall = (cabinet_id: string, height_mm: number | null = null) => ({ cabinet_id, wall: 'north', offset_mm: 0, island_side: null, height_mm, host_position: null })
const topperOn = (host_position: number | null, height_mm: number | null = 360) => ({
  cabinet_id: ids.topper,
  wall: null,
  offset_mm: null,
  island_side: null,
  height_mm,
  host_position,
})

const save = async (items: unknown[]) => {
  const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
  return { id: id as string, error: (await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: items })).error }
}

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  for (const type of ['lower', 'upper', 'tall', 'topper']) ids[type] = await cabinet(type)
})

describe('toppers in quotes', () => {
  test('a topper stands on a lower, upper or tall cabinet of the same quote with its own height; copies keep it', async () => {
    expect((await save([onWall(ids.tall, 2100), topperOn(1, 500)])).error).toBeNull()
    const { id, error } = await save([onWall(ids.lower), onWall(ids.upper), topperOn(1, 400), topperOn(2), topperOn(null)])
    expect(error).toBeNull()
    const saved = await admin.from('quote_items').select('position, host_position, height_mm').eq('quote_id', id).order('position')
    expect(saved.data).toEqual([
      { position: 1, host_position: null, height_mm: null },
      { position: 2, host_position: null, height_mm: null },
      { position: 3, host_position: 1, height_mm: 400 },
      { position: 4, host_position: 2, height_mm: 360 },
      { position: 5, host_position: null, height_mm: 360 },
    ])
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    const copied = await admin.from('quote_items').select('host_position, height_mm').eq('quote_id', copy).order('position')
    expect(copied.data!.map((r) => [r.host_position, r.height_mm])).toEqual([[null, null], [null, null], [1, 400], [2, 360], [null, 360]])
  })

  test('a topper needs a height of 150–1200 mm, stands only on lower, upper or tall cabinets, one per cabinet, never on a wall', async () => {
    const cases = [
      [onWall(ids.lower), topperOn(1, null)],
      [onWall(ids.lower), topperOn(1, 140)],
      [onWall(ids.lower), topperOn(1, 1300)],
      [onWall(ids.lower), topperOn(null), topperOn(2)],
      [onWall(ids.lower), topperOn(3)],
      [onWall(ids.lower), topperOn(2)],
      [onWall(ids.lower), topperOn(1), topperOn(1)],
      [topperOn(null), topperOn(1)],
      [onWall(ids.lower), { ...topperOn(null), wall: 'north', offset_mm: 0 }],
      [onWall(ids.lower), { ...onWall(ids.upper), host_position: 1 }],
    ]
    for (const items of cases) expect((await save(items)).error, JSON.stringify(items)).not.toBeNull()
  })

  test('a tall cabinet keeps its 1200–2800 mm range', async () => {
    expect((await save([onWall(ids.tall, 1100)])).error).not.toBeNull()
    expect((await save([onWall(ids.tall, 2100)])).error).toBeNull()
  })
})
