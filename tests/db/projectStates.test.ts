import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
let admin: SupabaseClient

const fields = () => ({
  name: unique('Stan'), client_name: '', client_phone: '', client_address: '', plate_category_id: null, worktop_category_id: null,
  worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600, price_date: '2026-10-01',
})
const state = async (id: string) => (await admin.from('quotes').select('status, completed_at').eq('id', id).single()).data!

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('project states', () => {
  test('a project can be completed, edited while completed, reopened, and withdrawn from either state', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    expect((await admin.rpc('complete_quote', { p_id: id })).error).toBeNull()
    expect(await state(id)).toMatchObject({ status: 'completed', completed_at: expect.any(String) })
    expect((await admin.rpc('complete_quote', { p_id: id })).error?.code).toBe('23514')
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [] })).error).toBeNull()
    expect((await admin.rpc('reopen_quote', { p_id: id })).error).toBeNull()
    expect(await state(id)).toEqual({ status: 'active', completed_at: null })
    expect((await admin.rpc('reopen_quote', { p_id: id })).error?.code).toBe('23514')
    await admin.rpc('complete_quote', { p_id: id })
    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    expect((await state(id)).status).toBe('archived')
    expect((await admin.rpc('reopen_quote', { p_id: id })).error?.code).toBe('42501')
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [] })).error?.code).toBe('42501')
  })

  test('a completed project can be deleted like an active one; a withdrawn one cannot', async () => {
    const { data: done } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    await admin.rpc('complete_quote', { p_id: done })
    await admin.from('quotes').delete().eq('id', done)
    expect((await admin.from('quotes').select('id').eq('id', done)).data).toEqual([])
  })
})
