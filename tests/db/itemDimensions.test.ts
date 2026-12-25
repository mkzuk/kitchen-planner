import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { QUOTE_COLUMNS } from '../../src/admin/quotes/api'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let lower: string
let dishwasher: string

const cabinet = async (type: string) => {
  const { data, error } = await service().rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: type,
    p_width_mm: 600,
    p_depth_mm: 510,
    p_sections: type === 'dishwasher' ? [] : [{ kind: 'door', leaf_count: 1, items: [] }],
    p_accessories: await mountingFor(type),
  })
  if (error) throw error
  return data as string
}

const fields = {
  get name() {
    return `Wymiary ${crypto.randomUUID()}`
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
const item = (cabinet_id: string, size: { width_mm?: number; depth_mm?: number } = {}) => ({ cabinet_id, wall: null, offset_mm: null, island_side: null, height_mm: null, ...size })

const newQuote = async () => (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  lower = await cabinet('lower')
  dishwasher = await cabinet('dishwasher')
})

describe('per-item width and depth', () => {
  test('a project cabinet keeps its own width and depth; omitted ones stay empty; copies keep them', async () => {
    const id = await newQuote()
    const items = [item(lower, { width_mm: 450, depth_mm: 330 }), item(lower), item(dishwasher, { width_mm: 450 })]
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: items })).error).toBeNull()
    const saved = await admin.from('quote_items').select('position, width_mm, depth_mm').eq('quote_id', id).order('position')
    expect(saved.data).toEqual([
      { position: 1, width_mm: 450, depth_mm: 330 },
      { position: 2, width_mm: null, depth_mm: null },
      { position: 3, width_mm: 450, depth_mm: null },
    ])
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    const copied = await admin.from('quote_items').select('width_mm, depth_mm').eq('quote_id', copy).order('position')
    expect(copied.data).toEqual([
      { width_mm: 450, depth_mm: 330 },
      { width_mm: null, depth_mm: null },
      { width_mm: 450, depth_mm: null },
    ])
    const row = await admin.from('quotes').select(QUOTE_COLUMNS).eq('id', id).single()
    expect(row.error).toBeNull()
    const quoteItems = (row.data as unknown as { quote_items: { position: number; width_mm: number | null; depth_mm: number | null }[] }).quote_items
    expect(quoteItems.find((i) => i.position === 1)).toMatchObject({ width_mm: 450, depth_mm: 330 })
  })

  test('width and depth follow the dictionary ranges', async () => {
    const id = await newQuote()
    for (const size of [{ width_mm: 149 }, { width_mm: 1201 }, { depth_mm: 199 }, { depth_mm: 801 }]) {
      expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [item(lower, size)] })).error?.code).toBe('23514')
    }
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [item(lower, { width_mm: 150, depth_mm: 800 }), item(lower, { width_mm: 1200, depth_mm: 200 })] })).error).toBeNull()
  })

  test('a dishwasher takes its own width but never its own depth', async () => {
    const id = await newQuote()
    const refused = await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [item(dishwasher, { depth_mm: 560 })] })
    expect(refused.error?.code).toBe('23514')
    expect(refused.error?.message).toMatch('fixed depth')
  })
})
