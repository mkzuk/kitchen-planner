import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let cabinet: string
let plate: string

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: `Fronty ${crypto.randomUUID()}`, client_name: '', client_phone: '', client_address: '', plate_category_id: plate, worktop_category_id: null,
  worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600,
  price_date: '2026-10-01', ...overrides,
})
const item = (materials?: unknown) => ({ cabinet_id: cabinet, wall: null, offset_mm: null, ...(materials === undefined ? {} : { materials }) })
const newQuote = async () => (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  plate = (await service().from('plate_categories').insert({ name: unique('Płyta'), price: 80, vat_rate: 23 }).select('id').single()).data!.id
  cabinet = (await admin.rpc('create_cabinet', {
    p_name: unique('Szafka'), p_cabinet_type: 'lower', p_width_mm: 600, p_depth_mm: 510,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [] }], p_accessories: await mountingFor('lower'),
  })).data as string
})

describe('front plates', () => {
  test('the dictionary starts with the front boards and HDF backs of the demo price list', async () => {
    const fronts = (await admin.from('plate_categories').select('name, sheet_length_mm, sheet_width_mm').in('name', ['Front: MDF 19 mm surowy gładki', 'Front: akryl mat'])).data!
    expect(fronts.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: 'Front: akryl mat', sheet_length_mm: 2800, sheet_width_mm: 1300 },
      { name: 'Front: MDF 19 mm surowy gładki', sheet_length_mm: 2800, sheet_width_mm: 2070 },
    ])
    const prices = await Promise.all(['Front: MDF 19 mm surowy gładki', 'Front: akryl mat', 'HDF 3 mm'].map(async (name) => {
      const id = (await admin.from('plate_categories').select('id').eq('name', name).single()).data!.id
      return Number((await admin.rpc('plate_m2_price_on', { p_item: id, p_date: '2026-10-01' })).data)
    }))
    expect(prices.map((p) => Math.round(p * 100) / 100)).toEqual([95, 385, 15])
  })

  test('glass and mirror finishes became front plates ordered to size, priced per m² with their price history; other finishes did not', async () => {
    const history = async (table: string, id: string) =>
      (await service().from(table).select('price, valid_from, is_active').eq('item_id', id).order('valid_from')).data!.map((p) => ({ ...p, price: Number(p.price) }))
    for (const [name, price] of [['Witryna — szkło', 215], ['Szkło', 130], ['Lustro', 155]] as const) {
      const finish = (await service().from('front_finishes').select('id, vat_rate, is_active').eq('name', name).single()).data!
      const plate = (await admin.from('plate_categories').select('id, kind, no_banding, needs_lacquer, vat_rate, is_active, price:current_price').eq('name', name).single()).data!
      expect({ ...plate, id: undefined, price: Number(plate.price) }).toEqual({ id: undefined, kind: 'front', no_banding: true, needs_lacquer: false, vat_rate: finish.vat_rate, is_active: finish.is_active, price })
      expect(await history('plate_prices', plate.id)).toEqual(await history('front_finish_prices', finish.id))
    }
    expect((await admin.from('plate_categories').select('name').in('name', ['Lakier jednostronny gładki mat', 'Ramka alu — typ 1', 'Witryna — dopłata'])).data).toEqual([])
  })

  test('a plate needs lacquering or skips banding only when flagged; settings.edit changes the flags', async () => {
    const { data: created } = await admin.from('plate_categories').insert({ name: unique('Front'), price: 120, vat_rate: 23, kind: 'front', needs_lacquer: true }).select('id, needs_lacquer, no_banding').single()
    expect({ ...created, id: undefined }).toEqual({ id: undefined, needs_lacquer: true, no_banding: false })
    const { data: updated } = await admin.from('plate_categories').update({ needs_lacquer: false, no_banding: true }).eq('id', created!.id).select('needs_lacquer, no_banding')
    expect(updated).toEqual([{ needs_lacquer: false, no_banding: true }])
    expect((await admin.from('plate_categories').select('needs_lacquer, no_banding').eq('id', plate).single()).data).toEqual({ needs_lacquer: false, no_banding: false })
  })

  test('projects saved earlier with finish keys in their materials still save', async () => {
    const finish = (await service().from('front_finishes').select('id').eq('name', 'Lakier jednostronny gładki mat').single()).data!.id
    const own = { finish, part_finishes: { 'Drzwi#1': finish } }
    const id = await newQuote()
    const save = await admin.rpc('save_quote', { p_id: id, p_fields: fields({ group_materials: { upper: { finish } } }), p_items: [item(own)] })
    expect(save.error).toBeNull()
    expect((await admin.from('quote_items').select('materials').eq('quote_id', id)).data).toEqual([{ materials: own }])
  })
})
