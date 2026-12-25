import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { QUOTE_COLUMNS } from '../../src/admin/quotes/api'
import { adminClient, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
let admin: SupabaseClient

const fields = (overrides: Record<string, unknown> = {}) => ({
  name: unique('Notatki'), client_name: 'Jan', client_phone: '', client_address: '', plate_category_id: null, worktop_category_id: null,
  worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600,
  price_date: '2026-10-01', ...overrides,
})
const notesOf = async (id: string) => (await service().from('quotes').select('notes').eq('id', id).single()).data?.notes
const newQuote = async () => (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('project notes', () => {
  test('a new project has empty notes; they are saved as typed, kept by a save without them and copied', async () => {
    const id = await newQuote()
    expect(await notesOf(id)).toBe('')
    const notes = '  Telefon przed montażem\nWinda w budynku  '
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ notes }), p_items: [] })).error).toBeNull()
    expect(await notesOf(id)).toBe(notes)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [] })).error).toBeNull()
    expect(await notesOf(id)).toBe(notes)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields(), p_items: [], p_custom: [], p_services: [] })).error).toBeNull()
    expect(await notesOf(id)).toBe(notes)
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ notes: null }), p_items: [] })).error).toBeNull()
    expect(await notesOf(id)).toBe('')
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ notes: 'Kod do bramy 1234' }), p_items: [] })).error).toBeNull()
    const copy = (await admin.rpc('copy_quote', { p_id: id })).data as string
    expect(await notesOf(copy)).toBe('Kod do bramy 1234')
  })

  test('notes are read with the project, limited to 20000 characters and locked with an archived project', async () => {
    const id = await newQuote()
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ notes: 'x'.repeat(20001) }), p_items: [] })).error?.code).toBe('23514')
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ notes: 'x'.repeat(20000) }), p_items: [] })).error).toBeNull()
    const read = await admin.from('quotes').select(QUOTE_COLUMNS).eq('id', id).single()
    expect(read.error).toBeNull()
    expect((read.data as unknown as { notes: string }).notes).toHaveLength(20000)
    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ notes: 'zmiana' }), p_items: [] })).error).not.toBeNull()
    expect(await notesOf(id)).toHaveLength(20000)
  })

  test('notes survive the trash and come with the project in a backup', async () => {
    const id = await newQuote()
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields({ notes: 'Do kosza i z powrotem' }), p_items: [] })).error).toBeNull()
    expect((await admin.from('quotes').delete().eq('id', id)).error).toBeNull()
    expect((await admin.rpc('trash_restore', { p_kind: 'quote', p_id: id })).error).toBeNull()
    expect(await notesOf(id)).toBe('Do kosza i z powrotem')
    const { data, error } = await service().rpc('backup_export', { p_email: 'kopia@example.com' })
    expect(error).toBeNull()
    const row = (data as { data: { quotes: { id: string; notes: string }[] } }).data.quotes.find((q) => q.id === id)
    expect(row?.notes).toBe('Do kosza i z powrotem')
  })
})
