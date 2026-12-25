import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { QUOTE_COLUMNS } from '../../src/admin/quotes/api'
import { adminClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient

const fields = {
  get name() {
    return unique('Formatki')
  },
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
}

const panel = (overrides: Record<string, unknown> = {}) => ({ name: 'Blenda', length_mm: 720, width_mm: 100, quantity: 2, edges_length: 2, edges_width: 0, role: 'front', ...overrides })
const save = (client: SupabaseClient, id: string, panels: unknown) => client.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [], p_custom: [], p_services: [], p_panels: panels })
const newQuote = async (client = admin) => (await client.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
const read = async (id: string) =>
  (await admin.from('quote_panels').select('position, name, length_mm, width_mm, quantity, edges_length, edges_width, role').eq('quote_id', id).order('position')).data

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('extra panels in a project', () => {
  test('the table refuses rows outside the panel rules', async () => {
    const id = await newQuote()
    const row = { quote_id: id, position: 1, name: 'Półka', length_mm: 560, width_mm: 300, quantity: 1, edges_length: 1, edges_width: 0, role: 'carcass' }
    const insert = (overrides: Record<string, unknown>) => service().from('quote_panels').insert({ ...row, ...overrides })
    for (const bad of [
      { name: '' },
      { name: ' Półka' },
      { name: 'Półka ' },
      { name: 'x'.repeat(61) },
      { length_mm: 9 },
      { length_mm: 3001 },
      { width_mm: 9 },
      { width_mm: 3001 },
      { quantity: 0 },
      { quantity: 1000 },
      { edges_length: -1 },
      { edges_length: 3 },
      { edges_width: -1 },
      { edges_width: 3 },
      { role: 'side' },
    ]) {
      expect((await insert(bad)).error?.code, JSON.stringify(bad)).toBe('23514')
    }
    for (const missing of ['name', 'length_mm', 'width_mm', 'quantity', 'edges_length', 'edges_width', 'role']) {
      expect((await insert({ [missing]: null })).error?.code, missing).toBe('23502')
    }
    expect((await insert({ name: 'x'.repeat(60), length_mm: 10, width_mm: 3000, quantity: 999, edges_length: 2, edges_width: 2, role: 'drawer' })).error).toBeNull()
    expect((await insert({ name: 'Inna' })).error?.code).toBe('23505')
  })

  test('a project stores its panels in order with a trimmed name; a save replaces them and an empty list clears them; copies keep them; the app select embeds them', async () => {
    const id = await newQuote()
    const shelf = panel({ name: '  Półka ', length_mm: 564, width_mm: 300, quantity: 3, edges_length: 1, edges_width: 0, role: 'carcass' })
    expect((await save(admin, id, [panel(), shelf])).error).toBeNull()
    const expected = [
      { position: 1, name: 'Blenda', length_mm: 720, width_mm: 100, quantity: 2, edges_length: 2, edges_width: 0, role: 'front' },
      { position: 2, name: 'Półka', length_mm: 564, width_mm: 300, quantity: 3, edges_length: 1, edges_width: 0, role: 'carcass' },
    ]
    expect(await read(id)).toEqual(expected)
    expect((await save(admin, id, [panel({ name: 'Dno', role: 'drawer', edges_width: 2 })])).error).toBeNull()
    expect(await read(id)).toEqual([{ position: 1, name: 'Dno', length_mm: 720, width_mm: 100, quantity: 2, edges_length: 2, edges_width: 2, role: 'drawer' }])
    expect((await save(admin, id, [])).error).toBeNull()
    expect(await read(id)).toEqual([])

    await save(admin, id, expected.map(({ position: _p, ...r }) => r))
    const { data: copy, error: copyError } = await admin.rpc('copy_quote', { p_id: id })
    expect(copyError).toBeNull()
    expect(await read(copy)).toEqual(expected)
    const { data, error } = await admin.from('quotes').select(QUOTE_COLUMNS).eq('id', id).single()
    expect(error).toBeNull()
    expect((data as unknown as { quote_panels: unknown[] }).quote_panels).toEqual(expect.arrayContaining(expected))
  })

  test('saving without panels keeps working for callers that do not send them and clears them', async () => {
    const id = await newQuote()
    await save(admin, id, [panel()])
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [], p_custom: [], p_services: [] })).error).toBeNull()
    expect(await read(id)).toEqual([])
    await save(admin, id, [panel()])
    expect((await admin.rpc('save_quote', { p_id: id, p_fields: fields, p_items: [], p_custom: [], p_services: [], p_panels: null })).error).toBeNull()
    expect(await read(id)).toEqual([])
  })

  test('invalid panels are refused and leave the saved ones as they were', async () => {
    const id = await newQuote()
    await save(admin, id, [panel()])
    const saved = await read(id)
    const { name: _name, ...withoutName } = panel()
    const { role: _role, ...withoutRole } = panel()
    const { quantity: _quantity, ...withoutQuantity } = panel()
    const cases: unknown[] = [
      [panel({ name: '' })],
      [panel({ name: '   ' })],
      [panel({ name: 'x'.repeat(61) })],
      [panel({ name: 7 })],
      [panel({ name: null })],
      [withoutName],
      [panel({ length_mm: 9 })],
      [panel({ length_mm: 3001 })],
      [panel({ length_mm: 100.5 })],
      [panel({ length_mm: '720' })],
      [panel({ length_mm: null })],
      [panel({ width_mm: 9 })],
      [panel({ width_mm: 3001 })],
      [panel({ width_mm: 'szeroka' })],
      [panel({ quantity: 0 })],
      [panel({ quantity: 1000 })],
      [panel({ quantity: 1.5 })],
      [withoutQuantity],
      [panel({ edges_length: -1 })],
      [panel({ edges_length: 3 })],
      [panel({ edges_length: 0.5 })],
      [panel({ edges_width: 3 })],
      [panel({ edges_width: null })],
      [panel({ role: 'side' })],
      [panel({ role: null })],
      [withoutRole],
      Array.from({ length: 101 }, () => panel()),
      panel(),
      ['x'],
      [panel(), 'x'],
      'x',
    ]
    for (const c of cases) expect((await save(admin, id, c)).error?.code, JSON.stringify(c).slice(0, 120)).toBe('23514')
    expect(await read(id)).toEqual(saved)
    expect((await save(admin, id, Array.from({ length: 100 }, () => panel()))).error).toBeNull()
    expect(await read(id)).toHaveLength(100)
  })

  test('the panels of a locked project cannot be changed', async () => {
    const id = await newQuote()
    await save(admin, id, [panel()])
    expect((await admin.rpc('archive_quote', { p_id: id })).error).toBeNull()
    expect((await save(admin, id, [panel({ quantity: 5 })])).error?.code).toBe('42501')
    expect((await save(admin, id, [])).error?.code).toBe('42501')
    expect(await read(id)).toEqual([{ position: 1, name: 'Blenda', length_mm: 720, width_mm: 100, quantity: 2, edges_length: 2, edges_width: 0, role: 'front' }])
  })

  test('a carpenter who cannot see the project cannot read or write its panels; its owner edits them without a separate permission', async () => {
    const id = await newQuote()
    await save(admin, id, [panel()])
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const grant = (permission: string, enabled: boolean) => service().from('user_permissions').upsert({ user_id: user.id, permission, enabled }, { onConflict: 'user_id,permission' })
    await grant('quotes.view_all', false)
    await grant('quotes.own', true)
    const carpenter = await signedInClient(user.email, user.password)
    expect((await carpenter.from('quote_panels').select('name').eq('quote_id', id)).data).toEqual([])
    expect((await carpenter.from('quote_panels').insert({ quote_id: id, position: 9, name: 'Półka', length_mm: 500, width_mm: 300, quantity: 1, edges_length: 0, edges_width: 0, role: 'carcass' })).error).not.toBeNull()
    expect((await save(carpenter, id, [])).error?.code).toBe('42501')
    expect(await read(id)).toHaveLength(1)

    const own = await newQuote(carpenter)
    expect((await save(carpenter, own, [panel()])).error).toBeNull()
    expect((await carpenter.from('quote_panels').select('name').eq('quote_id', own)).data).toEqual([{ name: 'Blenda' }])
    expect((await carpenter.from('quote_panels').update({ quantity: 9 }).eq('quote_id', own).select()).data ?? []).toEqual([])
    expect((await carpenter.from('quote_panels').delete().eq('quote_id', own).select()).data ?? []).toEqual([])
    expect(await read(own)).toEqual([{ position: 1, name: 'Blenda', length_mm: 720, width_mm: 100, quantity: 2, edges_length: 2, edges_width: 0, role: 'front' }])
  })
})
