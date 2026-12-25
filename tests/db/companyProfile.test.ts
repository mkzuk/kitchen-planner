import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const COLUMNS = 'company_name, owner_name, address, phone, email, nip, website, logo'

async function carpenter(overrides: Record<string, boolean> = {}) {
  const user = await createTestUser()
  await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  const rows = Object.entries(overrides).map(([permission, enabled]) => ({ user_id: user.id, permission, enabled }))
  if (rows.length) await service().from('user_permissions').insert(rows)
  return signedInClient(user.email, user.password)
}

let admin: SupabaseClient

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('company profile', () => {
  test('a single row exists, with empty texts and a sample SVG logo', async () => {
    await service().from('company_profile').delete().eq('id', true)
    await service().from('company_profile').insert({ id: true })
    const { data } = await service().from('company_profile').select(COLUMNS).single()
    expect(data!.company_name).toBe('')
    expect(data!.address).toBe('')
    expect(data!.logo).toMatch(/^data:image\/svg\+xml;base64,/)
    expect((await service().from('company_profile').insert({ id: false })).error?.code).toBe('23514')
  })

  test('admin updates the data and removes the logo', async () => {
    const patch = { company_name: 'Meble Nowak', owner_name: 'Jan Nowak', address: 'ul. Leśna 2\n05-600 Grójec', phone: '600 100 200', email: 'biuro@nowak.pl', nip: '123-456-78-90', website: 'nowak.pl', logo: null }
    const { data, error } = await admin.from('company_profile').update(patch).eq('id', true).select(COLUMNS).single()
    expect(error).toBeNull()
    expect(data).toEqual(patch)
  })

  test('a carpenter who prints offers reads the data but cannot change it', async () => {
    await service().from('company_profile').update({ company_name: 'Meble Nowak' }).eq('id', true)
    const client = await carpenter()
    const read = await client.from('company_profile').select('company_name').single()
    expect(read.data?.company_name).toBe('Meble Nowak')
    const upd = await client.from('company_profile').update({ company_name: 'Hack' }).eq('id', true).select()
    expect(upd.data ?? []).toHaveLength(0)
    expect((await service().from('company_profile').select('company_name').single()).data!.company_name).toBe('Meble Nowak')
    const settingsEditor = await carpenter({ 'settings.edit': true })
    expect((await settingsEditor.from('company_profile').update({ company_name: 'Hack' }).eq('id', true).select()).data ?? []).toHaveLength(0)
  })

  test('a carpenter without project permissions reads nothing', async () => {
    const client = await carpenter({ 'quotes.own': false, 'quotes.print_own': false, 'quotes.view_all': false })
    const read = await client.from('company_profile').select('company_name')
    expect(read.error).toBeNull()
    expect(read.data).toHaveLength(0)
  })

  test('a logo that is too large or not an image data URL is refused', async () => {
    const huge = `data:image/png;base64,${'A'.repeat(420_000)}`
    expect((await admin.from('company_profile').update({ logo: huge }).eq('id', true)).error?.code).toBe('23514')
    expect((await admin.from('company_profile').update({ logo: 'https://example.com/logo.png' }).eq('id', true)).error?.code).toBe('23514')
    expect((await admin.from('company_profile').update({ logo: 'data:image/png;base64,iVBORw0KGgo=' }).eq('id', true)).error).toBeNull()
  })
})
