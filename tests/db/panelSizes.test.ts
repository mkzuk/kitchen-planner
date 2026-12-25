import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { QUOTE_COLUMNS } from '../../src/admin/quotes/api'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let lower: string
let other: string

const cabinet = async (type: string) => {
  const { data, error } = await service().rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: type,
    p_width_mm: 600,
    p_depth_mm: 510,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
    p_accessories: await mountingFor(type),
  })
  if (error) throw error
  return data as string
}

const fields = {
  get name() {
    return `Formatki ${crypto.randomUUID()}`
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
const item = (cabinet_id: string, materials: Record<string, unknown>, size: Record<string, number | null> = {}) => ({ cabinet_id, wall: null, offset_mm: null, island_side: null, height_mm: null, materials, ...size })

const newQuote = async () => (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  lower = await cabinet('lower')
  other = await cabinet('lower')
})

const frozen = { panels: { 'Bok#1': { dims: [700, 500] }, 'Półka#1': { dims: [564, 480] } }, panels_frozen: true }
const save = (id: string, items: unknown[]) => admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: items })

describe('panel sizes of a project cabinet', () => {
  test('panel sizes and the frozen flag are saved and read back; malformed ones are refused', async () => {
    const id = await newQuote()
    expect((await save(id, [item(lower, frozen)])).error).toBeNull()
    const row = await admin.from('quotes').select(QUOTE_COLUMNS).eq('id', id).single()
    expect(row.error).toBeNull()
    expect((row.data as unknown as { quote_items: { materials: unknown }[] }).quote_items[0].materials).toEqual(frozen)
    const many = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`Półka#${i + 1}`, { dims: [500, 400] }]))
    const bad: unknown[] = [
      { panels_frozen: false },
      { panels_frozen: 'true' },
      { panels: [] },
      { panels: many },
      { panels: { 'Bok#1': [700, 500] } },
      { panels: { 'Bok#1': { dims: [700] } } },
      { panels: { 'Bok#1': { dims: [700, 500, 18] } } },
      { panels: { 'Bok#1': { dims: [0, 500] } } },
      { panels: { 'Bok#1': { dims: [5001, 500] } } },
      { panels: { 'Bok#1': { dims: [700.5, 500] } } },
      { panels: { 'Bok#1': { dims: ['700', 500] } } },
      { panels: { 'Bok#1': { dims: [700, 500], edges: [1, 1] } } },
    ]
    for (const materials of bad) expect((await save(id, [item(lower, materials as Record<string, unknown>)])).error?.code, JSON.stringify(materials)).toBe('23514')
    expect((await save(id, [item(lower, { panels: { 'Bok#1': { dims: [1, 5000] } } })])).error).toBeNull()
  })

  test('a frozen cabinet keeps its width, depth and height until its panels are restored, wherever it moves', async () => {
    const id = await newQuote()
    const edited = { ...frozen, panels: { ...frozen.panels, 'Półka#1': { dims: [500, 480] } } }
    expect((await save(id, [item(lower, frozen, { width_mm: 500 })])).error).toBeNull()
    for (const size of [{ width_mm: 450 }, { width_mm: null }, { width_mm: 500, depth_mm: 400 }, { width_mm: 500, height_mm: 760 }]) {
      expect((await save(id, [item(lower, frozen, size)])).error?.message, JSON.stringify(size)).toMatch(/hand-edited panels/)
    }
    expect((await save(id, [item(lower, {}, { width_mm: 400 }), item(lower, frozen, { width_mm: 450 })])).error?.message).toMatch(/hand-edited panels/)
    expect((await save(id, [item(lower, {}, { width_mm: 400 }), item(lower, frozen, { width_mm: 500 })])).error).toBeNull()
    expect((await save(id, [item(lower, edited, { width_mm: 450 })])).error).toBeNull()
    expect((await save(id, [item(other, frozen, { width_mm: 450 }), item(lower, edited, { width_mm: 450 })])).error).toBeNull()
    expect((await save(id, [item(lower, {}, { width_mm: 300 }), item(other, frozen, { width_mm: 450 })])).error).toBeNull()
  })

  test('two frozen copies of one cabinet with different sizes can be deleted and swapped, but neither resized', async () => {
    const id = await newQuote()
    expect((await save(id, [item(lower, frozen, { width_mm: 400 }), item(lower, frozen, { width_mm: 300 })])).error).toBeNull()
    expect((await save(id, [item(lower, frozen, { width_mm: 300 }), item(lower, frozen, { width_mm: 400 })])).error).toBeNull()
    expect((await save(id, [item(lower, frozen, { width_mm: 400 })])).error).toBeNull()
    expect((await save(id, [item(lower, frozen, { width_mm: 300 })])).error?.message).toMatch(/hand-edited panels/)
    expect((await save(id, [item(lower, frozen, { width_mm: 400 }), item(lower, frozen, { width_mm: 300 })])).error?.message).toMatch(/hand-edited panels/)
  })
})
