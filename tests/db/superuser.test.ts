import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let superuser: SupabaseClient
let superuserId: string
let cabinet: string

const newAdmin = async (flagged = false) => {
  const email = `admin-${crypto.randomUUID()}@example.com`
  const { userId } = await seedAdmin(service(), email, 'Haslo-123456')
  if (flagged) {
    const { error } = await service().from('profiles').update({ is_superuser: true }).eq('id', userId)
    if (error) throw error
  }
  return { id: userId, email, client: await signedInClient(email, 'Haslo-123456') }
}

const setModule = async (enabled: boolean) => {
  const { error } = await service().from('app_modules').update({ enabled }).eq('module', 'production')
  if (error) throw error
}

const fields = () => ({
  name: unique('Superuser'),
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

const stages = [
  { stage: 'cutting', kind: 'workshop', total: 112, planned_start: '2026-11-02', planned_end: '2026-11-04' },
  { stage: 'banding', kind: 'workshop', total: 90, planned_start: '2026-11-03', planned_end: '2026-11-05' },
  { stage: 'drilling', kind: 'workshop', total: 112, planned_start: '2026-11-04', planned_end: '2026-11-06' },
  { stage: 'assembly', kind: 'workshop', total: 14, total_minutes: 210, planned_start: '2026-11-05', planned_end: '2026-11-09' },
  { stage: 'packing', kind: 'workshop', total: 14, planned_start: '2026-11-06', planned_end: '2026-11-10' },
]

const ready = async () => {
  const id = (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
  const item = { cabinet_id: cabinet, wall: null, offset_mm: null }
  expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [item, item] })).error).toBeNull()
  expect((await admin.rpc('complete_quote', { p_id: id })).error).toBeNull()
  return id
}
const start = (client: SupabaseClient, id: string) => client.rpc('start_production', { p_id: id, p_banding_external: false, p_stages: stages })
const productionRows = async (client: SupabaseClient, id: string) => {
  const { data, error } = await client.from('productions').select('quote_id').eq('quote_id', id)
  expect(error).toBeNull()
  return data!
}

beforeAll(async () => {
  await ensureSharedDefaults()
  admin = (await newAdmin()).client
  const flagged = await newAdmin(true)
  superuser = flagged.client
  superuserId = flagged.id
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
  const { data: user } = await admin.auth.getUser()
  const { error } = await service().from('quotes').delete().eq('created_by', user.user!.id)
  if (error) throw error
})

test('only a flagged, active, live admin is a superuser', async () => {
  expect((await superuser.rpc('is_superuser')).data).toBe(true)
  expect((await admin.rpc('is_superuser')).data).toBe(false)

  const inactive = await newAdmin(true)
  await service().from('profiles').update({ is_active: false }).eq('id', inactive.id)
  expect((await inactive.client.rpc('is_superuser')).data).toBe(false)

  const trashed = await newAdmin(true)
  await service().from('profiles').update({ deleted_at: new Date().toISOString() }).eq('id', trashed.id)
  expect((await trashed.client.rpc('is_superuser')).data).toBe(false)
})

test('a carpenter cannot be flagged as a superuser', async () => {
  const user = await createTestUser()
  const { error } = await service().from('profiles').update({ rola: 'stolarz', is_superuser: true }).eq('id', user.id)
  expect(error?.code).toBe('23514')
})

test('a signed-in admin cannot flag themselves as a superuser', async () => {
  const plain = await newAdmin()
  await plain.client.from('profiles').update({ is_superuser: true }).eq('id', plain.id)
  const { data } = await service().from('profiles').select('is_superuser').eq('id', plain.id).single()
  expect(data!.is_superuser).toBe(false)
})

test('with the realizations module off only a superuser can start and read realizations', async () => {
  const first = await ready()
  const second = await ready()
  const third = await ready()
  expect((await start(admin, first)).error).toBeNull()

  await setModule(false)
  expect((await start(admin, second)).error?.code).toBe('42501')
  expect(await productionRows(admin, first)).toEqual([])
  expect((await admin.from('production_stages').select('quote_id').eq('quote_id', first)).data).toEqual([])
  expect((await admin.from('production_progress').select('quote_id').eq('quote_id', first)).data).toEqual([])

  expect((await start(superuser, second)).error).toBeNull()
  expect(await productionRows(superuser, first)).toHaveLength(1)
  expect((await superuser.from('production_stages').select('quote_id').eq('quote_id', first)).data).toHaveLength(5)

  await setModule(true)
  expect((await start(admin, third)).error).toBeNull()
  expect(await productionRows(admin, second)).toHaveLength(1)
})

test('only a superuser can switch a module', async () => {
  await admin.from('app_modules').update({ enabled: false }).eq('module', 'production')
  expect((await service().from('app_modules').select('enabled').eq('module', 'production').single()).data!.enabled).toBe(true)
  expect((await admin.from('app_modules').select('module, enabled').order('module')).data).toEqual([{ module: 'backups', enabled: true }, { module: 'production', enabled: true }])

  const { data, error } = await superuser.from('app_modules').update({ enabled: false }).eq('module', 'production').select('enabled')
  expect(error).toBeNull()
  expect(data).toEqual([{ enabled: false }])
  expect((await admin.rpc('module_enabled', { p: 'production' })).data).toBe(false)
  expect((await superuser.rpc('module_enabled', { p: 'production' })).data).toBe(true)
})

test('a trashed superuser is listed in the trash only for superusers', async () => {
  const trashed = await newAdmin(true)
  await service().from('profiles').update({ deleted_at: new Date().toISOString(), deleted_by: superuserId }).eq('id', trashed.id)
  type Row = { id: string }
  const plainRows = (await admin.rpc('trash_list')).data as Row[]
  expect(plainRows.some((r) => r.id === trashed.id)).toBe(false)
  const superRows = (await superuser.rpc('trash_list')).data as Row[]
  expect(superRows.some((r) => r.id === trashed.id)).toBe(true)
})

test('with the realizations module off only a superuser can record progress or revert a realization', async () => {
  const id = await ready()
  expect((await start(admin, id)).error).toBeNull()
  const snapshot = async () => {
    const quote = await service().from('quotes').select('status').eq('id', id).single()
    const stage = await service().from('production_stages').select('done').eq('quote_id', id).eq('stage', 'cutting').single()
    return { status: quote.data!.status, done: stage.data!.done }
  }
  const before = await snapshot()

  await setModule(false)
  expect((await admin.rpc('set_stage_progress', { p_id: id, p_stage: 'cutting', p_done: 5 })).error?.code).toBe('42501')
  expect((await admin.rpc('revert_production', { p_id: id })).error?.code).toBe('42501')
  expect(await snapshot()).toEqual(before)

  expect((await superuser.rpc('set_stage_progress', { p_id: id, p_stage: 'cutting', p_done: 5 })).error).toBeNull()
  expect((await snapshot()).done).toBe(5)
})
