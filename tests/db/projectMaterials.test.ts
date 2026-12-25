import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let carcass: string
let hdf: string
let mdf: string
let acrylic: string
let cabinet: string

const newPlate = async (price: number, sheet: Record<string, number> = {}) =>
  (await service().from('plate_categories').insert({ name: unique('Płyta'), price, vat_rate: 23, ...sheet }).select('id').single()).data!.id

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: `Materiały ${crypto.randomUUID()}`, client_name: '', client_phone: '', client_address: '', plate_category_id: carcass, worktop_category_id: null,
  worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600,
  price_date: '2026-10-01', ...overrides,
})
const item = (materials?: unknown) => ({ cabinet_id: cabinet, wall: null, offset_mm: null, ...(materials === undefined ? {} : { materials }) })

async function newQuote() {
  return (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
}

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  ;[carcass, hdf, mdf, acrylic] = await Promise.all([newPlate(80), newPlate(12), newPlate(100), newPlate(350, { sheet_length_mm: 2800, sheet_width_mm: 1300 })])
  cabinet = (await admin.rpc('create_cabinet', {
    p_name: unique('Szafka'), p_cabinet_type: 'lower', p_width_mm: 600, p_depth_mm: 510,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [] }], p_accessories: await mountingFor('lower'),
  })).data as string
})

describe('materials of a project', () => {
  test('the project, each cabinet group and each cabinet keep their back, front and carcass materials; a copy keeps them too', async () => {
    const id = await newQuote()
    const groups = { upper: { front: acrylic }, tall: { carcass: mdf, back: hdf } }
    const own = { front: mdf, parts: { 'Bok#2': acrylic } }
    const { error } = await admin.rpc('save_quote', { p_id: id, p_fields: fields({ back_plate_id: hdf, front_plate_id: mdf, group_materials: groups }), p_items: [item(own), item()] })
    expect(error).toBeNull()
    const read = async (quote: string) => ({
      quote: (await admin.from('quotes').select('back_plate_id, front_plate_id, group_materials').eq('id', quote).single()).data,
      items: (await admin.from('quote_items').select('materials').eq('quote_id', quote).order('position')).data,
    })
    const expected = { quote: { back_plate_id: hdf, front_plate_id: mdf, group_materials: groups }, items: [{ materials: own }, { materials: {} }] }
    expect(await read(id)).toEqual(expected)
    expect(await read((await admin.rpc('copy_quote', { p_id: id })).data as string)).toEqual(expected)
  })

  test('materials must be existing plates in the known groups and roles', async () => {
    const id = await newQuote()
    const missing = crypto.randomUUID()
    for (const [f, items] of [
      [fields({ back_plate_id: missing }), [item()]],
      [fields({ group_materials: { lower: { carcass: missing } } }), [item()]],
      [fields({ group_materials: { wall: { carcass: mdf } } }), [item()]],
      [fields({ group_materials: { lower: { handle: mdf } } }), [item()]],
      [fields(), [item({ parts: { 'Bok#1': missing } })]],
      [fields(), [item({ colour: mdf })]],
    ] as const) {
      expect((await admin.rpc('save_quote', { p_id: id, p_fields: f, p_items: items })).error?.code).toBe('23514')
    }
  })

  test('a withdrawn plate stays where it is already used but cannot be newly chosen', async () => {
    const id = await newQuote()
    const old = await newPlate(300)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ group_materials: { lower: { front: old } } }), p_items: [item()] })).error).toBeNull()
    await service().from('plate_categories').update({ is_active: false }).eq('id', old)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ group_materials: { lower: { front: old } } }), p_items: [item()] })).error).toBeNull()
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ front_plate_id: old, group_materials: { lower: { front: old } } }), p_items: [item()] })).error).toBeNull()
    const other = await newQuote()
    expect((await admin.rpc('save_quote', { p_id: other, p_fields: fields(), p_items: [item({ front: old })] })).error?.code).toBe('23514')
  })

  test('archiving freezes the price per m² of every plate the project uses', async () => {
    const id = await newQuote()
    await admin.rpc('save_quote', { p_id: id, p_fields: fields({ back_plate_id: hdf, group_materials: { lower: { front: mdf } } }), p_items: [item({ parts: { 'Drzwi#1': acrylic } })] })
    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    const frozen = (await admin.from('quotes').select('frozen_prices').eq('id', id).single()).data!.frozen_prices
    expect(Number(frozen.plate)).toBeCloseTo(80, 6)
    expect(Object.fromEntries(Object.entries(frozen.plates).map(([k, v]) => [k, Math.round(Number(v) * 1e6) / 1e6]))).toEqual({ [carcass]: 80, [hdf]: 12, [mdf]: 100, [acrylic]: 350 })
  })

  test('a drawer plate is kept for the project, a cabinet group and a cabinet, copied with the project, validated like the other plates and frozen on archiving', async () => {
    const id = await newQuote()
    const [white, grey, black] = await Promise.all([newPlate(40), newPlate(50), newPlate(60)])
    const read = async (quote: string) => ({
      quote: (await admin.from('quotes').select('drawer_plate_id, group_materials').eq('id', quote).single()).data,
      items: (await admin.from('quote_items').select('materials').eq('quote_id', quote).order('position')).data,
    })
    expect((await read(id)).quote).toEqual({ drawer_plate_id: null, group_materials: {} })
    const groups = { upper: { drawer: grey } }
    const saved = { p_id: id, p_fields: fields({ drawer_plate_id: white, group_materials: groups }), p_items: [item({ drawer: black }), item()] }
    expect((await admin.rpc('save_quote', saved)).error).toBeNull()
    const expected = { quote: { drawer_plate_id: white, group_materials: groups }, items: [{ materials: { drawer: black } }, { materials: {} }] }
    expect(await read(id)).toEqual(expected)
    expect(await read((await admin.rpc('copy_quote', { p_id: id })).data as string)).toEqual(expected)

    const other = await newQuote()
    const missing = crypto.randomUUID()
    for (const [f, items] of [
      [fields({ drawer_plate_id: missing }), [item()]],
      [fields({ group_materials: { lower: { drawer: missing } } }), [item()]],
      [fields(), [item({ drawer: missing })]],
    ] as const) {
      expect((await admin.rpc('save_quote', { p_id: other, p_fields: f, p_items: items })).error?.code).toBe('23514')
    }
    await service().from('plate_categories').update({ is_active: false }).in('id', [white, grey, black])
    expect((await admin.rpc('save_quote', saved)).error).toBeNull()
    for (const [f, items] of [
      [fields({ drawer_plate_id: white }), [item()]],
      [fields({ group_materials: { upper: { drawer: grey } } }), [item()]],
      [fields(), [item({ drawer: black })]],
    ] as const) {
      expect((await admin.rpc('save_quote', { p_id: other, p_fields: f, p_items: items })).error?.code).toBe('23514')
    }

    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    const frozen = (await admin.from('quotes').select('frozen_prices').eq('id', id).single()).data!.frozen_prices
    expect(Object.fromEntries(Object.entries(frozen.plates).map(([k, v]) => [k, Math.round(Number(v) * 1e6) / 1e6]))).toEqual({ [carcass]: 80, [white]: 40, [grey]: 50, [black]: 60 })
  })

  test('saving a project without a drawer plate clears it', async () => {
    const id = await newQuote()
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ drawer_plate_id: mdf }), p_items: [item()] })).error).toBeNull()
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [item()] })).error).toBeNull()
    expect((await admin.from('quotes').select('drawer_plate_id').eq('id', id).single()).data).toEqual({ drawer_plate_id: null })
  })
})
