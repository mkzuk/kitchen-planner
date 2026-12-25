import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import pg from 'pg'
import { PERMISSIONS } from '../../src/permissions/catalog'
import { sqlAccounts, type SeedTarget } from '../../src/lib/seedAdmin'
import { LOCAL_DB_URL } from '../../scripts/restore-backup'
import { objectStore } from '../../worker/objectStore'
import { callWorker, PLAIN_DB_URL, PLAIN_STORAGE, plainFetch, plainKeys, workerCookie } from './plainBackend'

export const plainBackend = process.env.TEST_BACKEND === 'plain' || process.env.TEST_BACKEND === 'neon'
export const testDbUrl = plainBackend ? PLAIN_DB_URL : LOCAL_DB_URL

let pool: pg.Pool | undefined
export function testDb(): pg.Pool {
  pool ??= new pg.Pool({ connectionString: testDbUrl, max: 2, idleTimeoutMillis: 1000, allowExitOnIdle: true })
  return pool
}

// plainFetch routes /rest/v1 and /auth/v1 by path, whatever PLAIN_REST_URL looks like.
const url = () => (plainBackend ? 'http://plain-backend.invalid' : process.env.VITE_SUPABASE_URL!)
const anonKey = () => (plainBackend ? plainKeys.anon : process.env.VITE_SUPABASE_ANON_KEY!)
const serviceKey = () => (plainBackend ? plainKeys.service : process.env.SUPABASE_SERVICE_ROLE_KEY!)
const noSession = { auth: { persistSession: false, autoRefreshToken: false }, ...(plainBackend && { global: { fetch: plainFetch } }) }

export function adminClient(): SupabaseClient {
  return createClient(url(), serviceKey(), noSession)
}

// What seed-admin uses on each backend: Supabase Auth, or SQL on auth.users.
export function seedTarget(): SupabaseClient | SeedTarget {
  return plainBackend ? { db: adminClient(), accounts: sqlAccounts(testDb()) } : adminClient()
}

export function anonClient(): SupabaseClient {
  return createClient(url(), anonKey(), noSession)
}

export async function createTestUser(
  email = `test-${crypto.randomUUID()}@example.com`,
  password = `Haslo-${crypto.randomUUID()}`,
): Promise<{ id: string; email: string; password: string }> {
  const { data, error } = await adminClient().auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  return { id: data.user.id, email, password }
}

