import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, anonClient, callFunction, createTestUser, ensureSharedDefaults, plainBackend, signedInClient } from './helpers'
import { callWorker, workerCookie } from './plainBackend'

const service = () => adminClient()
const randomEmail = (label: string) => `${label}-${crypto.randomUUID()}@example.com`
const PASSWORD = 'Haslo-123456'

const call = (client: SupabaseClient, body: Record<string, unknown>) => callFunction(client, 'admin-users', body)

async function newAdmin() {
  const email = randomEmail('admin')
  const { userId } = await seedAdmin(service(), email, PASSWORD)
  return { id: userId, email, client: await signedInClient(email, PASSWORD) }
}

async function newSuperuser() {
  const created = await newAdmin()
  const { error } = await service().from('profiles').update({ is_superuser: true }).eq('id', created.id)
  if (error) throw error
  return created
}

async function newCarpenter() {
  const user = await createTestUser()
  await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  return { ...user, client: await signedInClient(user.email, user.password) }
}

const trash = async (id: string) => expect((await call(admin.client, { action: 'delete', user_id: id })).status).toBe(200)

const listed = async (role: string, id: string) =>
  ((await call(admin.client, { action: 'list', role })).body.users as { id: string }[]).some((u) => u.id === id)

const canSignIn = async (email: string, password: string) => !(await anonClient().auth.signInWithPassword({ email, password })).error

let admin: Awaited<ReturnType<typeof newAdmin>>

beforeAll(async () => {
  await ensureSharedDefaults()
  admin = await newAdmin()
})

afterEach(async () => {
  await service().from('role_permissions').upsert({ permission: 'carpenters.manage', enabled: false }, { onConflict: 'permission' })
})

