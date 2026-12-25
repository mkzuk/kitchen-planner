import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, afterEach, beforeAll, describe, expect, onTestFinished, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { PERMISSIONS } from '../../src/permissions/catalog'
import {
  adminClient,
  anonClient,
  callFunction,
  createTestUser,
  ensureSharedDefaults,
  openDownloadUrl,
  plainBackend,
  readBackupFile,
  removeBackupFiles,
  signedInClient,
  writeBackupFile,
} from './helpers'
import { callWorker } from './plainBackend'

const service = () => adminClient()
const PASSWORD = 'Haslo-123456'

type Backup = { id: string; created_at: string; created_by: string | null; size_bytes: number; migration: string; path: string }
type BackupFile = { meta: { created_by_email: string; migration: string; app: string; tables: Record<string, number> }; data: Record<string, Record<string, unknown>[]> }

const call = (client: SupabaseClient, body: Record<string, unknown> | null) => callFunction(client, 'backups', body)

async function newAdmin(superuser = false) {
  const email = `admin-${crypto.randomUUID()}@example.com`
  const { userId } = await seedAdmin(service(), email, PASSWORD)
  if (superuser) {
    const { error } = await service().from('profiles').update({ is_superuser: true }).eq('id', userId)
    if (error) throw error
  }
  return { id: userId, email, client: await signedInClient(email, PASSWORD) }
}

async function newCarpenter() {
  const user = await createTestUser()
  const { error } = await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  if (error) throw error
  return { ...user, client: await signedInClient(user.email, user.password) }
}

const setModule = async (enabled: boolean) => {
  const { error } = await service().from('app_modules').update({ enabled }).eq('module', 'backups')
  if (error) throw error
}

async function storedFile(path: string): Promise<BackupFile> {
  const text = await readBackupFile(path)
  if (text === null) throw new Error(`${path} is missing`)
  return JSON.parse(text)
}

const fileExists = async (path: string) => (await readBackupFile(path)) !== null

async function clearBackups() {
  const { data, error } = await service().from('backups').select('id, path')
  if (error) throw error
  if (!data.length) return
  await removeBackupFiles(data.map((b) => b.path))
  const removed = await service().from('backups').delete().in('id', data.map((b) => b.id))
  if (removed.error) throw removed.error
}

let admin: Awaited<ReturnType<typeof newAdmin>>

beforeAll(async () => {
  await ensureSharedDefaults()
  await clearBackups()
  admin = await newAdmin()
})

afterEach(async () => {
  await setModule(true)
})

afterAll(async () => {
  await clearBackups()
})

