import { readFileSync } from 'node:fs'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { accessoryTypeId, adminClient, createTestUser, signedInClient, snapshotSharedRows, testDb } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

async function carpenter() {
  const user = await createTestUser()
  await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  return { id: user.id, client: await signedInClient(user.email, user.password) }
}

const setDefault = (permission: string, enabled: boolean) =>
  service().from('role_permissions').upsert({ permission, enabled }, { onConflict: 'permission' })

let admin: SupabaseClient
let restore: () => Promise<void>

beforeAll(async () => {
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

beforeEach(async () => {
  restore = await snapshotSharedRows()
  await service().from('furniture_settings').delete().eq('id', true)
  await service().from('furniture_settings').insert({ id: true, vat_accessories: 23, vat_plates: 23 })
  await setDefault('settings.view', true)
  await setDefault('settings.edit', false)
  await setDefault('accessories.edit', false)
  await setDefault('cabinets.edit', false)
})

afterEach(async () => {
  await restore()
})

describe('furniture settings', () => {
  test('admin reads and updates VAT rates', async () => {
    expect((await admin.from('furniture_settings').update({ vat_plates: 8 }).eq('id', true)).error).toBeNull()
    const { data } = await admin.from('furniture_settings').select('vat_plates').single()
    expect(Number(data!.vat_plates)).toBe(8)
  })

  test('VAT outside 0..100 is rejected', async () => {
    for (const vat of [101, -1]) {
      expect((await admin.from('furniture_settings').update({ vat_plates: vat }).eq('id', true)).error?.code).toBe('23514')
    }
  })

  test('carpenter with settings.view reads but cannot update settings and plates', async () => {
    const plate = unique('Płyta')
    expect((await admin.from('plate_categories').insert({ name: plate, price: 80, vat_rate: 23 })).error).toBeNull()
    const { client } = await carpenter()
    expect((await client.from('furniture_settings').select('vat_plates')).data).toHaveLength(1)
    const upd = await client.from('furniture_settings').update({ vat_plates: 5 }).eq('id', true).select()
    expect(upd.data ?? []).toHaveLength(0)
    const { data } = await service().from('furniture_settings').select('vat_plates').single()
    expect(Number(data!.vat_plates)).toBe(23)
    const plates = await client.from('plate_categories').select('name').eq('name', plate)
    expect(plates.data).toHaveLength(1)
    expect((await client.from('plate_categories').insert({ name: unique('Hack'), price: 1, vat_rate: 23 })).error).not.toBeNull()
  })

  test('carpenter without settings.view sees no prices', async () => {
    await setDefault('settings.view', false)
    const name = unique('Zawias')
    expect((await admin.from('accessories').insert({ type_id: await accessoryTypeId('hinge'), name, price: 5 })).error).toBeNull()
    const { client } = await carpenter()
    for (const table of ['furniture_settings', 'plate_categories', 'accessories']) {
      const read = await client.from(table).select('*')
      expect(read.error).toBeNull()
      expect(read.data).toHaveLength(0)
    }
    const names = await client.from('accessory_names').select('name').eq('name', name)
    expect(names.data).toHaveLength(1)
  })

  test('carpenter with accessories.edit override can add an accessory', async () => {
    const { id, client } = await carpenter()
    await service().from('user_permissions').insert({ user_id: id, permission: 'accessories.edit', enabled: true })
    expect((await client.from('accessories').insert({ type_id: await accessoryTypeId('hinge'), name: unique('Zawias'), price: 3 })).error).toBeNull()
  })

  test('plate category constraints', async () => {
    const name = unique('Płyta')
    expect((await admin.from('plate_categories').insert({ name, price: 1, vat_rate: 23 })).error).toBeNull()
    expect((await admin.from('plate_categories').insert({ name: name.toUpperCase(), price: 1, vat_rate: 23 })).error?.code).toBe('23505')
    expect((await admin.from('plate_categories').insert({ name: unique('Płyta'), price: -1, vat_rate: 23 })).error?.code).toBe('23514')
    expect((await admin.from('plate_categories').insert({ name: unique('Płyta'), price: 1, vat_rate: 150 })).error?.code).toBe('23514')
  })

  test('the settings carry production norms with the spec defaults', async () => {
    const { data } = await admin
      .from('furniture_settings')
      .select('cutting_minutes, drilling_minutes, banding_m_per_hour, assembly_hours_per_day, custom_assembly_minutes, packing_minutes, external_banding_days, lacquer_days, stage_offset_days, banding_external_default, material_delivery_days, max_concurrent_productions')
      .single()
    expect(data).toEqual({
      cutting_minutes: 2, drilling_minutes: 2, banding_m_per_hour: 80, assembly_hours_per_day: 8, custom_assembly_minutes: 15, packing_minutes: 5,
      external_banding_days: 10, lacquer_days: 10, stage_offset_days: 1, banding_external_default: false, material_delivery_days: 4,
      max_concurrent_productions: 2,
    })
    for (const bad of [{ lacquer_days: 0 }, { stage_offset_days: -1 }, { stage_offset_days: 31 }, { material_delivery_days: -1 }, { material_delivery_days: 61 }, { max_concurrent_productions: 0 }, { max_concurrent_productions: 21 }]) {
      expect((await admin.from('furniture_settings').update(bad).eq('id', true)).error?.code, JSON.stringify(bad)).toBe('23514')
    }
  })

  test('minutes per panel stay within 0.1 to 120 and banding metres per hour within 1 to 2000', async () => {
    for (const bad of [{ cutting_minutes: 0.09 }, { cutting_minutes: 120.01 }, { drilling_minutes: 0 }, { drilling_minutes: 121 }, { banding_m_per_hour: 0.99 }, { banding_m_per_hour: 2000.01 }]) {
      expect((await admin.from('furniture_settings').update(bad).eq('id', true)).error?.code, JSON.stringify(bad)).toBe('23514')
    }
    const edges = [{ cutting_minutes: 0.1, drilling_minutes: 120, banding_m_per_hour: 1 }, { cutting_minutes: 120, drilling_minutes: 0.1, banding_m_per_hour: 2000 }, { cutting_minutes: 1.25, drilling_minutes: 2.5, banding_m_per_hour: 72.25 }]
    for (const good of edges) {
      const { data, error } = await admin.from('furniture_settings').update(good).eq('id', true).select('cutting_minutes, drilling_minutes, banding_m_per_hour').single()
      expect(error, JSON.stringify(good)).toBeNull()
      expect(data).toEqual(good)
    }
  })

  test('packing minutes per cabinet stay within 0.1 to 120 and may be a fraction', async () => {
    for (const bad of [{ packing_minutes: 0.09 }, { packing_minutes: 0 }, { packing_minutes: 120.01 }, { packing_minutes: -5 }]) {
      expect((await admin.from('furniture_settings').update(bad).eq('id', true)).error?.code, JSON.stringify(bad)).toBe('23514')
    }
    for (const good of [{ packing_minutes: 0.1 }, { packing_minutes: 120 }, { packing_minutes: 7.25 }]) {
      const { data, error } = await admin.from('furniture_settings').update(good).eq('id', true).select('packing_minutes').single()
      expect(error, JSON.stringify(good)).toBeNull()
      expect(data).toEqual(good)
    }
  })

  test('the per-day norms stay readable for a frontend that still selects them', async () => {
    const { data, error } = await admin.from('furniture_settings').select('cutting_per_day, drilling_per_day, banding_m_per_day').single()
    expect(error).toBeNull()
    expect(data).toEqual({ cutting_per_day: 40, drilling_per_day: 40, banding_m_per_day: 60 })
  })

  test('the migration keeps the defaults for default per-day norms and converts customised ones to the same plan', async () => {
    const convert = readFileSync('supabase/migrations/20261224100000_norms_in_minutes.sql', 'utf8').match(/update public\.furniture_settings[^;]*;/)![0]
    const cases = [
      [[40, 40, 60, 8], [2, 2, 80]],
      [[40, 40, 60, 6], [2, 2, 80]],
      [[50, 30, 90, 7.5], [9, 15, 12]],
      [[40, 7, 60, 8], [2, 68.57, 80]],
      [[96, 40, 125.5, 8], [5, 2, 15.69]],
      [[10000, 1, 0.5, 8], [0.1, 120, 1]],
      [[1, 10000, 9999.99, 1], [60, 0.1, 2000]],
    ]
    const client = await testDb().connect()
    try {
      await client.query('begin')
      for (const [old, expected] of cases) {
        await client.query('update public.furniture_settings set cutting_per_day = $1, drilling_per_day = $2, banding_m_per_day = $3, assembly_hours_per_day = $4, cutting_minutes = 33, drilling_minutes = 33, banding_m_per_hour = 33', old)
        await client.query(convert)
        const { rows } = await client.query('select cutting_minutes, drilling_minutes, banding_m_per_hour from public.furniture_settings')
        expect(Object.values(rows[0]).map(Number), JSON.stringify(old)).toEqual(expected)
      }
    } finally {
      await client.query('rollback')
      client.release()
    }
  })

  test('the wholesaler order time moves from the old default of 5 days to 10 and keeps a customised value', async () => {
    const convert = readFileSync('supabase/migrations/20261227100000_wholesaler_cutting.sql', 'utf8').match(/update public\.furniture_settings[^;]*;/)![0]
    const client = await testDb().connect()
    try {
      await client.query('begin')
      for (const [old, expected] of [[5, 10], [7, 7], [10, 10], [14, 14]]) {
        await client.query('update public.furniture_settings set external_banding_days = $1', [old])
        await client.query(convert)
        const { rows } = await client.query('select external_banding_days from public.furniture_settings')
        expect(rows[0].external_banding_days, String(old)).toBe(expected)
      }
    } finally {
      await client.query('rollback')
      client.release()
    }
  })

  test('accessories get a VAT rate defaulting to 23', async () => {
    const { data, error } = await admin.from('accessories').insert({ type_id: await accessoryTypeId('hinge'), name: unique('Nóżka'), price: 4 }).select('vat_rate').single()
    expect(error).toBeNull()
    expect(Number(data!.vat_rate)).toBe(23)
  })
})

describe('worktop categories', () => {
  test('constraints and default worktop VAT', async () => {
    const name = unique('Blat')
    expect((await admin.from('worktop_categories').insert({ name, price: 250, vat_rate: 23 })).error).toBeNull()
    expect((await admin.from('worktop_categories').insert({ name: name.toLowerCase(), price: 1, vat_rate: 23 })).error?.code).toBe('23505')
    expect((await admin.from('worktop_categories').insert({ name: unique('Blat'), price: -1, vat_rate: 23 })).error?.code).toBe('23514')
    const { data } = await admin.from('furniture_settings').select('vat_worktops').single()
    expect(Number(data!.vat_worktops)).toBe(23)
  })

  test('carpenter access follows settings permissions', async () => {
    const name = unique('Blat')
    await admin.from('worktop_categories').insert({ name, price: 300, vat_rate: 23 })
    const { client } = await carpenter()
    expect((await client.from('worktop_categories').select('name').eq('name', name)).data).toHaveLength(1)
    expect((await client.from('worktop_categories').insert({ name: unique('Hack'), price: 1, vat_rate: 23 })).error).not.toBeNull()
    await setDefault('settings.view', false)
    expect((await client.from('worktop_categories').select('name').eq('name', name)).data).toHaveLength(0)
  })
})

describe('quote coefficient', () => {
  test('column default fills rows written without the coefficient', async () => {
    await service().from('furniture_settings').delete().eq('id', true)
    expect((await service().from('furniture_settings').insert({ id: true, vat_accessories: 23, vat_plates: 23 })).error).toBeNull()
    const { data } = await service().from('furniture_settings').select('quote_coefficient').single()
    expect(Number(data!.quote_coefficient)).toBe(2.5)
  })

  test('defaults to 2.5, must be positive, carpenter cannot change it', async () => {
    const { data } = await admin.from('furniture_settings').select('quote_coefficient').single()
    expect(Number(data!.quote_coefficient)).toBe(2.5)
    expect((await admin.from('furniture_settings').update({ quote_coefficient: 0 }).eq('id', true)).error?.code).toBe('23514')
    expect((await admin.from('furniture_settings').update({ quote_coefficient: 2.75 }).eq('id', true).select()).data).toHaveLength(1)
    const { client } = await carpenter()
    const upd = await client.from('furniture_settings').update({ quote_coefficient: 9 }).eq('id', true).select()
    expect(upd.data ?? []).toHaveLength(0)
  })

  test('external service default prices start at 0, cannot be negative and only editors change them', async () => {
    const { data } = await admin.from('furniture_settings').select('edge_banding_price, panel_cutting_price').single()
    expect(data).toEqual({ edge_banding_price: 0, panel_cutting_price: 0 })
    expect((await admin.from('furniture_settings').update({ edge_banding_price: -1 }).eq('id', true)).error?.code).toBe('23514')
    expect((await admin.from('furniture_settings').update({ edge_banding_price: 3.5, panel_cutting_price: 2 }).eq('id', true).select()).data).toHaveLength(1)
    const { client } = await carpenter()
    expect((await client.from('furniture_settings').update({ panel_cutting_price: 9 }).eq('id', true).select()).data ?? []).toHaveLength(0)
  })
})
