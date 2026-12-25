import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, onTestFinished, test } from 'vitest'
import { databaseRef, loadOrder, projectRef, restoreBackup, type BackupFile } from '../../scripts/restore-backup'
import { seedAdmin } from '../../src/lib/seedAdmin'
import {
  adminClient,
  callFunction,
  createTestUser,
  ensureSharedDefaults,
  mountingFor,
  newAccessory,
  plainBackend,
  readBackupFile,
  removeBackupFiles,
  signedInClient,
  testDb,
  testDbUrl,
} from './helpers'
import { PLAIN_REST_URL } from './plainBackend'

const service = () => adminClient()
const PASSWORD = 'Haslo-123456'
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
const api = () =>
  plainBackend ? { dataApiUrl: PLAIN_REST_URL } : { supabaseUrl: process.env.VITE_SUPABASE_URL!, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY! }
const otherApi = () =>
  plainBackend ? { dataApiUrl: 'https://ep-other-name-a1b2c3d4.apirest.c-7.eu-central-1.aws.neon.tech/neondb/rest/v1' } : { supabaseUrl: 'https://abcdefghij.supabase.co' }
const target = () => ({ dbUrl: testDbUrl, ...api(), log: () => {} })

let admin: SupabaseClient
let adminEmail: string

async function createBackup(): Promise<BackupFile> {
  const { status, body } = await callFunction(admin, 'backups', { action: 'create' })
  if (status !== 200) throw new Error(JSON.stringify(body))
  const text = await readBackupFile(body.backup.path)
  if (text === null) throw new Error(`${body.backup.path} is missing`)
  return JSON.parse(text)
}

async function clearBackups() {
  const { data, error } = await service().from('backups').select('id, path')
  if (error) throw error
  if (!data.length) return
  await removeBackupFiles(data.map((b) => b.path))
  const removed = await service().from('backups').delete().in('id', data.map((b) => b.id))
  if (removed.error) throw removed.error
}

const hash = (rows: Record<string, unknown>[]) =>
  createHash('sha256').update(JSON.stringify(rows.map((r) => JSON.stringify(r)).sort())).digest('hex')

const summary = (file: BackupFile) =>
  Object.fromEntries(Object.entries(file.data).map(([table, rows]) => [table, { count: rows.length, hash: hash(rows) }]))

async function wipeAppTables(tables: string[]) {
  const client = await testDb().connect()
  try {
    const { rows } = await client.query(
      "select conrelid::regclass::text as table, confrelid::regclass::text as references from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace",
    )
    await client.query('begin')
    for (const t of tables) await client.query(`alter table public.${t} disable trigger user`)
    for (const t of loadOrder(tables, rows).reverse()) await client.query(`delete from public.${t}`)
    for (const t of tables) await client.query(`alter table public.${t} enable trigger user`)
    await client.query('commit')
  } finally {
    client.release()
  }
}

async function disabledTriggers(): Promise<string[]> {
  const { rows } = await testDb().query("select tgrelid::regclass::text as t from pg_trigger where not tgisinternal and tgenabled = 'D'")
  return rows.map((r) => r.t)
}

async function seedProject() {
  const carpenter = await createTestUser()
  const promoted = await service().from('profiles').update({ rola: 'stolarz' }).eq('id', carpenter.id)
  if (promoted.error) throw promoted.error
  const carpenterClient = await signedInClient(carpenter.email, carpenter.password)
  const client = await carpenterClient.from('clients').insert({ name: unique('Klient') }).select('id, name').single()
  if (client.error) throw client.error

  const accessoryId = await newAccessory('hinge', { price: 12.5 })
  const repriced = await service().from('accessories').update({ price: 14 }).eq('id', accessoryId)
  if (repriced.error) throw repriced.error

  const cabinet = await service().from('cabinets').insert({ name: unique('Szafka'), cabinet_type: 'upper', width_mm: 600, depth_mm: 300 }).select('id').single()
  if (cabinet.error) throw cabinet.error
  const mounting = (await mountingFor('upper')).map((m) => ({ ...m, cabinet_id: cabinet.data.id }))
  const mounted = await service().from('cabinet_accessories').insert(mounting)
  if (mounted.error) throw mounted.error
  const quoteId = (await admin.rpc('create_quote', { p_name: unique('Kuchnia') })).data as string
  const saved = await admin.rpc('save_quote', {
    p_id: quoteId,
    p_fields: {
      name: unique('Kuchnia'), client_id: client.data.id, client_name: client.data.name, plate_category_id: null, worktop_category_id: null,
      worktop_m: 0, coefficient: 2, lower_height_mm: 720, upper_height_mm: 720, room_width_mm: 3600, room_length_mm: 3000, room_height_mm: 2600,
    },
    p_items: [
      { cabinet_id: cabinet.data.id, wall: 'north', offset_mm: 0, extra_accessories: [{ accessory_id: accessoryId, quantity: 2 }] },
      { cabinet_id: cabinet.data.id, wall: 'north', offset_mm: 600 },
    ],
  })
  if (saved.error) throw saved.error
  return { carpenter, accessoryId, quoteId }
}

beforeAll(async () => {
  await ensureSharedDefaults()
  await clearBackups()
  adminEmail = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), adminEmail, PASSWORD)
  admin = await signedInClient(adminEmail, PASSWORD)
})

afterAll(async () => {
  await clearBackups()
})

