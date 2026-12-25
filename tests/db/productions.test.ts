import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { readFileSync } from 'node:fs'
import { adminClient, createTestUser, ensureSharedDefaults, mountingFor, signedInClient, testDb } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let adminEmail: string
let cabinet: string

const fields = () => ({
  name: unique('Produkcja'),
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
const item = () => ({ cabinet_id: cabinet, wall: null, offset_mm: null })

type Stage = { stage: string; kind: string; total: number; total_minutes?: number; planned_start: string; planned_end: string }
const stages = (wholesaler = false): Stage[] =>
  wholesaler
    ? [
        { stage: 'cutting', kind: 'external', total: 112, planned_start: '2026-11-02', planned_end: '2026-11-05' },
        { stage: 'banding', kind: 'external', total: 90, planned_start: '2026-11-02', planned_end: '2026-11-05' },
        { stage: 'drilling', kind: 'workshop', total: 112, planned_start: '2026-11-06', planned_end: '2026-11-06' },
        { stage: 'assembly', kind: 'workshop', total: 14, total_minutes: 210, planned_start: '2026-11-09', planned_end: '2026-11-09' },
        { stage: 'packing', kind: 'workshop', total: 14, planned_start: '2026-11-10', planned_end: '2026-11-10' },
      ]
    : [
        { stage: 'cutting', kind: 'workshop', total: 112, planned_start: '2026-11-02', planned_end: '2026-11-04' },
        { stage: 'banding', kind: 'workshop', total: 90, planned_start: '2026-11-03', planned_end: '2026-11-05' },
        { stage: 'drilling', kind: 'workshop', total: 112, planned_start: '2026-11-04', planned_end: '2026-11-06' },
        { stage: 'assembly', kind: 'workshop', total: 14, total_minutes: 210, planned_start: '2026-11-05', planned_end: '2026-11-09' },
        { stage: 'packing', kind: 'workshop', total: 14, planned_start: '2026-11-06', planned_end: '2026-11-10' },
      ]

const save = (client: SupabaseClient, id: string, items = [item(), item()]) => client.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: items })