export async function signedInClient(email: string, password: string): Promise<SupabaseClient> {
  const client = anonClient()
  const { error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw error
  return client
}

// Supabase: the Edge Function with the client's bearer token; plain: the Worker in-process with the client's session cookie.
export async function callFunction(client: SupabaseClient, name: string, body: Record<string, unknown> | null): Promise<{ status: number; body: any }> {
  const accessToken = await sessionToken(client)
  const response = plainBackend
    ? await callWorker(`/api/${name}`, { method: 'POST', body, cookie: workerCookie(accessToken) })
    : await fetch(`${process.env.VITE_SUPABASE_URL}/functions/v1/${name}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: process.env.VITE_SUPABASE_ANON_KEY!,
          Authorization: `Bearer ${accessToken ?? process.env.VITE_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify(body),
      })
  return { status: response.status, body: await response.json() }
}

const sessionToken = async (client: SupabaseClient) => (await client.auth.getSession()).data.session?.access_token

// A download URL as the browser would open it: Supabase hands out a signed URL, the Worker a same-origin path behind the cookie.
export async function openDownloadUrl(client: SupabaseClient, url: string): Promise<Response> {
  return plainBackend ? callWorker(url, { cookie: workerCookie(await sessionToken(client)) }) : fetch(url)
}

const plainStore = () =>
  objectStore({ endpoint: PLAIN_STORAGE.STORAGE_ENDPOINT, bucket: PLAIN_STORAGE.STORAGE_BUCKET, keyId: PLAIN_STORAGE.STORAGE_KEY_ID, secret: PLAIN_STORAGE.STORAGE_SECRET })

// Backup files: Supabase Storage bucket `backups`, or the Worker's S3 bucket.
export async function readBackupFile(path: string): Promise<string | null> {
  if (plainBackend) {
    const object = await plainStore().get(path)
    return object ? object.text() : null
  }
  const { data, error } = await adminClient().storage.from('backups').download(path)
  return error ? null : data.text()
}

export async function writeBackupFile(path: string, text: string): Promise<void> {
  const bytes = new TextEncoder().encode(text)
  if (plainBackend) return plainStore().put(path, bytes, bytes.length, 'application/json')
  const { error } = await adminClient().storage.from('backups').upload(path, new Blob([text], { type: 'application/json' }))
  if (error) throw error
}

export async function removeBackupFiles(paths: string[]): Promise<void> {
  if (!paths.length) return
  if (plainBackend) return plainStore().delete(paths)
  const { error } = await adminClient().storage.from('backups').remove(paths)
  if (error) throw error
}

const TYPE_NAMES = { hinge: 'Zawias', handle: 'Uchwyt', runner: 'Prowadnica' } as const

export async function accessoryTypeId(code: 'legs' | 'hanger' | keyof typeof TYPE_NAMES): Promise<string> {
  const query = adminClient().from('accessory_types').select('id')
  const { data, error } = await (code in TYPE_NAMES ? query.ilike('name', TYPE_NAMES[code as keyof typeof TYPE_NAMES]) : query.eq('code', code)).single()
  if (error) throw error
  return data.id
}

export async function newAccessory(code: Parameters<typeof accessoryTypeId>[0], fields: Record<string, unknown> = {}): Promise<string> {
  const { data, error } = await adminClient()
    .from('accessories')
    .insert({ name: `${code} ${crypto.randomUUID()}`, price: 1, type_id: await accessoryTypeId(code), ...fields })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}

export async function mountingFor(type: string): Promise<{ accessory_id: string; quantity: number }[]> {
  if (type === 'lower' || type === 'tall') return [{ accessory_id: await newAccessory('legs'), quantity: 4 }]
  if (type === 'upper') return [{ accessory_id: await newAccessory('hanger'), quantity: 1 }]
  return []
}

export async function ensureSharedDefaults(): Promise<void> {
  const db = adminClient()
  const settings = await db
    .from('furniture_settings')
    .upsert({ id: true, vat_accessories: 23, vat_plates: 23, vat_worktops: 23, quote_coefficient: 2.5 }, { ignoreDuplicates: true })
  if (settings.error) throw settings.error
  const defaults = PERMISSIONS.map((p) => ({ permission: p.key, enabled: p.carpenterDefault }))
  const permissions = await db.from('role_permissions').upsert(defaults, { onConflict: 'permission', ignoreDuplicates: true })
  if (permissions.error) throw permissions.error
}

const SHARED_ROWS = { furniture_settings: 'id', role_permissions: 'permission', app_modules: 'module', company_profile: 'id' } as const

export async function snapshotSharedRows(): Promise<() => Promise<void>> {
  const db = adminClient()
  const saved = await Promise.all(
    Object.entries(SHARED_ROWS).map(async ([table, key]) => {
      const { data, error } = await db.from(table).select('*')
      if (error) throw error
      return { table, key, rows: data as Record<string, unknown>[] }
    }),
  )
  return async () => {
    for (const { table, key, rows } of saved) {
      const kept = rows.map((r) => JSON.stringify(String(r[key]))).join(',')
      const extra = db.from(table).delete()
      const deleted = await (rows.length ? extra.not(key, 'in', `(${kept})`) : extra.not(key, 'is', null))
      if (deleted.error) throw deleted.error
      if (!rows.length) continue
      const { error } = await db.from(table).upsert(rows, { onConflict: key })
      if (error) throw error
    }
  }
}
