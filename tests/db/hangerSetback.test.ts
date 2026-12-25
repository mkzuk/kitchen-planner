import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
const door = [{ kind: 'door', leaf_count: 1, items: [] }]

let admin: SupabaseClient

const create = async (cabinet_type: string, extra: Record<string, unknown> = {}) =>
  admin.rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: cabinet_type,
    p_width_mm: 600,
    p_depth_mm: 350,
    p_sections: door,
    p_accessories: await mountingFor(cabinet_type),
    ...extra,
  })

const setbackOf = async (id: string) => (await service().from('cabinets').select('hanger_setback_mm').eq('id', id).single()).data!.hanger_setback_mm

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('hanger setback', () => {
  test('defaults to 15 mm, also when the call omits it', async () => {
    const { data: id, error } = await create('upper')
    expect(error).toBeNull()
    expect(await setbackOf(id)).toBe(15)
    const { data: explicit, error: e2 } = await create('upper', { p_hanger_setback_mm: null })
    expect(e2).toBeNull()
    expect(await setbackOf(explicit)).toBe(15)
  })

  test('the create call stores it, within 0 to 50 mm', async () => {
    const { data: id, error } = await create('upper', { p_hanger_setback_mm: 25 })
    expect(error).toBeNull()
    expect(await setbackOf(id)).toBe(25)
    expect(await setbackOf((await create('upper', { p_hanger_setback_mm: 0 })).data)).toBe(0)
    expect(await setbackOf((await create('upper', { p_hanger_setback_mm: 50 })).data)).toBe(50)
    expect((await create('upper', { p_hanger_setback_mm: 51 })).error?.code).toBe('23514')
    expect((await create('upper', { p_hanger_setback_mm: -1 })).error?.code).toBe('23514')
  })

  test('the column itself rejects 51 mm and keeps 15 by default', async () => {
    const { data: id } = await create('upper')
    expect((await service().from('cabinets').update({ hanger_setback_mm: 51 }).eq('id', id)).error?.code).toBe('23514')
    expect(await setbackOf(id)).toBe(15)
  })

  test('the old create_cabinet call without p_hanger_setback_mm still works', async () => {
    const { data: id, error } = await admin.rpc('create_cabinet', {
      p_name: unique('Górna'),
      p_cabinet_type: 'upper',
      p_width_mm: 600,
      p_depth_mm: 350,
      p_sections: door,
      p_accessories: await mountingFor('upper'),
      p_listed: true,
      p_edge_banding: {},
      p_labels: [],
      p_assembly_minutes: 15,
      p_sink: false,
    })
    expect(error).toBeNull()
    expect(await setbackOf(id)).toBe(15)
  })
})