const ready = async (items = [item(), item()]) => {
  const id = (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
  expect((await save(admin, id, items)).error).toBeNull()
  expect((await admin.rpc('complete_quote', { p_id: id })).error).toBeNull()
  return id
}
const start = (id: string, bandingExternal = false, payload: unknown = stages(bandingExternal), client = admin) =>
  client.rpc('start_production', { p_id: id, p_banding_external: bandingExternal, p_stages: payload })
const inProduction = async (bandingExternal = false) => {
  const id = await ready()
  expect((await start(id, bandingExternal)).error).toBeNull()
  return id
}
const progress = (id: string, stage: string, done: number, client = admin) => client.rpc('set_stage_progress', { p_id: id, p_stage: stage, p_done: done })
const external = (id: string, promised: string | null, handedOver: string | null, returned: string | null, key = 'banding') =>
  admin.rpc('set_external_dates', { p_id: id, p_stage: key, p_promised_date: promised, p_handed_over_at: handedOver, p_returned_at: returned })
const kinds = async (id: string) => Promise.all(['cutting', 'banding'].map(async (key) => (await stage(id, key)).kind))
const quote = async (id: string) =>
  (await service().from('quotes').select('status, frozen_prices, production_started_at, produced_at').eq('id', id).single()).data!
const stage = async (id: string, key: string) => (await service().from('production_stages').select('*').eq('quote_id', id).eq('stage', key).single()).data!

async function carpenter(viewAll: boolean, denied: string[] = []) {
  const user = await createTestUser()
  await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  await service()
    .from('user_permissions')
    .insert([{ permission: 'quotes.view_all', enabled: viewAll }, ...denied.map((permission) => ({ permission, enabled: false }))].map((p) => ({ user_id: user.id, ...p })))
  return signedInClient(user.email, user.password)
}

beforeAll(async () => {
  await ensureSharedDefaults()
  adminEmail = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), adminEmail, 'Haslo-123456')
  admin = await signedInClient(adminEmail, 'Haslo-123456')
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

afterAll(async () => {
  const { data: user } = await admin.auth.getUser()
  const { data: created } = await service().from('quotes').select('id').eq('created_by', user.user!.id)
  const ids = (created ?? []).map((q) => q.id)
  if (ids.length) {
    const { error } = await service().from('quotes').delete().in('id', ids)
    if (error) throw error
  }
})

describe('productions', () => {
  test('starting a production stores stages, promised dates, freezes prices and locks the quote', async () => {
    const id = await inProduction()
    const { data: production } = await admin.from('productions').select('banding_external, promised_end, planned_end').eq('quote_id', id).single()
    expect(production).toEqual({ banding_external: false, promised_end: '2026-11-10', planned_end: '2026-11-10' })
    const { data: rows } = await admin
      .from('production_stages')
      .select('stage, kind, total, total_minutes, done, planned_start, planned_end, promised_start, promised_end, promised_date')
      .eq('quote_id', id)
      .order('planned_start')
    expect(rows!.map((r) => r.stage)).toEqual(['cutting', 'banding', 'drilling', 'assembly', 'packing'])
    for (const r of rows!) {
      expect([r.promised_start, r.promised_end, r.done, r.promised_date]).toEqual([r.planned_start, r.planned_end, 0, null])
    }
    expect(rows![3]).toMatchObject({ total: 14, total_minutes: 210 })
    expect(rows![4]).toMatchObject({ kind: 'workshop', total: 14, total_minutes: null })
    const q = await quote(id)
    expect(q.status).toBe('in_production')
    expect(q.production_started_at).not.toBeNull()
    expect(q.frozen_prices).not.toBeNull()
    expect((await save(admin, id)).error?.code).toBe('42501')
    const { data: copy, error } = await admin.rpc('copy_quote', { p_id: id })
    expect(error).toBeNull()
    expect((await quote(copy)).status).toBe('active')
  })

  test('refuses a quote without cabinets, a quote that is not ready, and bad stage lists', async () => {
    const empty = await ready([])
    expect((await start(empty)).error?.code).toBe('23514')
    const withItems = await ready()
    expect((await start(withItems, false, stages().map((s) => ({ ...s, total: 0 })))).error?.code).toBe('23514')
    const active = (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
    await save(admin, active)
    expect((await start(active)).error).not.toBeNull()
    const [cutting, banding, drilling, assembly, packing] = stages()
    const dates = ({ planned_start, planned_end }: Stage) => ({ planned_start, planned_end })
    for (const payload of [
      [cutting, banding, assembly, packing],
      [cutting, banding, banding, assembly, packing],
      [cutting, { ...drilling, ...dates(banding) }, { ...banding, ...dates(drilling) }, assembly, packing],
      [cutting, banding, { ...drilling, planned_end: '2026-11-04' }, assembly, packing],
      [cutting, banding, drilling, { ...assembly, planned_end: '2026-11-05' }, packing],
      [cutting, { ...banding, kind: 'external' }, drilling, assembly, packing],
      [cutting, banding, drilling, assembly],
      [cutting, banding, drilling, { ...packing, ...dates(assembly) }, { ...assembly, ...dates(packing) }],
      [cutting, banding, drilling, assembly, { ...packing, kind: 'external' }],
      [cutting, banding, drilling, assembly, { ...packing, planned_end: '2026-11-08' }],
      [cutting, banding, drilling, assembly, { ...packing, total: 13 }],
      [cutting, banding, drilling, assembly, { ...packing, stage: 'delivery' }],
    ]) {
      expect((await start(withItems, false, payload)).error?.code, JSON.stringify(payload)).toBe('23514')
    }
    const [orderedCutting, orderedBanding, ...workshop] = stages(true)
    for (const payload of [
      [{ ...orderedCutting, kind: 'workshop' }, orderedBanding, ...workshop],
      [orderedCutting, { ...orderedBanding, kind: 'workshop' }, ...workshop],
      stages(),
    ]) {
      expect((await start(withItems, true, payload)).error?.code, JSON.stringify(payload)).toBe('23514')
    }
    expect((await start(withItems, false, stages(true))).error?.code).toBe('23514')
    expect((await quote(withItems)).status).toBe('completed')
    expect((await service().from('productions').select('quote_id').eq('quote_id', withItems)).data).toEqual([])
  })

  test('lacquer runs beside the carcass: it may start before cutting, and assembly must not end before it', async () => {
    const [cutting, banding, drilling, assembly, packing] = stages()
    const lacquer = { stage: 'lacquer', kind: 'external', total: 38, planned_start: '2026-10-26', planned_end: '2026-11-06' }
    const assembled = { ...assembly, planned_start: '2026-11-09', planned_end: '2026-11-10' }
    const last = { ...packing, planned_start: '2026-11-10', planned_end: '2026-11-12' }
    const dates = ({ planned_start, planned_end }: Stage) => ({ planned_start, planned_end })
    const id = await ready()
    for (const payload of [
      [cutting, banding, { ...lacquer, ...dates(drilling) }, { ...drilling, ...dates(lacquer) }, assembled, last],
      [cutting, banding, drilling, lacquer, assembled],
      [cutting, banding, drilling, { ...lacquer, kind: 'workshop' }, assembled, last],
      [cutting, banding, drilling, { ...lacquer, planned_end: '2026-10-23' }, assembled, last],
      [cutting, banding, drilling, { ...lacquer, planned_end: '2026-11-11' }, assembled, last],
      [cutting, banding, drilling, lacquer, { ...assembled, planned_start: '2026-11-03' }, last],
      [cutting, { ...banding, planned_start: '2026-10-30' }, drilling, lacquer, assembled, last],
    ]) {
      expect((await start(id, false, payload)).error?.code, JSON.stringify(payload)).toBe('23514')
    }
    expect((await start(id, false, [cutting, banding, drilling, lacquer, assembled, last])).error).toBeNull()
    expect(await stage(id, 'lacquer')).toMatchObject({ kind: 'external', planned_start: '2026-10-26', planned_end: '2026-11-06', promised_date: '2026-11-06' })
    expect((await admin.from('productions').select('promised_end, planned_end').eq('quote_id', id).single()).data).toEqual({ promised_end: '2026-11-12', planned_end: '2026-11-12' })

    const sameDay = await ready()
    expect((await start(sameDay, false, [cutting, banding, drilling, { ...lacquer, planned_end: '2026-11-10' }, assembled, last])).error).toBeNull()

    const afterDrilling = await ready()
    const later = [{ ...lacquer, planned_start: '2026-11-05', planned_end: '2026-11-16' }, { ...assembled, planned_start: '2026-11-06', planned_end: '2026-11-17' }, { ...last, planned_start: '2026-11-09', planned_end: '2026-11-18' }]
    expect((await start(afterDrilling, false, [cutting, banding, drilling, ...later])).error).toBeNull()
  })

  test('set_stage_dates moves lacquer on its own, keeps the carcass order and refuses assembly ending before lacquer', async () => {
    const [cutting, banding, drilling, assembly, packing] = stages()
    const planned = [
      cutting,
      banding,
      drilling,
      { stage: 'lacquer', kind: 'external', total: 38, planned_start: '2026-11-05', planned_end: '2026-11-16' },
      { ...assembly, planned_start: '2026-11-17', planned_end: '2026-11-18' },
      { ...packing, planned_start: '2026-11-18', planned_end: '2026-11-19' },
    ]
    const id = await ready()
    expect((await start(id, false, planned)).error).toBeNull()
    const [c, b, d, l, a, p] = planned.map(({ stage, planned_start, planned_end }) => ({ stage, planned_start, planned_end }))
    const move = (payload: unknown) => admin.rpc('set_stage_dates', { p_id: id, p_stages: payload })

    expect((await move([c, b, d, { ...l, planned_start: '2026-10-26', planned_end: '2026-11-06' }, a, p])).error).toBeNull()
    expect(await stage(id, 'lacquer')).toMatchObject({ planned_start: '2026-10-26', planned_end: '2026-11-06', promised_start: '2026-11-05', promised_end: '2026-11-16' })
    expect((await move([c, b, d, { ...l, planned_end: '2026-11-18' }, a, p])).error).toBeNull()

    for (const payload of [
      [c, b, d, { ...l, planned_start: '2026-11-10', planned_end: '2026-11-07' }, a, p],
      [c, b, d, { ...l, planned_end: '2026-11-19' }, a, p],
      [c, b, d, { ...l, planned_start: '2026-10-26' }, { ...a, planned_start: '2026-11-03' }, p],
      [c, { ...b, planned_start: '2026-10-30' }, d, { ...l, planned_start: '2026-10-26' }, a, p],
      [c, b, l, d, a, p],
    ]) {
      expect((await move(payload)).error?.code, JSON.stringify(payload)).toBe('23514')
    }
    expect(await stage(id, 'lacquer')).toMatchObject({ planned_start: '2026-11-05', planned_end: '2026-11-18' })
    expect(await stage(id, 'assembly')).toMatchObject({ planned_start: '2026-11-17', planned_end: '2026-11-18' })
  })

  test('progress is counted in pieces with a history; packing the last cabinet marks the quote produced', async () => {
    const id = await inProduction()
    expect((await progress(id, 'cutting', 48)).error).toBeNull()
    expect((await stage(id, 'cutting')).actual_end).toBeNull()
    expect((await progress(id, 'cutting', 112)).error).toBeNull()
    const cutting = await stage(id, 'cutting')
    expect(cutting.done).toBe(112)
    expect(cutting.actual_end).not.toBeNull()
    const { data: history } = await admin.from('production_progress').select('delta, done_after, by_email').eq('quote_id', id).eq('stage', 'cutting').order('id')
    expect(history).toEqual([
      { delta: 48, done_after: 48, by_email: adminEmail },
      { delta: 64, done_after: 112, by_email: adminEmail },
    ])
    expect((await progress(id, 'cutting', 113)).error?.code).toBe('23514')
    expect((await progress(id, 'cutting', -1)).error?.code).toBe('23514')
    expect((await progress(id, 'lacquer', 1)).error).not.toBeNull()
    expect((await quote(id)).status).toBe('in_production')
    expect((await progress(id, 'assembly', 14)).error).toBeNull()
    expect((await progress(id, 'packing', 13)).error).toBeNull()
    expect((await quote(id)).status).toBe('in_production')
    expect((await admin.rpc('finish_production', { p_id: id })).error?.code).toBe('23514')
    expect((await progress(id, 'packing', 14)).error).toBeNull()
    const q = await quote(id)
    expect(q.status).toBe('produced')
    expect(q.produced_at).not.toBeNull()
    expect((await progress(id, 'packing', 13)).error).not.toBeNull()
  })

  test('boards from the wholesaler make cutting and banding external; both take hand-over dates and block the automatic finish', async () => {
    const id = await inProduction(true)
    for (const key of ['cutting', 'banding']) {
      const ordered = await stage(id, key)
      expect([ordered.kind, ordered.planned_start, ordered.planned_end, ordered.promised_date], key).toEqual(['external', '2026-11-02', '2026-11-05', '2026-11-05'])
      expect((await progress(id, key, 1)).error?.code, key).toBe('23514')
    }
    expect((await admin.from('productions').select('banding_external').eq('quote_id', id).single()).data).toEqual({ banding_external: true })
    expect((await external(id, '2026-11-12', '2026-11-04', null)).error).toBeNull()
    expect(await stage(id, 'banding')).toMatchObject({ promised_date: '2026-11-12', handed_over_at: '2026-11-04', returned_at: null })
    expect((await progress(id, 'assembly', 14)).error).toBeNull()
    expect((await progress(id, 'packing', 14)).error).toBeNull()
    expect((await quote(id)).status).toBe('in_production')
    expect((await admin.rpc('finish_production', { p_id: id })).error?.code).toBe('23514')
    expect((await external(id, '2026-11-12', '2026-11-04', '2026-11-03')).error?.code).toBe('23514')
    expect((await external(id, '2026-11-12', null, '2026-11-10')).error?.code).toBe('23514')
    expect((await external(id, '2026-11-12', null, null, 'drilling')).error?.code).toBe('23514')
    expect((await external(id, '2026-11-12', '2026-11-04', '2026-11-10')).error).toBeNull()
    expect((await stage(id, 'banding')).actual_end).toBe('2026-11-10')
    expect((await quote(id)).status).toBe('in_production')
    expect((await admin.rpc('finish_production', { p_id: id })).error?.code).toBe('23514')
    expect((await external(id, '2026-11-12', '2026-11-04', '2026-11-10', 'cutting')).error).toBeNull()
    expect(await stage(id, 'cutting')).toMatchObject({ promised_date: '2026-11-12', handed_over_at: '2026-11-04', returned_at: '2026-11-10', actual_end: '2026-11-10' })
    expect((await quote(id)).status).toBe('produced')
  })

  test('a wholesaler plan keeps one period for cutting and banding when its dates move', async () => {
    const id = await inProduction(true)
    const moved = [
      { stage: 'cutting', planned_start: '2026-11-03', planned_end: '2026-11-06' },
      { stage: 'banding', planned_start: '2026-11-03', planned_end: '2026-11-06' },
      { stage: 'drilling', planned_start: '2026-11-09', planned_end: '2026-11-09' },
      { stage: 'assembly', planned_start: '2026-11-10', planned_end: '2026-11-10' },
      { stage: 'packing', planned_start: '2026-11-12', planned_end: '2026-11-12' },
    ]
    expect((await admin.rpc('set_stage_dates', { p_id: id, p_stages: moved })).error).toBeNull()
    expect(await stage(id, 'banding')).toMatchObject({ planned_start: '2026-11-03', planned_end: '2026-11-06' })
    expect((await service().from('productions').select('planned_end, promised_end').eq('quote_id', id).single()).data).toEqual({ planned_end: '2026-11-12', promised_end: '2026-11-10' })
  })

  test('cutting and banding switch to the wholesaler together, only before either starts', async () => {
    const order = (id: string, external: boolean) => admin.rpc('set_banding_external', { p_id: id, p_external: external })
    const flag = async (id: string) => (await admin.from('productions').select('banding_external').eq('quote_id', id).single()).data!.banding_external
    const id = await inProduction()
    expect((await order(id, true)).error).toBeNull()
    expect(await stage(id, 'cutting')).toMatchObject({ kind: 'external', promised_date: '2026-11-04' })
    expect(await stage(id, 'banding')).toMatchObject({ kind: 'external', promised_date: '2026-11-05' })
    expect((await stage(id, 'drilling')).kind).toBe('workshop')
    expect(await flag(id)).toBe(true)
    expect((await order(id, false)).error).toBeNull()
    expect(await stage(id, 'cutting')).toMatchObject({ kind: 'workshop', promised_date: null })
    expect(await stage(id, 'banding')).toMatchObject({ kind: 'workshop', promised_date: null })
    expect((await progress(id, 'banding', 10)).error).toBeNull()
    expect((await order(id, true)).error?.code).toBe('23514')
    expect(await kinds(id)).toEqual(['workshop', 'workshop'])

    const cut = await inProduction()
    expect((await progress(cut, 'cutting', 1)).error).toBeNull()
    expect((await order(cut, true)).error?.code).toBe('23514')
    expect(await kinds(cut)).toEqual(['workshop', 'workshop'])
    expect(await flag(cut)).toBe(false)

    const handed = await inProduction(true)
    expect((await external(handed, '2026-11-05', '2026-11-02', null, 'cutting')).error).toBeNull()
    expect((await order(handed, false)).error?.code).toBe('23514')
    expect(await kinds(handed)).toEqual(['external', 'external'])
    expect(await flag(handed)).toBe(true)
  })

  test('a carpenter who sees the quote records progress but cannot start, finish or revert; a stranger sees nothing', async () => {
    const id = await inProduction()
    const viewer = await carpenter(true)
    expect((await progress(id, 'cutting', 5, viewer)).error).toBeNull()
    expect((await viewer.from('production_stages').select('stage').eq('quote_id', id)).data).toHaveLength(5)
    expect((await start(await ready(), false, stages(), viewer)).error?.code).toBe('42501')
    expect((await viewer.rpc('finish_production', { p_id: id })).error?.code).toBe('42501')
    expect((await viewer.rpc('revert_production', { p_id: id })).error?.code).toBe('42501')
    expect((await viewer.rpc('set_banding_external', { p_id: id, p_external: true })).error?.code).toBe('42501')
    expect((await viewer.from('production_stages').update({ done: 99 }).eq('quote_id', id).select()).error).not.toBeNull()
    const stranger = await carpenter(false)
    expect((await stranger.from('production_stages').select('stage').eq('quote_id', id)).data).toEqual([])
    expect((await stranger.from('productions').select('quote_id').eq('quote_id', id)).data).toEqual([])
    expect((await stranger.from('production_progress').select('id').eq('quote_id', id)).data).toEqual([])
    expect((await progress(id, 'cutting', 6, stranger)).error?.code).toBe('42501')
    expect((await stage(id, 'cutting')).done).toBe(5)
  })

  test('planned dates can be moved by anyone who sees the quote; promised dates stay', async () => {
    const id = await inProduction()
    const viewer = await carpenter(true)
    const moved = stages().map(({ stage, planned_start, planned_end }) => ({ stage, planned_start, planned_end }))
    moved[1] = { stage: 'banding', planned_start: '2026-11-05', planned_end: '2026-11-09' }
    moved[2] = { stage: 'drilling', planned_start: '2026-11-06', planned_end: '2026-11-10' }
    moved[3] = { stage: 'assembly', planned_start: '2026-11-09', planned_end: '2026-11-12' }
    moved[4] = { stage: 'packing', planned_start: '2026-11-10', planned_end: '2026-11-13' }
    expect((await viewer.rpc('set_stage_dates', { p_id: id, p_stages: moved })).error).toBeNull()
    expect(await stage(id, 'banding')).toMatchObject({ planned_start: '2026-11-05', planned_end: '2026-11-09', promised_start: '2026-11-03', promised_end: '2026-11-05' })
    const { data: production } = await service().from('productions').select('planned_end, promised_end').eq('quote_id', id).single()
    expect(production).toEqual({ planned_end: '2026-11-13', promised_end: '2026-11-10' })
  })

  test('the stage offset reaches a carpenter who cannot view settings', async () => {
    const viewer = await carpenter(true, ['settings.view', 'settings.own'])
    expect((await viewer.from('furniture_settings').select('stage_offset_days')).data).toEqual([])
    await service().from('furniture_settings').update({ stage_offset_days: 2 }).eq('id', true)
    try {
      expect(await viewer.rpc('stage_offset_days')).toMatchObject({ data: 2, error: null })
    } finally {
      await service().from('furniture_settings').update({ stage_offset_days: 1 }).eq('id', true)
    }
  })

  test('set_stage_dates refuses a missing or extra stage, reversed dates, a stage before its predecessor, drilling before banding, and a stranger', async () => {
    const id = await inProduction()
    const ok = stages().map(({ stage, planned_start, planned_end }) => ({ stage, planned_start, planned_end }))
    const move = (payload: unknown, client = admin) => client.rpc('set_stage_dates', { p_id: id, p_stages: payload })
    expect((await move(ok.slice(1))).error?.code).toBe('23514')
    expect((await move([...ok, { stage: 'lacquer', planned_start: '2026-11-06', planned_end: '2026-11-08' }])).error?.code).toBe('23514')
    expect((await move(ok.map((s, i) => (i === 1 ? { ...s, planned_end: '2026-11-02' } : s)))).error?.code).toBe('23514')
    expect((await move(ok.map((s, i) => (i === 1 ? { ...s, planned_start: '2026-11-01' } : s)))).error?.code).toBe('23514')
    const [cutting, banding, drilling, assembly, packing] = ok
    const drillingFirst = [cutting, { ...banding, stage: 'drilling' }, { ...drilling, stage: 'banding' }, assembly, packing]
    expect((await move(drillingFirst)).error?.code).toBe('23514')
    expect((await move([cutting, banding, drilling, { ...assembly, stage: 'packing' }, { ...packing, stage: 'assembly' }])).error?.code).toBe('23514')
    expect((await move([cutting, banding, drilling, assembly])).error?.code).toBe('23514')
    expect((await move(ok)).error).toBeNull()
    expect((await move(ok, await carpenter(false))).error?.code).toBe('42501')
  })

  test('the migration gives a production started before packing existed a packing stage after its assembly', async () => {
    const backfill = readFileSync('supabase/migrations/20261228100000_packing_stage.sql', 'utf8').match(/insert into public\.production_stages[^;]*;/)![0]
    const open = await inProduction()
    const done = await inProduction()
    for (const key of ['assembly', 'packing']) expect((await progress(done, key, 14)).error).toBeNull()
    expect((await quote(done)).status).toBe('produced')
    const client = await testDb().connect()
    try {
      await client.query('begin')
      await client.query("delete from public.production_stages where stage = 'packing' and quote_id = any($1)", [[open, done]])
      await client.query(backfill)
      await client.query(backfill)
      const { rows } = await client.query(
        "select quote_id, kind, total, total_minutes, done, planned_start::text, planned_end::text, promised_start::text, promised_end::text, actual_end is not null as ended from public.production_stages where stage = 'packing' and quote_id = any($1)",
        [[open, done]],
      )
      const dates = { planned_start: '2026-11-09', planned_end: '2026-11-09', promised_start: '2026-11-09', promised_end: '2026-11-09' }
      expect(rows.find((r) => r.quote_id === open)).toEqual({ quote_id: open, kind: 'workshop', total: 14, total_minutes: null, done: 0, ...dates, ended: false })
      expect(rows.find((r) => r.quote_id === done)).toEqual({ quote_id: done, kind: 'workshop', total: 14, total_minutes: null, done: 14, ...dates, ended: true })
    } finally {
      await client.query('rollback')
      client.release()
    }
  })

  test('revert leaves an editable ready-to-produce quote', async () => {
    const id = await inProduction()
    expect((await (await carpenter(true)).rpc('revert_production', { p_id: id })).error?.code).toBe('42501')
    expect((await admin.rpc('revert_production', { p_id: id })).error).toBeNull()
    const q = await quote(id)
    expect([q.status, q.frozen_prices, q.production_started_at, q.produced_at]).toEqual(['completed', null, null, null])
    expect((await service().from('productions').select('quote_id').eq('quote_id', id)).data).toEqual([])
    expect((await service().from('production_stages').select('stage').eq('quote_id', id)).data).toEqual([])
    expect((await save(admin, id)).error).toBeNull()
    expect((await admin.rpc('revert_production', { p_id: id })).error).not.toBeNull()
  })

  test('a quote in production can be withdrawn but not reopened', async () => {
    const reopened = await inProduction()
    expect((await admin.rpc('reopen_quote', { p_id: reopened })).error).not.toBeNull()
    expect((await quote(reopened)).status).toBe('in_production')
    const id = await inProduction()
    const frozen = { ...(await quote(id)).frozen_prices, marker: 'frozen at start' }
    await service().from('quotes').update({ frozen_prices: frozen }).eq('id', id)
    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    const q = await quote(id)
    expect(q.status).toBe('archived')
    expect(q.frozen_prices).toEqual(frozen)
    expect((await admin.from('quotes').delete().eq('id', reopened).select()).data ?? []).toEqual([])
  })
})
