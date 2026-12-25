import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
let admin: SupabaseClient

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: `Terminy ${crypto.randomUUID()}`, client_name: 'Jan', client_phone: '', client_address: 'ul. Długa 1\n05-600 Grójec', plate_category_id: null, worktop_category_id: null,
  worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600,
  price_date: '2026-10-01', ...overrides,
})
const read = async (id: string) => (await admin.from('quotes').select('start_date, due_date, client_email, client_address').eq('id', id).single()).data

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('project dates and client e-mail', () => {
  test('a project starts today with no deadline; both dates, the client e-mail and a multi-line address are saved; a copy starts anew', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })
    expect(await read(id)).toEqual({ start_date: today, due_date: null, client_email: '', client_address: '' })
    const own = { start_date: '2026-11-02', due_date: '2026-12-18', client_email: 'jan@example.com' }
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(own), p_items: [] })).error).toBeNull()
    expect(await read(id)).toEqual({ ...own, client_address: 'ul. Długa 1\n05-600 Grójec' })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ client_email: 'jan@example.com' }), p_items: [] })).error).toBeNull()
    expect(await read(id)).toMatchObject({ start_date: '2026-11-02', due_date: '2026-12-18' })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ due_date: null }), p_items: [] })).error).toBeNull()
    expect(await read(id)).toMatchObject({ due_date: null })
    const copy = (await admin.rpc('copy_quote', { p_id: id })).data as string
    expect(await read(copy)).toEqual({ start_date: today, due_date: null, client_email: 'jan@example.com', client_address: 'ul. Długa 1\n05-600 Grójec' })
  })

  test('the deadline cannot come before the start', async () => {
    const { data: id } = await admin.rpc('create_quote', { p_name: unique('Kuchnia') })
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ start_date: '2026-11-02', due_date: '2026-11-01' }), p_items: [] })).error?.code).toBe('23514')
  })
})
