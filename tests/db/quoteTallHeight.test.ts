import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let tall: string
let lower: string

const cabinet = async (type: string) => {
  const { data, error } = await service().rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: type,
    p_width_mm: 600,
    p_depth_mm: 560,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
    p_accessories: await mountingFor(type),
  })
  if (error) throw error
  return data as string
}

const fields = {
  get name() {
    return `Słupki ${crypto.randomUUID()}`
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
const item = (cabinet_id: string, height_mm: number | null) => ({ cabinet_id, wall: null, offset_mm: null, island_side: null, height_mm })

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  tall = await cabinet('tall')
  lower = await cabinet('lower')
})

describe('tall cabinet height', () => {
  test('the dictionary has no cabinet height any more', async () => {
    expect((await admin.from('cabinets').select('height_mm').limit(1)).error).not.toBeNull()
  })

  test('each tall cabinet in a quote carries its own height; copies keep it', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    const items = [item(tall, 2100), item(tall, 2350), item(lower, null)]
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: items })).error).toBeNull()
    const saved = await admin.from('quote_items').select('position, height_mm').eq('quote_id', id).order('position')
    expect(saved.data).toEqual([
      { position: 1, height_mm: 2100 },
      { position: 2, height_mm: 2350 },
      { position: 3, height_mm: null },
    ])
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    const copied = await admin.from('quote_items').select('height_mm').eq('quote_id', copy).order('position')
    expect(copied.data!.map((r) => r.height_mm)).toEqual([2100, 2350, null])
  })

  test('a tall cabinet needs a height of 1200–2800 mm', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    for (const items of [[item(tall, null)], [item(tall, 1100)], [item(tall, 2900)]]) {
      expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: items })).error, JSON.stringify(items)).not.toBeNull()
    }
  })

  test('a lower or upper cabinet may override the quote height within the settings limits', async () => {
    const upper = await cabinet('upper')
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [item(lower, 760), item(lower, null), item(upper, 900)] })).error).toBeNull()
    const saved = await admin.from('quote_items').select('height_mm').eq('quote_id', id).order('position')
    expect(saved.data!.map((r) => r.height_mm)).toEqual([760, null, 900])
    for (const items of [[item(lower, 290)], [item(lower, 1300)], [item(upper, 190)], [item(upper, 1250)]]) {
      expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: items })).error, JSON.stringify(items)).not.toBeNull()
    }
  })
})
