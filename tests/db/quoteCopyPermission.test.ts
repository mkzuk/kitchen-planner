import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient

const setDefault = (permission: string, enabled: boolean) =>
  service().from('role_permissions').upsert({ permission, enabled }, { onConflict: 'permission' })

async function restoreDefaults() {
  await setDefault('quotes.own', true)
  await setDefault('quotes.view_all', false)
  await setDefault('quotes.from_existing', false)
}

async function carpenter() {
  const user = await createTestUser()
  await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  return signedInClient(user.email, user.password)
}

async function adminQuote(name: string, archived = false): Promise<string> {
  const { data: id, error } = await admin.rpc('create_quote', { p_name: name })
  if (error) throw error
  if (archived) {
    const { error: archiveError } = await admin.rpc('archive_quote', { p_id: id })
    if (archiveError) throw archiveError
  }
  return id as string
}

const copiedName = async (client: SupabaseClient, id: unknown) =>
  (await client.from('quotes').select('name, status, copied_from').eq('id', id).single()).data

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

beforeEach(restoreDefaults)
afterEach(restoreDefaults)

describe('copying a quote', () => {
  test('admin copies active and archived quotes into new active ones', async () => {
    for (const archived of [false, true]) {
      const name = unique('Kuchnia')
      const id = await adminQuote(name, archived)
      const { data: copyId, error } = await admin.rpc('copy_quote', { p_id: id })
      expect(error).toBeNull()
      expect(await copiedName(admin, copyId)).toEqual({ name: `${name} (kopia)`, status: 'active', copied_from: id })
    }
  })

  test('a carpenter needs the permission to base a new quote on an existing one', async () => {
    await setDefault('quotes.view_all', true)
    const client = await carpenter()
    const active = await adminQuote(unique('Kuchnia'))
    const archived = await adminQuote(unique('Kuchnia'), true)
    for (const id of [active, archived]) {
      expect((await client.rpc('copy_quote', { p_id: id })).error?.code).toBe('42501')
    }
    await setDefault('quotes.from_existing', true)
    for (const id of [active, archived]) {
      const { data: copyId, error } = await client.rpc('copy_quote', { p_id: id })
      expect(error).toBeNull()
      expect(await copiedName(client, copyId)).toMatchObject({ status: 'active', copied_from: id })
    }
  })
})
