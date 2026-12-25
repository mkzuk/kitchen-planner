import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient

const fields = (extra: Record<string, unknown> = {}) => ({
  name: unique('Kolory'),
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
const colors = async (id: string) => (await admin.from('quotes').select('material_colors').eq('id', id).single()).data!.material_colors

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('material colours of a project', () => {
  test('a project keeps colours per role for itself and its cabinet groups; older callers keep them and copies take them along', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    expect(await colors(id)).toEqual({})
    const chosen = { project: { carcass: '#ffffff', front: '#2f5a4b' }, upper: { front: '#c8a97e' } }
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ material_colors: chosen }), p_items: [] })).error).toBeNull()
    expect(await colors(id)).toEqual(chosen)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [] })).error).toBeNull()
    expect(await colors(id)).toEqual(chosen)
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect(await colors(copy)).toEqual(chosen)
  })

  test('invalid colours are refused', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    for (const bad of [[], { side: { front: '#ffffff' } }, { project: { finish: '#ffffff' } }, { project: { front: 'white' } }, { project: { front: '#FFF' } }, { project: [] }]) {
      expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ material_colors: bad }), p_items: [] })).error, JSON.stringify(bad)).not.toBeNull()
    }
    expect(await colors(id)).toEqual({})
  })
})
