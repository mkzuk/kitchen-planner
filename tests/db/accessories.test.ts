import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { accessoryTypeId, adminClient, anonClient, createTestUser, signedInClient } from './helpers'

const unique = (label: string) => `${label} ${crypto.randomUUID()}`

async function userWithRole(rola: 'stolarz' | 'klient' | null): Promise<SupabaseClient> {
  const user = await createTestUser()
  if (rola) {
    const { error } = await adminClient().from('profiles').update({ rola }).eq('id', user.id)
    if (error) throw error
  }
  return signedInClient(user.email, user.password)
}

let admin: SupabaseClient

let hingeType: string

beforeAll(async () => {
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(adminClient(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  hingeType = await accessoryTypeId('hinge')
})

describe('accessories', () => {
  test('admin can create, withdraw and delete an accessory, but not overwrite its price', async () => {
    const created = await admin.from('accessories').insert({ type_id: hingeType, name: unique('Zawias'), price: 12.5 }).select().single()
    expect(created.error).toBeNull()
    const id = created.data!.id
    expect((await admin.from('accessories').update({ price: 13 }).eq('id', id)).error).not.toBeNull()
    expect((await admin.from('accessories').update({ is_active: false }).eq('id', id)).error).toBeNull()
    const read = await admin.from('accessories').select('price, is_active').eq('id', id).single()
    expect(Number(read.data!.price)).toBe(12.5)
    expect(read.data!.is_active).toBe(false)
    expect((await admin.from('accessories').delete().eq('id', id)).error).toBeNull()
    expect((await admin.from('accessories').select('id').eq('id', id)).data).toHaveLength(0)
  })

  test('assembly time defaults to 0, admin can set it, and it stays within 0–600 minutes', async () => {
    const created = await admin.from('accessories').insert({ type_id: hingeType, name: unique('Zawias'), price: 1 }).select('id, assembly_minutes').single()
    expect(created.error).toBeNull()
    expect(created.data!.assembly_minutes).toBe(0)
    const id = created.data!.id
    const updated = await admin.from('accessories').update({ assembly_minutes: 5 }).eq('id', id).select('assembly_minutes').single()
    expect(updated.error).toBeNull()
    expect(updated.data!.assembly_minutes).toBe(5)
    expect((await admin.from('accessories').update({ assembly_minutes: 601 }).eq('id', id)).error?.code).toBe('23514')
    expect((await admin.from('accessories').update({ assembly_minutes: -1 }).eq('id', id)).error?.code).toBe('23514')
    const inserted = await admin.from('accessories').insert({ type_id: hingeType, name: unique('Zawias'), price: 1, assembly_minutes: 600 }).select('assembly_minutes').single()
    expect(inserted.data?.assembly_minutes).toBe(600)
  })

  test('duplicate name is rejected case-insensitively', async () => {
    const name = unique('Zawias X')
    expect((await admin.from('accessories').insert({ type_id: hingeType, name, price: 1 })).error).toBeNull()
    const second = await admin.from('accessories').insert({ type_id: hingeType, name: name.toLowerCase(), price: 1 })
    expect(second.error?.code).toBe('23505')
  })

  test('name must be trimmed and non-empty, price non-negative', async () => {
    for (const row of [
      { name: ` ${unique('Zawias')} `, price: 1, type_id: hingeType },
      { name: '', price: 1, type_id: hingeType },
      { name: unique('Zawias'), price: -1, type_id: hingeType },
    ]) {
      expect((await admin.from('accessories').insert(row)).error?.code).toBe('23514')
    }
  })

  test('carpenter without accessories.edit cannot write accessories', async () => {
    await adminClient().from('role_permissions').upsert({ permission: 'accessories.edit', enabled: false }, { onConflict: 'permission' })
    const carpenter = await userWithRole('stolarz')
    expect((await carpenter.from('accessories').insert({ type_id: hingeType, name: unique('Hack'), price: 1 })).error).not.toBeNull()
  })

  test('user without role cannot read names view', async () => {
    const noRole = await userWithRole(null)
    const read = await noRole.from('accessory_names').select('*')
    expect(read.error).toBeNull()
    expect(read.data).toHaveLength(0)
  })

  test('client cannot read names view', async () => {
    const client = await userWithRole('klient')
    const read = await client.from('accessory_names').select('*')
    expect(read.error).toBeNull()
    expect(read.data).toHaveLength(0)
  })

  test('carpenter reads only active names without prices', async () => {
    const active = unique('Aktywne')
    const inactive = unique('Wycofane')
    expect((await admin.from('accessories').insert({ type_id: hingeType, name: active, price: 5 })).error).toBeNull()
    expect((await admin.from('accessories').insert({ type_id: hingeType, name: inactive, price: 5, is_active: false })).error).toBeNull()
    const carpenter = await userWithRole('stolarz')
    const { data, error } = await carpenter.from('accessory_names').select('*').in('name', [active, inactive])
    expect(error).toBeNull()
    const names = data!.map((r) => r.name)
    expect(names).toContain(active)
    expect(names).not.toContain(inactive)
    expect(Object.keys(data![0]).sort()).toEqual(['id', 'name'])
  })

  test('anon cannot read accessories', async () => {
    const anon = anonClient()
    for (const source of ['accessories', 'accessory_names']) {
      const { data } = await anon.from(source).select('*')
      expect(data ?? []).toHaveLength(0)
    }
  })
})
