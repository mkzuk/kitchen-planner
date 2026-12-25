import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let lower: string
let upper: string

const cabinet = async (type: string, depth: number) =>
  (
    await service().rpc('create_cabinet', {
      p_name: unique('Szafka'),
      p_cabinet_type: type,
      p_width_mm: 600,
      p_depth_mm: depth,
      p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
      p_accessories: await mountingFor(type),
    })
  ).data as string

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: `Z wyspą ${crypto.randomUUID()}`,
  client_name: '',
  client_phone: '',
  client_address: '',
  plate_category_id: null,
  worktop_category_id: null,
  worktop_m: 0,
  coefficient: 2,
  lower_height_mm: 720,
  upper_height_mm: 720,
  room_width_mm: 5000,
  room_length_mm: 4000,
  room_height_mm: 2600,
  price_date: '2026-10-01',
  island_x_mm: 2500,
  island_y_mm: 2000,
  island_rotation: 90,
  ...overrides,
})

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  lower = await cabinet('lower', 510)
  upper = await cabinet('upper', 350)
})

describe('kitchen island', () => {
  test('a quote stores one island and lower cabinets on its sides; copies keep it', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    const items = [
      { cabinet_id: lower, wall: null, offset_mm: null, island_side: 'a' },
      { cabinet_id: lower, wall: null, offset_mm: null, island_side: 'c' },
      { cabinet_id: lower, wall: 'north', offset_mm: 0, island_side: null },
    ]
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: items })).error).toBeNull()
    const quote = await admin
      .from('quotes')
      .select('island_x_mm, island_y_mm, island_rotation, quote_items(position, island_side, wall)')
      .eq('id', id)
      .order('position', { referencedTable: 'quote_items' })
      .single()
    expect(quote.data).toEqual({
      island_x_mm: 2500,
      island_y_mm: 2000,
      island_rotation: 90,
      quote_items: [
        { position: 1, island_side: 'a', wall: null },
        { position: 2, island_side: 'c', wall: null },
        { position: 3, island_side: null, wall: 'north' },
      ],
    })
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    const copied = await admin.from('quotes').select('island_x_mm, island_rotation, quote_items(island_side)').eq('id', copy).single()
    expect(copied.data).toMatchObject({ island_x_mm: 2500, island_rotation: 90 })
    expect(copied.data!.quote_items.map((i: { island_side: string | null }) => i.island_side).sort()).toEqual(['a', 'c', null])
  })

  test('no island, a wrong rotation, wall plus island, or a non-lower cabinet on the island is refused', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    const onIsland = (cabinet_id: string, extra: Record<string, unknown> = {}) => ({ cabinet_id, wall: null, offset_mm: null, island_side: 'a', ...extra })
    for (const [f, items] of [
      [fields({ island_rotation: 45 }), []],
      [fields({ island_x_mm: null }), []],
      [fields({ island_x_mm: null, island_y_mm: null }), [onIsland(lower)]],
      [fields(), [onIsland(lower, { wall: 'north', offset_mm: 0 })]],
      [fields(), [onIsland(lower, { island_side: 'e' })]],
      [fields(), [onIsland(upper)]],
    ] as const) {
      expect((await admin.rpc('save_quote', { p_id: id, p_fields: f, p_items: [...items] })).error, JSON.stringify([f, items])).not.toBeNull()
    }
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [onIsland(upper)] })).error?.code).toBe('P0I01')
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ island_x_mm: null, island_y_mm: null }), p_items: [] })).error).toBeNull()
  })
})
