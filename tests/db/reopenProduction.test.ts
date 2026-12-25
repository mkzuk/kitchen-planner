import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let superuser: SupabaseClient
let cabinet: string
const owners: string[] = []

const newAdmin = async (flagged = false) => {
  const email = `admin-${crypto.randomUUID()}@example.com`
  const { userId } = await seedAdmin(service(), email, 'Haslo-123456')
  if (flagged) {
    const { error } = await service().from('profiles').update({ is_superuser: true }).eq('id', userId)
    if (error) throw error
  }
  owners.push(userId)
  return signedInClient(email, 'Haslo-123456')
}

const setModule = async (enabled: boolean) => {
  const { error } = await service().from('app_modules').update({ enabled }).eq('module', 'production')
  if (error) throw error
}

const fields = () => ({
  name: unique('Wznowienie'),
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
})

const totals = { cutting: 112, drilling: 112, banding: 90, assembly: 14, packing: 14 } as const
const stages = [
  { stage: 'cutting', kind: 'workshop', total: totals.cutting, planned_start: '2026-11-02', planned_end: '2026-11-04' },
  { stage: 'banding', kind: 'workshop', total: totals.banding, planned_start: '2026-11-03', planned_end: '2026-11-05' },
  { stage: 'drilling', kind: 'workshop', total: totals.drilling, planned_start: '2026-11-04', planned_end: '2026-11-06' },
  { stage: 'assembly', kind: 'workshop', total: totals.assembly, total_minutes: 210, planned_start: '2026-11-05', planned_end: '2026-11-09' },
  { stage: 'packing', kind: 'workshop', total: totals.packing, planned_start: '2026-11-06', planned_end: '2026-11-10' },
]

const create = async () => {
  const id = (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
  const item = { cabinet_id: cabinet, wall: null, offset_mm: null }
  expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [item, item] })).error).toBeNull()
  return id
}
const inProduction = async () => {
  const id = await create()
  expect((await admin.rpc('complete_quote', { p_id: id })).error).toBeNull()
  expect((await admin.rpc('start_production', { p_id: id, p_banding_external: false, p_stages: stages })).error).toBeNull()
  return id
}
const progress = (id: string, stage: string, done: number) => admin.rpc('set_stage_progress', { p_id: id, p_stage: stage, p_done: done })
const produced = async () => {
  const id = await inProduction()
  for (const [stage, total] of Object.entries(totals)) expect((await progress(id, stage, total)).error).toBeNull()
  expect((await quote(id)).status).toBe('produced')
  return id
}
const reopen = (id: string, client = admin) => client.rpc('reopen_production', { p_id: id })
const quote = async (id: string) =>
  (await service().from('quotes').select('status, produced_at, production_started_at, frozen_prices').eq('id', id).single()).data!
const snapshot = async (id: string) => ({
  production: (await service().from('productions').select('*').eq('quote_id', id)).data,
  stages: (await service().from('production_stages').select('*').eq('quote_id', id).order('stage')).data,
  progress: (await service().from('production_progress').select('*').eq('quote_id', id).order('id')).data,
})

beforeAll(async () => {
  await ensureSharedDefaults()
  admin = await newAdmin()
  superuser = await newAdmin(true)
  const { data, error } = await service().rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: 'lower',
    p_width_mm: 600,
    p_depth_mm: 510,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
    p_accessories: await mountingFor('lower'),
    p_assembly_minutes: 20,
  })
  if (error) throw error
  cabinet = data as string
})

afterEach(async () => {
  await setModule(true)
})

afterAll(async () => {
  const { error } = await service().from('quotes').delete().in('created_by', owners)
  if (error) throw error
})

describe('reopen_production', () => {
  test('an admin reopens a produced realization without touching its stages, progress or prices', async () => {
    const id = await produced()
    const before = await quote(id)
    const kept = await snapshot(id)
    expect((await reopen(id)).error).toBeNull()
    const after = await quote(id)
    expect(after.status).toBe('in_production')
    expect(after.produced_at).toBeNull()
    expect(after.production_started_at).toBe(before.production_started_at)
    expect(after.frozen_prices).toEqual(before.frozen_prices)
    expect(await snapshot(id)).toEqual(kept)
  })

  test('a carpenter is refused', async () => {
    const id = await produced()
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    await service().from('user_permissions').insert({ user_id: user.id, permission: 'quotes.view_all', enabled: true })
    const carpenter = await signedInClient(user.email, user.password)
    expect((await reopen(id, carpenter)).error?.code).toBe('42501')
    expect((await quote(id)).status).toBe('produced')
  })

  test('with the module off only a superuser can reopen', async () => {
    const id = await produced()
    await setModule(false)
    expect((await reopen(id)).error?.code).toBe('42501')
    expect((await quote(id)).status).toBe('produced')
    expect((await reopen(id, superuser)).error).toBeNull()
    expect((await quote(id)).status).toBe('in_production')
  })

  test('refuses projects that are not produced or are in the trash', async () => {
    const running = await inProduction()
    expect((await reopen(running)).error?.code).toBe('23514')
    const active = await create()
    expect((await reopen(active)).error?.code).toBe('23514')
    expect((await quote(active)).status).toBe('active')
    const trashed = await produced()
    expect((await service().from('quotes').update({ deleted_at: new Date().toISOString() }).eq('id', trashed)).error).toBeNull()
    expect((await reopen(trashed)).error).not.toBeNull()
    expect((await quote(trashed)).status).toBe('produced')
  })

  test('lowering any stage keeps a reopened realization open and raising it back closes it again', async () => {
    const id = await produced()
    expect((await reopen(id)).error).toBeNull()
    expect((await progress(id, 'cutting', totals.cutting - 2)).error).toBeNull()
    expect((await quote(id)).status).toBe('in_production')
    expect((await progress(id, 'cutting', totals.cutting)).error).toBeNull()
    expect((await quote(id)).status).toBe('produced')
    expect((await reopen(id)).error).toBeNull()
    expect((await progress(id, 'assembly', totals.assembly - 1)).error).toBeNull()
    expect((await quote(id)).status).toBe('in_production')
    expect((await progress(id, 'assembly', totals.assembly)).error).toBeNull()
    expect((await quote(id)).status).toBe('produced')
    expect((await reopen(id)).error).toBeNull()
    expect((await progress(id, 'packing', totals.packing - 1)).error).toBeNull()
    expect((await progress(id, 'assembly', totals.assembly - 1)).error).toBeNull()
    expect((await progress(id, 'assembly', totals.assembly)).error).toBeNull()
    expect((await quote(id)).status).toBe('in_production')
    expect((await progress(id, 'packing', totals.packing)).error).toBeNull()
    const q = await quote(id)
    expect(q.status).toBe('produced')
    expect(q.produced_at).not.toBeNull()
  })
})
