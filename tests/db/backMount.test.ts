import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { QUOTE_COLUMNS } from '../../src/admin/quotes/api'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let lower: string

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
    return `Plecy ${crypto.randomUUID()}`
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
const item = (cabinet_id: string, materials: Record<string, unknown>) => ({ cabinet_id, wall: null, offset_mm: null, island_side: null, height_mm: null, materials })

const newQuote = async () => (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  lower = await cabinet('lower')
})

describe('back mounting of a project cabinet', () => {
  test('overlay and inset are saved and read back; other values are refused', async () => {
    const id = await newQuote()
    const items = [item(lower, { back_mount: 'overlay' }), item(lower, { back_mount: 'inset' })]
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: items })).error).toBeNull()
    const row = await admin.from('quotes').select(QUOTE_COLUMNS).eq('id', id).single()
    expect(row.error).toBeNull()
    const saved = (row.data as unknown as { quote_items: { position: number; materials: unknown }[] }).quote_items.sort((a, b) => a.position - b.position)
    expect(saved.map((i) => i.materials)).toEqual([{ back_mount: 'overlay' }, { back_mount: 'inset' }])
    for (const bad of ['x', 1]) {
      expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [item(lower, { back_mount: bad })] })).error?.code, String(bad)).toBe('23514')
    }
  })

  test('the project and its cabinet groups keep their own mounting, which is copied with the project; other values are refused', async () => {
    const id = await newQuote()
    expect((await admin.from('quotes').select('back_mount').eq('id', id).single()).data).toEqual({ back_mount: 'overlay' })
    const groups = { lower: { back_mount: 'overlay' }, upper: { back_mount: 'inset' } }
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: { ...fields, back_mount: 'inset', group_materials: groups }, p_items: [item(lower, {})] })).error).toBeNull()
    const saved = await admin.from('quotes').select(QUOTE_COLUMNS).eq('id', id).single()
    expect(saved.error).toBeNull()
    expect(saved.data).toMatchObject({ back_mount: 'inset', group_materials: groups })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [] })).error).toBeNull()
    expect((await admin.from('quotes').select('back_mount').eq('id', id).single()).data).toEqual({ back_mount: 'inset' })

    const copy = (await admin.rpc('copy_quote', { p_id: id })).data as string
    expect((await admin.from('quotes').select('back_mount, group_materials').eq('id', copy).single()).data).toEqual({ back_mount: 'inset', group_materials: {} })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: { ...fields, group_materials: groups }, p_items: [] })).error).toBeNull()
    const copied = (await admin.rpc('copy_quote', { p_id: id })).data as string
    expect((await admin.from('quotes').select('back_mount, group_materials').eq('id', copied).single()).data).toEqual({ back_mount: 'inset', group_materials: groups })

    for (const bad of ['x', 'hdf']) {
      expect((await admin.rpc('save_quote', { p_id: id, p_fields: { ...fields, back_mount: bad }, p_items: [] })).error?.code, bad).toBe('23514')
      expect((await admin.rpc('save_quote', { p_id: id, p_fields: { ...fields, group_materials: { lower: { back_mount: bad } } }, p_items: [] })).error?.code, bad).toBe('23514')
    }
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: { ...fields, group_materials: { lower: { back_mount: 1 } } }, p_items: [] })).error?.code).toBe('23514')
  })
})
