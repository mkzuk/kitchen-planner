import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, newAccessory, signedInClient } from './helpers'

type Row = { kind: string; id: string; name: string; detail: string; status: string; deleted_at: string; deleted_by_email: string }

let admin: SupabaseClient
let adminId: string
let adminEmail: string

const markTrashed = async (id: string, by: string | null = adminId) => {
  const { error } = await adminClient().from('profiles').update({ deleted_at: new Date().toISOString(), deleted_by: by }).eq('id', id)
  if (error) throw error
}

const carpenter = async () => {
  const user = await createTestUser()
  await adminClient().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  return { ...user, client: await signedInClient(user.email, user.password) }
}

beforeAll(async () => {
  adminEmail = `admin-${crypto.randomUUID()}@example.com`
  adminId = (await seedAdmin(adminClient(), adminEmail, 'Haslo-123456')).userId
  admin = await signedInClient(adminEmail, 'Haslo-123456')
})

test('a trashed admin with a live session is no longer an admin', async () => {
  const email = `admin-${crypto.randomUUID()}@example.com`
  const { userId } = await seedAdmin(adminClient(), email, 'Haslo-123456')
  const client = await signedInClient(email, 'Haslo-123456')
  expect((await client.rpc('is_admin')).data).toBe(true)
  await markTrashed(userId)
  expect((await client.rpc('is_admin')).data).toBe(false)
  expect((await client.rpc('has_permission', { p: 'settings.view' })).data).toBe(false)
  expect((await client.rpc('trash_list')).error?.code).toBe('42501')
})

test('a trashed carpenter loses every permission', async () => {
  const user = await carpenter()
  expect((await adminClient().from('user_permissions').insert({ user_id: user.id, permission: 'quotes.own', enabled: true })).error).toBeNull()
  expect((await user.client.rpc('has_permission', { p: 'quotes.own' })).data).toBe(true)
  await markTrashed(user.id)
  expect((await user.client.rpc('has_permission', { p: 'quotes.own' })).data).toBe(false)
  expect((await user.client.rpc('my_permissions')).data).toEqual([])
})

test('the trash lists trashed accounts with their role and omits live ones', async () => {
  const trashed = await carpenter()
  const live = await carpenter()
  await markTrashed(trashed.id)
  const { data, error } = await admin.rpc('trash_list')
  expect(error).toBeNull()
  const rows = data as Row[]
  expect(rows.find((r) => r.id === trashed.id)).toMatchObject({
    kind: 'profile',
    name: trashed.email,
    detail: 'stolarz',
    status: '',
    deleted_by_email: adminEmail,
  })
  expect(rows.some((r) => r.id === live.id)).toBe(false)
})

test('a signed-in user cannot mark a profile as trashed', async () => {
  const user = await carpenter()
  await user.client.from('profiles').update({ deleted_at: new Date().toISOString() }).eq('id', user.id)
  await admin.from('profiles').update({ deleted_at: new Date().toISOString() }).eq('id', user.id)
  const { data } = await adminClient().from('profiles').select('deleted_at').eq('id', user.id).single()
  expect(data!.deleted_at).toBeNull()
})

test('a trashed carpenter gets no rows from the accessory names view while a live one does', async () => {
  const live = await carpenter()
  const trashed = await carpenter()
  const id = await newAccessory('handle')
  expect((await live.client.from('accessory_names').select('id').eq('id', id)).data).toHaveLength(1)
  expect((await trashed.client.from('accessory_names').select('id').eq('id', id)).data).toHaveLength(1)
  await markTrashed(trashed.id)
  expect((await trashed.client.from('accessory_names').select('id').eq('id', id)).data).toEqual([])
  expect((await live.client.from('accessory_names').select('id').eq('id', id)).data).toHaveLength(1)
})
