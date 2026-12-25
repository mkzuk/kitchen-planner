import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { PERMISSIONS } from '../../src/permissions/catalog'
import { adminClient, createTestUser, ensureSharedDefaults, plainBackend, signedInClient } from './helpers'

const service = () => adminClient()

let admin: SupabaseClient
let adminId: string
let superuser: SupabaseClient
let backupId: string

const newAdmin = async (flagged = false) => {
  const email = `admin-${crypto.randomUUID()}@example.com`
  const { userId } = await seedAdmin(service(), email, 'Haslo-123456')
  if (flagged) {
    const { error } = await service().from('profiles').update({ is_superuser: true }).eq('id', userId)
    if (error) throw error
  }
  return { id: userId, client: await signedInClient(email, 'Haslo-123456') }
}

const newCarpenterWithEveryPermission = async () => {
  const user = await createTestUser()
  const { error } = await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  if (error) throw error
  const grants = await service().from('user_permissions').insert(PERMISSIONS.map((p) => ({ user_id: user.id, permission: p.key, enabled: true })))
  if (grants.error) throw grants.error
  return { id: user.id, client: await signedInClient(user.email, user.password) }
}

const setModule = async (enabled: boolean) => {
  const { error } = await service().from('app_modules').update({ enabled }).eq('module', 'backups')
  if (error) throw error
}

const visibleBackups = async (client: SupabaseClient) => {
  const { data, error } = await client.from('backups').select('id').eq('id', backupId)
  expect(error).toBeNull()
  return data!
}

beforeAll(async () => {
  await ensureSharedDefaults()
  const plain = await newAdmin()
  admin = plain.client
  adminId = plain.id
  superuser = (await newAdmin(true)).client
  const { data, error } = await service()
    .from('backups')
    .insert({ created_by: adminId, size_bytes: 123, migration: '20261128100000', path: `${crypto.randomUUID()}.json` })
    .select('id')
    .single()
  if (error) throw error
  backupId = data.id
})

afterEach(async () => {
  await setModule(true)
})

afterAll(async () => {
  const { error } = await service().from('backups').delete().eq('id', backupId)
  if (error) throw error
})

test('backups.manage is not a valid permission key', async () => {
  const role = await service().from('role_permissions').upsert({ permission: 'backups.manage', enabled: false }, { onConflict: 'permission' })
  expect(role.error?.code).toBe('23514')
})

test('the backups module is seeded enabled', async () => {
  const { data, error } = await service().from('app_modules').select('enabled').eq('module', 'backups').single()
  expect(error).toBeNull()
  expect(data!.enabled).toBe(true)
})

test('only administrators read backup rows, never a carpenter with every permission', async () => {
  const carpenter = await newCarpenterWithEveryPermission()
  expect((await carpenter.client.rpc('my_permissions')).data).toHaveLength(PERMISSIONS.length)
  expect(await visibleBackups(carpenter.client)).toEqual([])
  expect(await visibleBackups(admin)).toHaveLength(1)
})

test('with the backups module off only a superuser reads backup rows', async () => {
  await setModule(false)
  expect(await visibleBackups(admin)).toEqual([])
  expect(await visibleBackups(superuser)).toHaveLength(1)
})

test('signed-in users cannot write backup rows', async () => {
  const insert = await admin.from('backups').insert({ created_by: adminId, size_bytes: 1, migration: 'x', path: 'x.json' })
  expect(insert.error).not.toBeNull()
  await admin.from('backups').update({ size_bytes: 999 }).eq('id', backupId)
  await admin.from('backups').delete().eq('id', backupId)
  const { data } = await service().from('backups').select('size_bytes').eq('id', backupId).single()
  expect(data!.size_bytes).toBe(123)
})

test('backup helpers run only for the service role', async () => {
  for (const fn of ['backup_tables', 'backup_table_keys', 'latest_migration']) {
    expect((await admin.rpc(fn)).error?.code).toBe('42501')
  }
  expect((await admin.rpc('backup_export', { p_email: null })).error?.code).toBe('42501')
  const tables = await service().rpc('backup_tables')
  expect(tables.error).toBeNull()
  expect(tables.data).toEqual(expect.arrayContaining(['profiles', 'quotes', 'app_modules']))
  expect(tables.data).not.toContain('backups')
  const keys = await service().rpc('backup_table_keys')
  expect(keys.error).toBeNull()
  expect(keys.data).toHaveLength(tables.data!.length)
  expect(keys.data).toEqual(expect.arrayContaining([
    { table_name: 'cabinets', key_columns: ['id'] },
    { table_name: 'quote_items', key_columns: ['quote_id', 'position'] },
  ]))
  const migration = await service().rpc('latest_migration')
  expect(migration.error).toBeNull()
  expect(migration.data as string >= '20261128100000').toBe(true)
})

test.skipIf(plainBackend)('the backups bucket is private and closed to signed-in users', async () => {
  const { data, error } = await service().storage.getBucket('backups')
  expect(error).toBeNull()
  expect(data!.public).toBe(false)
  const upload = await admin.storage.from('backups').upload(`${crypto.randomUUID()}.json`, new Blob(['{}']))
  expect(upload.error).not.toBeNull()
  const list = await admin.storage.from('backups').list()
  expect(list.data ?? []).toEqual([])
})

async function readTable(table: string, keys: string[]) {
  const rows: unknown[] = []
  for (let from = 0; ; from += 1000) {
    let query = service().from(table).select('*')
    for (const key of keys) query = query.order(key)
    const { data, error } = await query.range(from, from + 999)
    if (error) throw error
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

test('backup_export returns every backed-up table as a per-table read returns it, with matching counts', async () => {
  const exported = await service().rpc('backup_export', { p_email: 'kopia@example.com' })
  expect(exported.error).toBeNull()
  const { meta, data } = exported.data as { meta: Record<string, unknown>; data: Record<string, unknown[]> }
  expect(meta).toEqual({
    created_at: expect.any(String),
    created_by_email: 'kopia@example.com',
    migration: (await service().rpc('latest_migration')).data,
    app: 'furniture-planner',
    tables: expect.any(Object),
  })
  expect(Object.keys(meta)).toEqual(['created_at', 'created_by_email', 'migration', 'app', 'tables'])
  const keys = (await service().rpc('backup_table_keys')).data as { table_name: string; key_columns: string[] }[]
  expect(Object.keys(data)).toEqual(keys.map((k) => k.table_name))
  for (const { table_name, key_columns } of keys) {
    const rows = await readTable(table_name, key_columns)
    expect(data[table_name], table_name).toEqual(rows)
    expect((meta.tables as Record<string, number>)[table_name], table_name).toBe(rows.length)
  }
  expect(data.backups).toBeUndefined()
})
