import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { PERMISSIONS } from '../../src/permissions/catalog'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, signedInClient } from './helpers'

async function userWithRole(rola: 'stolarz' | 'klient' | null) {
  const user = await createTestUser()
  if (rola) {
    const { error } = await adminClient().from('profiles').update({ rola }).eq('id', user.id)
    if (error) throw error
  }
  return { id: user.id, client: await signedInClient(user.email, user.password) }
}

async function hasPermission(client: SupabaseClient, p: string) {
  const { data, error } = await client.rpc('has_permission', { p })
  if (error) throw error
  return data as boolean
}

const service = () => adminClient()
let admin: SupabaseClient

beforeAll(async () => {
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('permissions', () => {
  test('every catalog key is accepted and unknown keys are rejected', async () => {
    for (const p of PERMISSIONS) {
      const { error } = await service()
        .from('role_permissions')
        .upsert({ permission: p.key, enabled: p.carpenterDefault }, { onConflict: 'permission' })
      expect(error).toBeNull()
    }
    const bad = await service().from('role_permissions').insert({ permission: 'nope', enabled: true })
    expect(bad.error?.code).toBe('23514')
  })

  test('admin has every permission', async () => {
    const { data, error } = await admin.rpc('my_permissions')
    expect(error).toBeNull()
    expect([...(data as string[])].sort()).toEqual(PERMISSIONS.map((p) => p.key).sort())
  })

  test('carpenter gets role default, then override, then role default again', async () => {
    const { id, client } = await userWithRole('stolarz')
    const setDefault = (enabled: boolean) =>
      service().from('role_permissions').upsert({ permission: 'cabinets.edit', enabled }, { onConflict: 'permission' })
    await setDefault(false)
    expect(await hasPermission(client, 'cabinets.edit')).toBe(false)
    await service().from('user_permissions').insert({ user_id: id, permission: 'cabinets.edit', enabled: true })
    expect(await hasPermission(client, 'cabinets.edit')).toBe(true)
    await service().from('user_permissions').delete().eq('user_id', id)
    expect(await hasPermission(client, 'cabinets.edit')).toBe(false)
    await setDefault(true)
    expect(await hasPermission(client, 'cabinets.edit')).toBe(true)
    await setDefault(false)
  })

  test('client and no-role users have no permissions', async () => {
    for (const rola of ['klient', null] as const) {
      const { client } = await userWithRole(rola)
      const { data, error } = await client.rpc('my_permissions')
      expect(error).toBeNull()
      expect(data).toEqual([])
    }
  })

  test('carpenter cannot read or change permission tables', async () => {
    const { id, client } = await userWithRole('stolarz')
    for (const table of ['role_permissions', 'user_permissions']) {
      const read = await client.from(table).select('*')
      expect(read.error).toBeNull()
      expect(read.data).toHaveLength(0)
    }
    const insert = await client.from('user_permissions').insert({ user_id: id, permission: 'settings.edit', enabled: true })
    expect(insert.error).not.toBeNull()
    const update = await client.from('role_permissions').update({ enabled: true }).eq('permission', 'settings.edit').select()
    expect(update.data ?? []).toHaveLength(0)
  })

  test('admin can list carpenter profiles', async () => {
    const { id, client } = await userWithRole('stolarz')
    const { data } = await admin.from('profiles').select('id').eq('rola', 'stolarz').eq('id', id)
    expect(data!.map((r) => r.id)).toEqual([id])
    const own = await client.from('profiles').select('id')
    expect(own.data).toEqual([{ id }])
  })
})
