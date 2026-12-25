import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
let admin: SupabaseClient

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

const fields = (name: string) => ({
  name, client_name: '', client_phone: '', client_address: '', plate_category_id: null, worktop_category_id: null,
  worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600, price_date: '2026-10-01',
})

describe('project names', () => {
  test('are unique regardless of letter case, and copies get numbered names', async () => {
    const name = `Kuchnia ${crypto.randomUUID()}`
    const { data: id } = await admin.rpc('create_quote', { p_name: name })
    expect((await admin.rpc('create_quote', { p_name: name.toUpperCase() })).error?.code).toBe('23505')
    const { data: other } = await admin.rpc('create_quote', { p_name: `${name} inna` })
    expect((await admin.rpc('save_quote', { p_id: other, p_fields: fields(name), p_items: [] })).error?.code).toBe('23505')
    const names = []
    for (let i = 0; i < 3; i++) {
      const { data: copy } = await admin.rpc('copy_quote', { p_id: id })
      names.push((await admin.from('quotes').select('name').eq('id', copy).single()).data!.name)
    }
    expect(names).toEqual([`${name} (kopia)`, `${name} (kopia 2)`, `${name} (kopia 3)`])
  })
})