describe('restore-backup', { timeout: 60_000 }, () => {
  test('refuses a target with app data unless forced and confirmed, and a target older than the backup', async () => {
    const backup = await createBackup()
    const before = summary(backup)

    await expect(restoreBackup({ ...target(), backup })).rejects.toThrow(/nie jest pusta/i)
    await expect(restoreBackup({ ...target(), backup, force: true, confirm: async () => 'wrong-ref' })).rejects.toThrow(/przerwano/i)
    const newer = { ...backup, meta: { ...backup.meta, migration: '99991231235959' } }
    await expect(restoreBackup({ ...target(), backup: newer })).rejects.toThrow(/starsza niż kopia/i)

    expect(summary(await createBackup())).toEqual(before)
  })

  test('refuses when the database and the API belong to different projects', async () => {
    expect(databaseRef('postgresql://postgres:pw@db.abcdefghij.supabase.co:5432/postgres')).toBe('abcdefghij')
    expect(databaseRef('postgresql://postgres.abcdefghij:pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres')).toBe('abcdefghij')
    expect(databaseRef('postgresql://postgres:pw@example.com:5432/postgres')).toBeNull()
    expect(databaseRef('postgresql://neondb_owner:pw@ep-cool-sun-a1b2c3d4-pooler.c-7.eu-central-1.aws.neon.tech/neondb?sslmode=require')).toBe('ep-cool-sun-a1b2c3d4')
    expect(databaseRef('postgresql://neondb_owner:pw@ep-cool-sun-a1b2c3d4.eu-central-1.aws.neon.tech/neondb')).toBe('ep-cool-sun-a1b2c3d4')
    expect(projectRef('https://ep-cool-sun-a1b2c3d4.apirest.c-7.eu-central-1.aws.neon.tech/neondb/rest/v1')).toBe('ep-cool-sun-a1b2c3d4')

    const backup = await createBackup()
    const before = summary(backup)
    const confirm = async (ref: string) => ref
    await expect(restoreBackup({ ...target(), backup, force: true, confirm, ...otherApi() })).rejects.toThrow(/różne projekty/)
    await expect(restoreBackup({ ...target(), backup, force: true, confirm, dbUrl: 'postgresql://postgres:pw@db.abcdefghij.supabase.co:5432/postgres' })).rejects.toThrow(/różne projekty/)
    await expect(restoreBackup({ ...target(), backup, force: true, confirm, dbUrl: 'postgresql://postgres:pw@example.com:5432/postgres' })).rejects.toThrow(/różne projekty/)
    expect(summary(await createBackup())).toEqual(before)
  })

  test('round-trips every table into a wiped target and recreates missing accounts with the same id', async () => {
    const { carpenter, accessoryId, quoteId } = await seedProject()
    const inactive = await createTestUser()
    const deactivated = await service().from('profiles').update({ rola: 'stolarz', is_active: false }).eq('id', inactive.id)
    if (deactivated.error) throw deactivated.error
    await expect(signedInClient(inactive.email, inactive.password)).resolves.toBeDefined()
    const backup = await createBackup()
    expect(backup.data.quote_items.filter((r) => r.quote_id === quoteId)).toHaveLength(2)
    expect(backup.data.accessory_prices.filter((r) => r.item_id === accessoryId)).toHaveLength(1)

    await wipeAppTables(Object.keys(backup.data))
    const removed = await service().auth.admin.deleteUser(carpenter.id)
    if (removed.error) throw removed.error

    const result = await restoreBackup({ ...target(), backup })
    expect(result.created.map((a) => a.email)).toEqual([carpenter.email])
    expect(result.created[0].id).toBe(carpenter.id)
    await expect(signedInClient(inactive.email, inactive.password)).rejects.toBeDefined()

    expect(summary(await createBackup())).toEqual(summary(backup))
    expect(await disabledTriggers()).toEqual([])

    await expect(signedInClient(carpenter.email, carpenter.password)).rejects.toBeDefined()
    const reset = await service().auth.admin.updateUserById(carpenter.id, { password: PASSWORD })
    if (reset.error) throw reset.error
    const signedIn = await signedInClient(carpenter.email, PASSWORD)
    const { data: me } = await signedIn.from('profiles').select('id, rola').eq('id', carpenter.id).single()
    expect(me).toEqual({ id: carpenter.id, rola: 'stolarz' })
  })

  test('a row pointing at a missing record aborts the restore and leaves the target unchanged', async () => {
    await seedProject()
    const backup = await createBackup()
    const before = summary(backup)
    const orphan = { ...backup.data.quote_items[0], id: crypto.randomUUID(), quote_id: crypto.randomUUID() }
    const broken = { ...backup, data: { ...backup.data, quote_items: [...backup.data.quote_items, orphan] } }
    await expect(restoreBackup({ ...target(), backup: broken, force: true, confirm: async (ref) => ref })).rejects.toThrow(/brakujące rekordy \(quote_items_quote_id_fkey\)/)
    expect(summary(await createBackup())).toEqual(before)
    expect(await disabledTriggers()).toEqual([])
  })

  test('forced restore with the typed project ref replaces the app data and can set the first admin password', async () => {
    const backup = await createBackup()
    const extra = await service().from('clients').insert({ name: unique('Po kopii') }).select('id').single()
    if (extra.error) throw extra.error
    let asked = ''
    const setPassword = { email: adminEmail.toUpperCase(), password: 'Nowe-haslo-123' }
    const stray = await createTestUser()
    onTestFinished(async () => {
      await service().auth.admin.deleteUser(stray.id)
    })
    const result = await restoreBackup({ ...target(), backup, force: true, confirm: async (ref) => ((asked = ref), ref), setPassword })
    expect(result.withoutProfile).toEqual([stray.email])
    expect(asked).toBe(plainBackend ? projectRef(PLAIN_REST_URL) : 'local')
    admin = await signedInClient(adminEmail, 'Nowe-haslo-123')
    expect((await service().from('clients').select('id').eq('id', extra.data.id)).data).toEqual([])
    expect(summary(await createBackup())).toEqual(summary(backup))
  })
})
