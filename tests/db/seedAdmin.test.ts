import { describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, seedTarget, signedInClient } from './helpers'

const randomEmail = () => `admin-${crypto.randomUUID()}@example.com`

async function roleOf(id: string) {
  const { data, error } = await adminClient().from('profiles').select('rola').eq('id', id).single()
  if (error) throw error
  return data.rola
}

async function usersWithEmail(email: string) {
  const { data, error } = await adminClient().auth.admin.listUsers({ perPage: 1000 })
  if (error) throw error
  return data.users.filter((u) => u.email === email)
}

describe('seedAdmin', () => {
  test('creates admin user with admin role', async () => {
    const email = randomEmail()
    const result = await seedAdmin(seedTarget(), email, 'Haslo-123456')
    expect(result.created).toBe(true)
    expect(await roleOf(result.userId)).toBe('admin')
    await expect(signedInClient(email, 'Haslo-123456')).resolves.toBeDefined()
  })

  test('is idempotent', async () => {
    const email = randomEmail()
    const first = await seedAdmin(seedTarget(), email, 'Haslo-123456')
    const second = await seedAdmin(seedTarget(), email, 'Haslo-123456')
    expect(second.created).toBe(false)
    expect(second.userId).toBe(first.userId)
    expect(await usersWithEmail(email)).toHaveLength(1)
    expect(await roleOf(first.userId)).toBe('admin')
  })

  test('promotes existing user without role', async () => {
    const user = await createTestUser()
    const result = await seedAdmin(seedTarget(), user.email.toUpperCase(), 'inne-haslo')
    expect(result.created).toBe(false)
    expect(result.userId).toBe(user.id)
    expect(await roleOf(user.id)).toBe('admin')
    await expect(signedInClient(user.email, user.password)).resolves.toBeDefined()
  })
  test('restores missing profile row', async () => {
    const user = await createTestUser()
    await adminClient().from('profiles').delete().eq('id', user.id)
    const result = await seedAdmin(seedTarget(), user.email, 'inne-haslo')
    expect(result.userId).toBe(user.id)
    expect(await roleOf(user.id)).toBe('admin')
  })

  test('revives a trashed and banned admin', async () => {
    const user = await createTestUser()
    const db = adminClient()
    await db.from('profiles').upsert({ id: user.id, email: user.email, rola: 'admin' }, { onConflict: 'id' })
    const trashed = await db.from('profiles').update({ deleted_at: new Date().toISOString() }).eq('id', user.id)
    if (trashed.error) throw trashed.error
    const banned = await db.auth.admin.updateUserById(user.id, { ban_duration: '876000h' })
    if (banned.error) throw banned.error
    await expect(signedInClient(user.email, user.password)).rejects.toBeDefined()

    await seedAdmin(seedTarget(), user.email, 'inne-haslo')

    const { data, error } = await db.from('profiles').select('rola, deleted_at, deleted_by, is_active').eq('id', user.id).single()
    if (error) throw error
    expect(data).toEqual({ rola: 'admin', deleted_at: null, deleted_by: null, is_active: true })
    await expect(signedInClient(user.email, user.password)).resolves.toBeDefined()
  })

  test('activates a deactivated stolarz as admin', async () => {
    const user = await createTestUser()
    const db = adminClient()
    await db.from('profiles').upsert({ id: user.id, email: user.email, rola: 'stolarz', is_active: false }, { onConflict: 'id' })

    await seedAdmin(seedTarget(), user.email, 'inne-haslo')

    const { data, error } = await db.from('profiles').select('rola, is_active').eq('id', user.id).single()
    if (error) throw error
    expect(data).toEqual({ rola: 'admin', is_active: true })
    await expect(signedInClient(user.email, user.password)).resolves.toBeDefined()
  })

  test('keeps an existing superuser a superuser', async () => {
    const user = await createTestUser()
    const db = adminClient()
    await db.from('profiles').upsert({ id: user.id, email: user.email, rola: 'admin', is_superuser: true }, { onConflict: 'id' })

    await seedAdmin(seedTarget(), user.email, 'inne-haslo')

    const { data, error } = await db.from('profiles').select('is_superuser').eq('id', user.id).single()
    if (error) throw error
    expect(data.is_superuser).toBe(true)
  })
})