describe('admin-users function', () => {
  test('requires a signed-in caller', async () => {
    expect((await call(anonClient(), { action: 'list', role: 'stolarz' })).body.error).toBe('not_authenticated')
  })

  test('admin creates a carpenter who can sign in at once; duplicate e-mail is rejected', async () => {
    const email = randomEmail('stolarz')
    const created = await call(admin.client, { action: 'create', email, password: PASSWORD, role: 'stolarz' })
    expect(created.status).toBe(200)
    const profile = await service().from('profiles').select('rola, is_active').eq('id', created.body.user.id).single()
    expect(profile.data).toEqual({ rola: 'stolarz', is_active: true })
    expect(await canSignIn(email, PASSWORD)).toBe(true)
    expect((await call(admin.client, { action: 'create', email: email.toUpperCase(), password: PASSWORD, role: 'stolarz' })).body.error).toBe('email_exists')
    expect((await call(admin.client, { action: 'create', email: randomEmail('x'), password: 'short', role: 'stolarz' })).body.error).toBe('weak_password')
    expect((await call(admin.client, { action: 'create', email: randomEmail('x'), password: PASSWORD, role: 'klient' })).body.error).toBe('invalid')
  })

  test('list returns accounts of the role with status', async () => {
    const carpenter = await newCarpenter()
    const { body } = await call(admin.client, { action: 'list', role: 'stolarz' })
    const row = body.users.find((u: { id: string }) => u.id === carpenter.id)
    expect(row).toMatchObject({ email: carpenter.email, is_active: true })
    expect(typeof row.created_at).toBe('string')
  })

  test('list returns every account even past a thousand', { timeout: 180_000 }, async () => {
    const ids: string[] = []
    const inBatches = async <T,>(items: T[], size: number, run: (batch: T[]) => Promise<unknown>) => {
      for (let i = 0; i < items.length; i += size) await run(items.slice(i, i + size))
    }
    try {
      await inBatches(Array.from({ length: 1001 }, (_, i) => i), 50, (batch) =>
        Promise.all(
          batch.map(async () => {
            const { data, error } = await service().auth.admin.createUser({ email: randomEmail('bulk'), email_confirm: true })
            if (error) throw error
            ids.push(data.user.id)
          }),
        ),
      )
      await inBatches(ids, 200, async (batch) => {
        const { error } = await service().from('profiles').update({ rola: 'stolarz', is_active: true }).in('id', batch)
        if (error) throw error
      })
      const { body } = await call(admin.client, { action: 'list', role: 'stolarz' })
      const listed = new Set((body.users as { id: string }[]).map((u) => u.id))
      expect(ids.filter((id) => !listed.has(id))).toEqual([])
      expect(listed.size).toBe(body.users.length)
    } finally {
      await inBatches(ids, 50, (batch) => Promise.all(batch.map((id) => service().auth.admin.deleteUser(id))))
    }
  })

  test('deactivation blocks sign-in and data; activation restores it', async () => {
    const carpenter = await newCarpenter()
    expect((await call(admin.client, { action: 'set_active', user_id: carpenter.id, active: false })).status).toBe(200)
    expect(await canSignIn(carpenter.email, carpenter.password)).toBe(false)
    expect((await carpenter.client.rpc('has_permission', { p: 'settings.view' })).data).toBe(false)
    expect((await call(admin.client, { action: 'set_active', user_id: carpenter.id, active: true })).status).toBe(200)
    expect(await canSignIn(carpenter.email, carpenter.password)).toBe(true)
  })

  test('admin sets a new password for another account', async () => {
    const carpenter = await newCarpenter()
    expect((await call(admin.client, { action: 'set_password', user_id: carpenter.id, password: 'Nowe-haslo-987' })).status).toBe(200)
    expect(await canSignIn(carpenter.email, 'Nowe-haslo-987')).toBe(true)
    expect((await call(admin.client, { action: 'set_password', user_id: carpenter.id, password: '1234567' })).body.error).toBe('weak_password')
  })

  test.runIf(plainBackend)('deactivation and a new password end the account sessions', async () => {
    const tokenStatus = async (client: SupabaseClient) =>
      (await callWorker('/api/auth/token', { cookie: workerCookie((await client.auth.getSession()).data.session?.access_token) })).status
    const deactivated = await newCarpenter()
    expect(await tokenStatus(deactivated.client)).toBe(200)
    expect((await call(admin.client, { action: 'set_active', user_id: deactivated.id, active: false })).status).toBe(200)
    expect(await tokenStatus(deactivated.client)).toBe(401)

    const reset = await newCarpenter()
    expect((await call(admin.client, { action: 'set_password', user_id: reset.id, password: 'Nowe-haslo-987' })).status).toBe(200)
    expect(await tokenStatus(reset.client)).toBe(401)
    expect(await canSignIn(reset.email, 'Nowe-haslo-987')).toBe(true)
  })

  test('nobody can deactivate, delete or reset themselves through the list', async () => {
    for (const body of [
      { action: 'set_active', user_id: admin.id, active: false },
      { action: 'delete', user_id: admin.id },
      { action: 'set_password', user_id: admin.id, password: PASSWORD },
    ]) {
      expect((await call(admin.client, body)).body.error).toBe('self')
    }
  })

  test('a deactivated admin cannot manage accounts, so an active admin always remains', async () => {
    const other = await newAdmin()
    expect((await call(admin.client, { action: 'set_active', user_id: other.id, active: false })).status).toBe(200)
    for (const body of [
      { action: 'list', role: 'admin' },
      { action: 'set_active', user_id: admin.id, active: false },
    ]) {
      const result = await call(other.client, body)
      expect(['forbidden', 'not_authenticated']).toContain(result.body.error)
    }
    expect((await call(admin.client, { action: 'delete', user_id: other.id })).status).toBe(200)
  })

  test('a trashed admin with a live session cannot manage accounts', async () => {
    const other = await newAdmin()
    await trash(other.id)
    const result = await call(other.client, { action: 'list', role: 'stolarz' })
    expect(['forbidden', 'not_authenticated']).toContain(result.body.error)
  })

  test('carpenter needs carpenters.manage and can never manage admins', async () => {
    const manager = await newCarpenter()
    const target = await newCarpenter()
    expect((await call(manager.client, { action: 'list', role: 'stolarz' })).body.error).toBe('forbidden')
    await service().from('role_permissions').upsert({ permission: 'carpenters.manage', enabled: true }, { onConflict: 'permission' })
    expect((await call(manager.client, { action: 'list', role: 'stolarz' })).status).toBe(200)
    expect((await call(manager.client, { action: 'set_active', user_id: target.id, active: false })).status).toBe(200)
    expect((await call(manager.client, { action: 'list', role: 'admin' })).body.error).toBe('forbidden')
    expect((await call(manager.client, { action: 'set_active', user_id: admin.id, active: false })).body.error).toBe('forbidden')
    expect((await call(manager.client, { action: 'create', email: randomEmail('a'), password: PASSWORD, role: 'admin' })).body.error).toBe('forbidden')
    const trashed = await newCarpenter()
    await trash(trashed.id)
    for (const action of ['restore', 'purge']) {
      const result = await call(manager.client, { action, user_id: trashed.id })
      expect([result.status, result.body.error]).toEqual([403, 'forbidden'])
    }
  })

  test('delete moves an account without projects to the trash', async () => {
    const carpenter = await newCarpenter()
    await trash(carpenter.id)
    const profile = (await service().from('profiles').select('deleted_at, deleted_by').eq('id', carpenter.id).single()).data!
    expect(profile.deleted_at).not.toBeNull()
    expect(profile.deleted_by).toBe(admin.id)
    expect(await canSignIn(carpenter.email, carpenter.password)).toBe(false)
    expect(await listed('stolarz', carpenter.id)).toBe(false)
    for (const body of [
      { action: 'delete', user_id: carpenter.id },
      { action: 'set_active', user_id: carpenter.id, active: true },
      { action: 'set_password', user_id: carpenter.id, password: PASSWORD },
    ]) {
      const result = await call(admin.client, body)
      expect([result.status, result.body.error]).toEqual([404, 'not_found'])
    }
  })

  test('delete refuses an account that created a project, even a trashed one', async () => {
    const carpenter = await newCarpenter()
    await service().from('user_permissions').insert({ user_id: carpenter.id, permission: 'quotes.own', enabled: true })
    const { data: quote, error } = await carpenter.client.rpc('create_quote', { p_name: `Kuchnia ${crypto.randomUUID()}` })
    expect(error).toBeNull()
    expect((await carpenter.client.from('quotes').delete().eq('id', quote)).error).toBeNull()
    expect((await service().from('quotes').select('deleted_at').eq('id', quote).single()).data!.deleted_at).not.toBeNull()
    const result = await call(admin.client, { action: 'delete', user_id: carpenter.id })
    expect([result.status, result.body.error]).toEqual([409, 'has_data'])
    expect((await service().from('profiles').select('deleted_at').eq('id', carpenter.id).single()).data!.deleted_at).toBeNull()
  })

  test('restore brings a trashed account back', async () => {
    const carpenter = await newCarpenter()
    await trash(carpenter.id)
    expect((await call(admin.client, { action: 'restore', user_id: carpenter.id })).status).toBe(200)
    expect((await service().from('profiles').select('deleted_at, deleted_by').eq('id', carpenter.id).single()).data).toEqual({ deleted_at: null, deleted_by: null })
    expect(await canSignIn(carpenter.email, carpenter.password)).toBe(true)
    expect(await listed('stolarz', carpenter.id)).toBe(true)
  })

  test('restore keeps a deactivated account deactivated', async () => {
    const carpenter = await newCarpenter()
    expect((await call(admin.client, { action: 'set_active', user_id: carpenter.id, active: false })).status).toBe(200)
    await trash(carpenter.id)
    expect((await call(admin.client, { action: 'restore', user_id: carpenter.id })).status).toBe(200)
    expect((await service().from('profiles').select('is_active').eq('id', carpenter.id).single()).data!.is_active).toBe(false)
    expect(await canSignIn(carpenter.email, carpenter.password)).toBe(false)
  })

  test('restore and purge refuse an account that is not in the trash', async () => {
    const carpenter = await newCarpenter()
    for (const action of ['restore', 'purge']) {
      const result = await call(admin.client, { action, user_id: carpenter.id })
      expect([result.status, result.body.error]).toEqual([404, 'not_in_trash'])
    }
    expect(await canSignIn(carpenter.email, carpenter.password)).toBe(true)
  })

  test('purge deletes a trashed account for good', async () => {
    const carpenter = await newCarpenter()
    await trash(carpenter.id)
    expect((await call(admin.client, { action: 'purge', user_id: carpenter.id })).status).toBe(200)
    expect((await service().auth.admin.getUserById(carpenter.id)).data.user).toBeNull()
    expect((await service().from('profiles').select('id').eq('id', carpenter.id)).data).toHaveLength(0)
  })

  test('superusers are hidden from plain administrators', async () => {
    const superuser = await newSuperuser()
    const target = await newSuperuser()
    expect(await listed('admin', target.id)).toBe(false)
    const rows = (await call(superuser.client, { action: 'list', role: 'admin' })).body.users as { id: string; is_superuser: boolean }[]
    expect(rows.find((u) => u.id === target.id)?.is_superuser).toBe(true)
    expect(rows.find((u) => u.id === admin.id)?.is_superuser).toBe(false)
    for (const body of [
      { action: 'set_active', user_id: target.id, active: false },
      { action: 'set_password', user_id: target.id, password: PASSWORD },
      { action: 'delete', user_id: target.id },
    ]) {
      const result = await call(admin.client, body)
      expect([result.status, result.body.error]).toEqual([404, 'not_found'])
    }
    expect(await canSignIn(target.email, PASSWORD)).toBe(true)
  })

  test('only a superuser grants and revokes the superuser role of another administrator', async () => {
    const superuser = await newSuperuser()
    const other = await newAdmin()
    const carpenter = await newCarpenter()
    const flag = async (id: string) => (await service().from('profiles').select('is_superuser').eq('id', id).single()).data!.is_superuser

    const byAdmin = await call(admin.client, { action: 'set_superuser', user_id: other.id, superuser: true })
    expect([byAdmin.status, byAdmin.body.error]).toEqual([403, 'forbidden'])
    expect(await flag(other.id)).toBe(false)

    expect((await call(superuser.client, { action: 'set_superuser', user_id: other.id, superuser: true })).status).toBe(200)
    expect(await flag(other.id)).toBe(true)
    expect((await call(superuser.client, { action: 'set_superuser', user_id: other.id, superuser: false })).status).toBe(200)
    expect(await flag(other.id)).toBe(false)

    const self = await call(superuser.client, { action: 'set_superuser', user_id: superuser.id, superuser: false })
    expect([self.status, self.body.error]).toEqual([409, 'self'])
    const onCarpenter = await call(superuser.client, { action: 'set_superuser', user_id: carpenter.id, superuser: true })
    expect([onCarpenter.status, onCarpenter.body.error]).toEqual([400, 'invalid'])
  })

  test('the last superuser cannot be revoked', async () => {
    const superuser = await newSuperuser()
    const { data: others } = await service().from('profiles').update({ is_superuser: false }).eq('is_superuser', true).neq('id', superuser.id).select('id')
    try {
      const result = await call(superuser.client, { action: 'set_superuser', user_id: superuser.id, superuser: false })
      expect([result.status, result.body.error]).toEqual([409, 'last_superuser'])
      expect((await service().from('profiles').select('is_superuser').eq('id', superuser.id).single()).data!.is_superuser).toBe(true)
    } finally {
      const ids = (others ?? []).map((o) => o.id)
      if (ids.length) await service().from('profiles').update({ is_superuser: true }).in('id', ids)
    }
  })
})
