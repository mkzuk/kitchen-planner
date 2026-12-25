import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { QUOTE_COLUMNS } from '../../src/admin/quotes/api'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let cabinet: string

const fields = (extra: Record<string, unknown> = {}) => ({
  name: unique('Boki'),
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
  ...extra,
})
const item = (visible_sides?: unknown) => ({ cabinet_id: cabinet, wall: null, offset_mm: null, ...(visible_sides === undefined ? {} : { visible_sides }) })
const save = (id: string, f: Record<string, unknown>, items: unknown[]) => admin.rpc('save_quote', { p_id: id, p_fields: f, p_items: items })
const newQuote = async () => (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
const state = async (id: string) =>
  (await admin.from('quotes').select('plinth_height_mm, quote_items(position, visible_sides)').eq('id', id).order('position', { referencedTable: 'quote_items' }).single()).data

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
    p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
    p_accessories: await mountingFor('lower'),
  })
  if (error) throw error
  cabinet = data as string
})

describe('visible sides and plinth', () => {
  test('a new project has a 100 mm plinth; cabinets keep their visible sides; copies keep both', async () => {
    const id = await newQuote()
    expect((await state(id))!.plinth_height_mm).toBe(100)
    expect((await save(id, fields({ plinth_height_mm: 120 }), [item('left'), item(), item('both')])).error).toBeNull()
    const expected = { plinth_height_mm: 120, quote_items: [{ position: 1, visible_sides: 'left' }, { position: 2, visible_sides: null }, { position: 3, visible_sides: 'both' }] }
    expect(await state(id)).toEqual(expected)
    expect((await save(id, fields(), [item('left'), item(), item('both')])).error).toBeNull()
    expect((await state(id))!.plinth_height_mm).toBe(120)
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect(await state(copy)).toEqual(expected)
  })

  test('invalid visible sides or plinth heights are refused', async () => {
    const id = await newQuote()
    for (const [f, items] of [
      [fields({ plinth_height_mm: -1 }), []],
      [fields({ plinth_height_mm: 301 }), []],
      [fields(), [item('top')]],
    ] as const) {
      expect((await save(id, f, [...items])).error, JSON.stringify([f, items])).not.toBeNull()
    }
    expect((await save(id, fields({ plinth_height_mm: 0 }), [])).error).toBeNull()
    expect((await state(id))!.plinth_height_mm).toBe(0)
  })

  test('a visible side can keep its own colour among the cabinet materials; invalid colours are refused', async () => {
    const id = await newQuote()
    const withMaterials = (materials: unknown) => ({ ...item('left'), materials })
    expect((await save(id, fields(), [withMaterials({ side_color: '#aa3300' })])).error).toBeNull()
    expect((await admin.from('quote_items').select('materials').eq('quote_id', id).single()).data).toEqual({ materials: { side_color: '#aa3300' } })
    for (const bad of [{ side_color: 'red' }, { side_color: '#AA3300' }, { side_color: 5 }]) {
      expect((await save(id, fields(), [withMaterials(bad)])).error, JSON.stringify(bad)).not.toBeNull()
    }
  })

  test('a project cabinet can keep its own edge banding per element; invalid banding is refused', async () => {
    const id = await newQuote()
    const edges = { bok: [2, 1], plecy: [0, 0], front: [2, 2], bok_skrzynki: [0, 0], przod_skrzynki: [2, 0], tyl_skrzynki: [1, 1], dno_skrzynki: [1, 0] }
    expect((await save(id, fields(), [{ ...item(), materials: { edges } }])).error).toBeNull()
    const { data, error } = await admin.from('quotes').select(QUOTE_COLUMNS).eq('id', id).single()
    expect(error).toBeNull()
    expect(data!.quote_items[0].materials).toEqual({ edges })
    for (const bad of [{ bok: [3, 0] }, { bok: [1.5, 0] }, { bok: ['1', 0] }, { bok: [1] }, { blat: [1, 1] }, [[1, 1]], 'bok']) {
      expect((await save(id, fields(), [{ ...item(), materials: { edges: bad } }])).error?.code, JSON.stringify(bad)).toBe('23514')
    }
  })
})

