import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

const newPlate = async (fields: Record<string, unknown>) => admin.from('plate_categories').insert({ name: unique('Płyta'), vat_rate: 23, ...fields }).select('id, sheet_length_mm, sheet_width_mm').single()

describe('plate sheets', () => {
  test('a plate has a 2800 × 2070 sheet by default', async () => {
    const { data, error } = await newPlate({ price: 100 })
    expect(error).toBeNull()
    expect(data).toMatchObject({ sheet_length_mm: 2800, sheet_width_mm: 2070 })
  })

  test('sheet sizes stay between 100 and 6000 mm', async () => {
    expect((await newPlate({ price: 100, sheet_length_mm: 99 })).error).not.toBeNull()
    expect((await newPlate({ price: 100, sheet_width_mm: 6001 })).error).not.toBeNull()
    expect((await newPlate({ price: 100, sheet_length_mm: 4100, sheet_width_mm: 1300 })).error).toBeNull()
  })

  test('archiving a quote freezes the price per m² of the standard and the custom panel plates', async () => {
    const plate = (await newPlate({ price: 80 })).data!.id
    const front = (await newPlate({ price: 100, sheet_length_mm: 2800, sheet_width_mm: 1300 })).data!.id
    const { data: cabinet } = await admin.rpc('create_cabinet', {
      p_name: unique('Szafka'),
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 510,
      p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
      p_accessories: await mountingFor('lower'),
    })
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    const fields = {
      name: `Arkusze ${crypto.randomUUID()}`, client_name: '', client_phone: '', client_address: '', plate_category_id: plate, worktop_category_id: null,
      worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600,
      price_date: '2026-10-01',
    }
    const custom = [{ name: 'Obudowa', accessories: [], drawers: [], panels: [{ plate_category_id: front, length_mm: 600, width_mm: 500, quantity: 1 }] }]
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [{ cabinet_id: cabinet, wall: null, offset_mm: null }], p_custom: custom })).error).toBeNull()
    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    const frozen = (await admin.from('quotes').select('frozen_prices').eq('id', id).single()).data!.frozen_prices
    expect(Number(frozen.plate)).toBeCloseTo(80, 6)
    expect(Number(frozen.plates[front])).toBeCloseTo(100, 6)
  })
})
