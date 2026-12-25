import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { QUOTE_COLUMNS } from '../../src/admin/quotes/api'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient, testDb } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let lower: string

const fields = {
  get name() {
    return `Prowadnice ${crypto.randomUUID()}`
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
const item = (extra: Record<string, unknown> = {}) => ({ cabinet_id: lower, wall: null, offset_mm: null, island_side: null, height_mm: null, ...extra })
const newQuote = async () => (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
const save = (id: string, items: unknown[]) => admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: items })
const limits = async (id: string) => (await admin.from('quote_items').select('slide_mm').eq('quote_id', id).order('position')).data?.map((r) => r.slide_mm)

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
  lower = data as string
})

describe('per-item slide limit', () => {
  test('the column is empty unless set and takes only a standard slide length', async () => {
    const id = await newQuote()
    expect((await save(id, [item()])).error).toBeNull()
    expect(await limits(id)).toEqual([null])
    const set = (mm: number | null) => testDb().query('update public.quote_items set slide_mm = $1 where quote_id = $2', [mm, id])
    for (const mm of [300, 350, 400, 450, 500, 550, 600, null]) await expect(set(mm)).resolves.toMatchObject({ rowCount: 1 })
    for (const mm of [0, 250, 299, 325, 601, 650]) await expect(set(mm)).rejects.toMatchObject({ code: '23514' })
  })

  test('saving stores the limit of each cabinet and clears it when left out; a copy and the app select carry it', async () => {
    const id = await newQuote()
    expect((await save(id, [item({ slide_mm: 400 }), item(), item({ slide_mm: null }), item({ slide_mm: 600 })])).error).toBeNull()
    expect(await limits(id)).toEqual([400, null, null, 600])
    const row = await admin.from('quotes').select(QUOTE_COLUMNS).eq('id', id).single()
    expect(row.error).toBeNull()
    const loaded = (row.data as unknown as { quote_items: { position: number; slide_mm: number | null }[] }).quote_items
    expect([...loaded].sort((a, b) => a.position - b.position).map((i) => i.slide_mm)).toEqual([400, null, null, 600])
    const { data: copy, error } = await admin.rpc('copy_quote', { p_id: id })
    expect(error).toBeNull()
    expect(await limits(copy as string)).toEqual([400, null, null, 600])
    expect((await save(id, [item(), item({ slide_mm: 300 })])).error).toBeNull()
    expect(await limits(id)).toEqual([null, 300])
    expect(await limits(copy as string)).toEqual([400, null, null, 600])
  })

  test('saving refuses a limit that is not a standard slide length and keeps what was saved', async () => {
    const id = await newQuote()
    expect((await save(id, [item({ slide_mm: 450 })])).error).toBeNull()
    for (const slide_mm of [0, 250, 425, 650]) {
      const refused = await save(id, [item(), item({ slide_mm })])
      expect(refused.error?.code).toBe('23514')
      expect(refused.error?.message).toMatch('slide limit is one of')
    }
    expect(await limits(id)).toEqual([450])
  })
})
