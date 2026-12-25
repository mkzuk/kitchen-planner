import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient

const create = async (accessories: { accessory_id: string; quantity: number }[]) =>
  admin.rpc('create_cabinet', {
    p_name: unique('Pawlacz'),
    p_cabinet_type: 'overhead',
    p_width_mm: 600,
    p_depth_mm: 560,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
    p_accessories: accessories,
  })

const fields = (extra: Record<string, unknown> = {}) => ({
  name: unique('Pawlacze'),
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
  ...extra,
})

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('overhead cabinets (pawlacze)', () => {
  test('a pawlacz hangs on one set of hangers, never on legs', async () => {
    expect((await create(await mountingFor('upper'))).error).toBeNull()
    expect((await create(await mountingFor('lower'))).error).not.toBeNull()
    expect((await create([])).error).not.toBeNull()
  })

  test('a pawlacz in a project stands at a wall with its own height of 150–1200 mm; materials and front types can be set for its group', async () => {
    const { data: cabinet } = await create(await mountingFor('upper'))
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    const at = (height_mm: number | null, place: Record<string, unknown> = { wall: 'north', offset_mm: 0 }) => ({ cabinet_id: cabinet, wall: null, offset_mm: null, height_mm, ...place })
    const save = (items: unknown[], extra: Record<string, unknown> = {}) => admin.rpc('save_quote', { p_id: id, p_fields: fields(extra), p_items: items })
    expect((await save([at(400)], { group_materials: { overhead: {} }, offer_group_fronts: {} })).error).toBeNull()
    for (const items of [[at(null)], [at(140)], [at(1300)], [at(400, { island_side: 'a' })]]) {
      expect((await save(items)).error, JSON.stringify(items)).not.toBeNull()
    }
    const front = (await service().from('offer_fronts').insert({ name: unique('Front'), price: 1000, vat_rate: 23 }).select('id').single()).data!.id
    expect((await save([at(400)], { offer_group_fronts: { overhead: front } })).error).toBeNull()
  })
})
