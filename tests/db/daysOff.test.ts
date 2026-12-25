import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, anonClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const used: string[] = []
const freshDate = () => {
  const d = new Date(Date.UTC(2100 + Math.floor(Math.random() * 400), 0, 1 + Math.floor(Math.random() * 365)))
  const iso = d.toISOString().slice(0, 10)
  used.push(iso)
  return iso
}

let admin: SupabaseClient
let adminId: string

const carpenter = async (permissions: string[] = []) => {
  const user = await createTestUser()
  const role = await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  if (role.error) throw role.error
  if (permissions.length) {
    const grants = await service().from('user_permissions').insert(permissions.map((permission) => ({ user_id: user.id, permission, enabled: true })))
    if (grants.error) throw grants.error
  }
  return { id: user.id, client: await signedInClient(user.email, user.password) }
}

const setProductionModule = async (enabled: boolean) => {
  const { error } = await service().from('app_modules').update({ enabled }).eq('module', 'production')
  if (error) throw error
}

const exists = async (date: string) => ((await service().from('days_off').select('date').eq('date', date)).data ?? []).length === 1

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  adminId = (await seedAdmin(service(), email, 'Haslo-123456')).userId
  admin = await signedInClient(email, 'Haslo-123456')
})

afterEach(() => setProductionModule(true))

afterAll(async () => {
  await service().from('days_off').delete().in('date', used)
})

test('an admin adds, reads and deletes a day off, recorded as its author', async () => {
  const date = freshDate()
  const added = await admin.from('days_off').insert({ date, name: 'Inwentaryzacja' }).select('date, name, created_by').single()
  expect(added.error).toBeNull()
  expect(added.data).toEqual({ date, name: 'Inwentaryzacja', created_by: adminId })
  expect((await admin.from('days_off').insert({ date, name: 'Drugi raz' })).error?.code).toBe('23505')

  const removed = await admin.from('days_off').delete().eq('date', date).select('date')
  expect(removed.error).toBeNull()
  expect(removed.data).toHaveLength(1)
  expect(await exists(date)).toBe(false)
})

test('an admin renames a day off but cannot change its date or author', async () => {
  const date = freshDate()
  expect((await admin.from('days_off').insert({ date, name: 'Inwentarz' })).error).toBeNull()
  const renamed = await admin.from('days_off').update({ name: 'Inwentaryzacja' }).eq('date', date).select('name').single()
  expect(renamed.error).toBeNull()
  expect(renamed.data!.name).toBe('Inwentaryzacja')
  expect((await admin.from('days_off').update({ name: ' ' }).eq('date', date)).error?.code).toBe('23514')
  expect((await admin.from('days_off').update({ date: freshDate() }).eq('date', date)).error?.code).toBe('42501')
  expect((await admin.from('days_off').update({ created_by: null }).eq('date', date)).error?.code).toBe('42501')
  expect(await exists(date)).toBe(true)
})

test('the name is required, trimmed and at most 60 characters', async () => {
  for (const name of ['', ' ', ' Urlop', 'x'.repeat(61)]) {
    expect((await admin.from('days_off').insert({ date: freshDate(), name })).error?.code, JSON.stringify(name)).toBe('23514')
  }
  expect((await admin.from('days_off').insert({ date: freshDate(), name: 'x'.repeat(60) })).error).toBeNull()
})

test('the author cannot be chosen by the client', async () => {
  const other = await createTestUser()
  const { error } = await admin.from('days_off').insert({ date: freshDate(), name: 'Urlop', created_by: other.id })
  expect(error?.code).toBe('42501')
})

test('a carpenter reads days off but cannot add or delete them', async () => {
  const date = freshDate()
  expect((await service().from('days_off').insert({ date, name: 'Urlop firmowy' })).error).toBeNull()
  const { client } = await carpenter()

  const read = await client.from('days_off').select('date, name').eq('date', date)
  expect(read.error).toBeNull()
  expect(read.data).toEqual([{ date, name: 'Urlop firmowy' }])

  expect((await client.from('days_off').insert({ date: freshDate(), name: 'Nie wolno' })).error?.code).toBe('42501')
  const removed = await client.from('days_off').delete().eq('date', date).select('date')
  expect(removed.data ?? []).toHaveLength(0)
  expect(await exists(date)).toBe(true)
})

test('a carpenter granted settings.edit still cannot add or delete days off', async () => {
  const date = freshDate()
  expect((await service().from('days_off').insert({ date, name: 'Urlop firmowy' })).error).toBeNull()
  const { client } = await carpenter(['settings.edit'])
  expect((await client.from('days_off').insert({ date: freshDate(), name: 'Remont hali' })).error?.code).toBe('42501')
  expect((await client.from('days_off').update({ name: 'Zmiana' }).eq('date', date).select('date')).data ?? []).toHaveLength(0)
  expect((await service().from('days_off').select('name').eq('date', date).single()).data!.name).toBe('Urlop firmowy')
  expect((await client.from('days_off').delete().eq('date', date).select('date')).data ?? []).toHaveLength(0)
  expect(await exists(date)).toBe(true)
})

test('with the production module off nobody sees or changes days off', async () => {
  const date = freshDate()
  expect((await service().from('days_off').insert({ date, name: 'Urlop' })).error).toBeNull()
  await setProductionModule(false)

  expect((await admin.from('days_off').select('date').eq('date', date)).data).toEqual([])
  expect((await admin.from('days_off').insert({ date: freshDate(), name: 'Urlop' })).error?.code).toBe('42501')
  expect((await admin.from('days_off').update({ name: 'Zmiana' }).eq('date', date).select('date')).data ?? []).toHaveLength(0)
  expect((await admin.from('days_off').delete().eq('date', date).select('date')).data ?? []).toHaveLength(0)
  expect(await exists(date)).toBe(true)
})

test('anonymous visitors cannot read days off', async () => {
  const anon = anonClient()
  const { data, error } = await anon.from('days_off').select('date')
  expect(data ?? []).toEqual([])
  expect(error?.code ?? '42501').toBe('42501')
})