describe('backups function', () => {
  test('create stores a file and a row covering every public table, paging past the row cap', async () => {
    const names = Array.from({ length: 1500 }, () => `Backup ${crypto.randomUUID()}`)
    const rows = names.map((name) => ({ name, cabinet_type: 'topper', width_mm: 600, depth_mm: 300 }))
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await service().from('cabinets').insert(rows.slice(i, i + 500))
      if (error) throw error
    }
    onTestFinished(async () => {
      for (let i = 0; i < names.length; i += 100) {
        const { error } = await service().from('cabinets').delete().in('name', names.slice(i, i + 100))
        if (error) throw error
      }
    })
    const created = await call(admin.client, { action: 'create' })
    expect(created.status).toBe(200)
    const backup = created.body.backup as Backup
    expect(backup.created_by).toBe(admin.id)
    expect(backup.path).toBe(`${backup.id}.json`)
    expect(backup.migration).toBe((await service().rpc('latest_migration')).data)
    expect(created.body.url).toEqual(expect.any(String))
    expect(created.body.filename).toMatch(/^kopia-\d{4}-\d{2}-\d{2}-\d{4}\.json$/)

    const { data: row } = await service().from('backups').select('*').eq('id', backup.id).single()
    expect(row).toEqual(backup)

    const text = (await readBackupFile(backup.path))!
    expect(backup.size_bytes).toBe(new TextEncoder().encode(text).length)

    const file = JSON.parse(text) as BackupFile
    expect(file.meta.app).toBe('furniture-planner')
    expect(file.meta.created_by_email).toBe(admin.email)
    expect(file.meta.migration).toBe(backup.migration)
    const tables = (await service().rpc('backup_tables')).data as string[]
    expect(Object.keys(file.data).sort()).toEqual([...tables].sort())
    expect(Object.keys(file.meta.tables).sort()).toEqual([...tables].sort())
    for (const table of tables) {
      const { count } = await service().from(table).select('*', { count: 'exact', head: true })
      expect(file.data[table], table).toHaveLength(count!)
      expect(file.meta.tables[table], table).toBe(count)
    }
    expect(file.data.cabinets.length).toBeGreaterThan(1500)
    const exported = new Set(file.data.cabinets.map((c) => c.name))
    expect(names.every((name) => exported.has(name))).toBe(true)
    expect(new Set(file.data.cabinets.map((c) => c.id)).size).toBe(file.data.cabinets.length)
  })

  test('list returns backups newest first with the author e-mail', async () => {
    const other = await newAdmin()
    const first = (await call(admin.client, { action: 'create' })).body.backup as Backup
    const second = (await call(other.client, { action: 'create' })).body.backup as Backup
    const listed = await call(admin.client, { action: 'list' })
    expect(listed.status).toBe(200)
    const backups = listed.body.backups as (Backup & { created_by_email: string | null })[]
    expect(backups.slice(0, 2).map((b) => b.id)).toEqual([second.id, first.id])
    expect(backups[0].created_by_email).toBe(other.email)
    expect(backups[1].created_by_email).toBe(admin.email)
    expect(backups[0].size_bytes).toBe(second.size_bytes)
    const times = backups.map((b) => b.created_at)
    expect(times).toEqual([...times].sort().reverse())
  })

  test('download returns a URL serving the stored file', async () => {
    const backup = (await call(admin.client, { action: 'create' })).body.backup as Backup
    const downloaded = await call(admin.client, { action: 'download', id: backup.id })
    expect(downloaded.status).toBe(200)
    expect(downloaded.body.filename).toMatch(/^kopia-.*\.json$/)
    const response = await openDownloadUrl(admin.client, downloaded.body.url)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toContain(downloaded.body.filename)
    expect(await response.json()).toEqual(await storedFile(backup.path))
    expect((await call(admin.client, { action: 'download', id: crypto.randomUUID() })).body.error).toBe('not_found')
  })

  test('delete removes the file and the row', async () => {
    const backup = (await call(admin.client, { action: 'create' })).body.backup as Backup
    expect(await fileExists(backup.path)).toBe(true)
    const deleted = await call(admin.client, { action: 'delete', id: backup.id })
    expect(deleted.status).toBe(200)
    expect(await fileExists(backup.path)).toBe(false)
    expect((await service().from('backups').select('id').eq('id', backup.id)).data).toEqual([])
    const again = await call(admin.client, { action: 'delete', id: backup.id })
    expect(again.status).toBe(404)
    expect(again.body.error).toBe('not_found')
  })

  test('keeps the newest 30 backups; the 31st removes the oldest file and row', async () => {
    await clearBackups()
    const fixtures = Array.from({ length: 30 }, (_, i) => {
      const id = crypto.randomUUID()
      return { id, path: `${id}.json`, created_by: admin.id, size_bytes: 2, migration: 'x', created_at: new Date(Date.UTC(2020, 0, 1, 0, i)).toISOString() }
    })
    for (const fixture of fixtures) await writeBackupFile(fixture.path, '{}')
    const inserted = await service().from('backups').insert(fixtures)
    if (inserted.error) throw inserted.error

    const created = await call(admin.client, { action: 'create' })
    expect(created.status).toBe(200)

    const { data: rows } = await service().from('backups').select('id')
    const ids = rows!.map((r) => r.id)
    expect(ids).toHaveLength(30)
    expect(ids).not.toContain(fixtures[0].id)
    expect(ids).toContain(fixtures[1].id)
    expect(ids).toContain(created.body.backup.id)
    expect(await fileExists(fixtures[0].path)).toBe(false)
    expect(await fileExists(fixtures[1].path)).toBe(true)
  })

  test('a carpenter with every permission is refused on every action', async () => {
    const carpenter = await newCarpenter()
    const grants = await service().from('user_permissions').insert(PERMISSIONS.map((p) => ({ user_id: carpenter.id, permission: p.key, enabled: true })))
    expect(grants.error).toBeNull()
    const backup = (await call(admin.client, { action: 'create' })).body.backup as Backup
    for (const body of [{ action: 'create' }, { action: 'list' }, { action: 'download', id: backup.id }, { action: 'delete', id: backup.id }]) {
      const response = await call(carpenter.client, body)
      expect(response.status, body.action).toBe(403)
      expect(response.body.error).toBe('forbidden')
    }
    expect(await fileExists(backup.path)).toBe(true)
  })

  test.skipIf(!plainBackend)('the file URL serves only a signed-in administrator while the module is on', async () => {
    const backup = (await call(admin.client, { action: 'create' })).body.backup as Backup
    const { url } = (await call(admin.client, { action: 'download', id: backup.id })).body
    const carpenter = await newCarpenter()
    expect((await callWorker(url)).status).toBe(401)
    expect((await openDownloadUrl(carpenter.client, url)).status).toBe(403)
    await setModule(false)
    expect((await openDownloadUrl(admin.client, url)).status).toBe(403)
    await setModule(true)
    expect((await openDownloadUrl(admin.client, '/api/backups/file?id=nope')).status).toBe(404)
    expect((await openDownloadUrl(admin.client, url)).status).toBe(200)
  })

  test('a body that is not a JSON object is invalid', async () => {
    const response = await call(admin.client, null)
    expect(response.status).toBe(400)
    expect(response.body.error).toBe('invalid')
  })

  test('requires a signed-in caller', async () => {
    const response = await call(anonClient(), { action: 'list' })
    expect(response.status).toBe(401)
    expect(response.body.error).toBe('not_authenticated')
  })

  test('with the module off a plain admin is refused and a superuser is not', async () => {
    const superuser = await newAdmin(true)
    await setModule(false)
    for (const action of ['create', 'list']) {
      const response = await call(admin.client, { action })
      expect(response.status, action).toBe(403)
      expect(response.body.error).toBe('forbidden')
    }
    const created = await call(superuser.client, { action: 'create' })
    expect(created.status).toBe(200)
    expect((await call(admin.client, { action: 'download', id: created.body.backup.id })).status).toBe(403)
    expect((await call(admin.client, { action: 'delete', id: created.body.backup.id })).status).toBe(403)
    expect((await call(superuser.client, { action: 'list' })).status).toBe(200)
    expect((await call(superuser.client, { action: 'download', id: created.body.backup.id })).status).toBe(200)
    expect((await call(superuser.client, { action: 'delete', id: created.body.backup.id })).status).toBe(200)
  })
})
