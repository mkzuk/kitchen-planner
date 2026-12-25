import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
const door = [{ kind: 'door', leaf_count: 1, items: [] }]

let admin: SupabaseClient
let plate: string

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: `Okleiny ${crypto.randomUUID()}`,
  client_name: '',
  client_phone: '',
  client_address: '',
  plate_category_id: null,
  worktop_category_id: null,
  worktop_m: 0,
  coefficient: 2,
  discount_pct: 0,
  lower_height_mm: 720,
  upper_height_mm: 720,
  room_width_mm: 4000,
  room_length_mm: 3000,
  room_height_mm: 2600,
  price_date: '2026-10-01',
  island_x_mm: null,
  island_y_mm: null,
  island_rotation: 0,
  ...overrides,
})

const cabinet = async (edges: unknown) =>
  admin.rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: 'lower',
    p_width_mm: 600,
    p_depth_mm: 510,
    p_sections: door,
    p_accessories: await mountingFor('lower'),
    p_edge_banding: edges,
  })

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  plate = (await service().from('plate_categories').insert({ name: unique('Płyta'), price: 80, vat_rate: 23 }).select('id').single()).data!.id
})

describe('edge banding overrides of a cabinet', () => {
  test('are stored per part type with 0–2 edges along each dimension', async () => {
    const { data: id, error } = await cabinet({ bok: [2, 2], polka: [0, 0] })
    expect(error).toBeNull()
    expect((await admin.from('cabinets').select('edge_banding').eq('id', id).single()).data).toEqual({ edge_banding: { bok: [2, 2], polka: [0, 0] } })
    const { data: plain } = await admin.rpc('create_cabinet', {
      p_name: unique('Szafka'),
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 510,
      p_sections: door,
      p_accessories: await mountingFor('lower'),
    })
    expect((await admin.from('cabinets').select('edge_banding').eq('id', plain).single()).data).toEqual({ edge_banding: {} })
    const box = { bok_skrzynki: [0, 2], przod_skrzynki: [1, 0], tyl_skrzynki: [0, 0], dno_skrzynki: [1, 1], dno_szuflady: [0, 0] }
    const { data: wooden, error: woodenError } = await cabinet(box)
    expect(woodenError).toBeNull()
    expect((await admin.from('cabinets').select('edge_banding').eq('id', wooden).single()).data).toEqual({ edge_banding: box })
  })

  test('reject unknown parts and edge counts outside 0–2', async () => {
    for (const bad of [{ bok: [3, 0] }, { bok: [-1, 0] }, { bok: [1] }, { bok: ['a', 1] }, { nogi: [1, 1] }, [1, 1]]) {
      expect((await cabinet(bad)).error, JSON.stringify(bad)).not.toBeNull()
    }
  })
})

describe('service prices of a quote', () => {
  test('come from the defaults, are saved and copied with the quote, and older callers keep them', async () => {
    await service().from('furniture_settings').update({ edge_banding_price: 3.5, pvc_edge_price: 1.2, panel_cutting_price: 4, vat_services: 8 }).eq('id', true)
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    const read = async (q: string) =>
      (await admin.from('quotes').select('edge_banding_price, pvc_edge_price, panel_cutting_price, services_vat_rate').eq('id', q).single()).data
    expect(await read(id)).toEqual({ edge_banding_price: 3.5, pvc_edge_price: 1.2, panel_cutting_price: 4, services_vat_rate: 8 })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ edge_banding_price: 6, pvc_edge_price: 1, panel_cutting_price: 4.5 }), p_items: [] })).error).toBeNull()
    expect(await read(id)).toMatchObject({ edge_banding_price: 6, pvc_edge_price: 1, panel_cutting_price: 4.5 })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [] })).error).toBeNull()
    expect(await read(id)).toMatchObject({ edge_banding_price: 6, pvc_edge_price: 1, panel_cutting_price: 4.5 })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ panel_cutting_price: -1 }), p_items: [] })).error).not.toBeNull()
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    expect(await read(copy)).toEqual({ edge_banding_price: 6, pvc_edge_price: 1, panel_cutting_price: 4.5, services_vat_rate: 8 })
  })

  test('custom cabinet panels keep their banded edges, also in copies', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    const custom = [{ name: 'Obudowa', accessories: [], drawers: [], panels: [{ plate_category_id: plate, length_mm: 2100, width_mm: 560, quantity: 2, edges_length: 2, edges_width: 1 }] }]
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [], p_custom: custom })).error).toBeNull()
    const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
    for (const q of [id, copy]) {
      const { data } = await admin.from('quote_custom_cabinets').select('quote_custom_panels(edges_length, edges_width)').eq('quote_id', q).single()
      expect(data!.quote_custom_panels).toEqual([{ edges_length: 2, edges_width: 1 }])
    }
    const bad = [{ ...custom[0], panels: [{ ...custom[0].panels[0], edges_length: 3 }] }]
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [], p_custom: bad })).error).not.toBeNull()
  })
})
