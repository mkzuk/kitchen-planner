import { CALLER_SESSION_SQL } from './adminUsers.ts'
import { serviceToken } from './auth/jwt.ts'
import { hashToken, readSessionToken } from './auth/session.ts'
import { configured, json, noStore, notConfigured, type ConfiguredEnv, type Env } from './env.ts'
import { neonApi, NeonApiError, type NeonApiOptions } from './neonApi.ts'
import { objectStore, type ObjectStore } from './objectStore.ts'
import type { OpenSql, Row, Sql } from './sql.ts'

type ErrorCode = 'not_authenticated' | 'forbidden' | 'not_found' | 'invalid'

export const KEEP_BACKUPS = 30
export const KEEP_NIGHTLY_BRANCHES = 3
export const NIGHTLY_BRANCH = /^nightly-\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const META_HEAD_BYTES = 2048

const BACKUP_FIELDS = `'id', b.id, 'created_at', b.created_at, 'created_by', b.created_by, 'size_bytes', b.size_bytes, 'migration', b.migration, 'path', b.path`
const BACKUP_JSON = `json_build_object(${BACKUP_FIELDS})`

export const ACCESS_SQL = `
select public.is_admin() and public.module_enabled('backups') as allowed,
  coalesce((select email from public.profiles where id = auth.uid()), public.jwt_email()) as email`

export const INSERT_SQL = `
insert into public.backups as b (id, created_at, created_by, size_bytes, migration, path)
values ($1, $2, $3, $4, $5, $6)
returning ${BACKUP_JSON} as backup`

export const FIND_SQL = `select ${BACKUP_JSON} as backup from public.backups b where b.id = $1`

export const LIST_SQL = `
select coalesce(json_agg(json_build_object(${BACKUP_FIELDS}, 'created_by_email', p.email) order by b.created_at desc, b.id desc), '[]') as backups
from public.backups b left join public.profiles p on p.id = b.created_by`

export const BEYOND_KEEP_SQL = `select id, path from public.backups order by created_at desc, id desc offset ${KEEP_BACKUPS}`
export const DELETE_SQL = 'delete from public.backups where id = any($1::uuid[])'

export type Backup = { id: string; created_at: string; created_by: string | null; size_bytes: number; migration: string; path: string }
type BackupsEnv = ConfiguredEnv & { DATA_API_URL: string; STORAGE_ENDPOINT: string; STORAGE_BUCKET: string; STORAGE_KEY_ID: string; STORAGE_SECRET: string }
type Caller = { id: string; allowed: boolean; email: string | null }

const fail = (error: ErrorCode, status: number) => json({ error }, status)

const backupsConfigured = (env: Env): env is BackupsEnv =>
  configured(env) && Boolean(env.DATA_API_URL && env.STORAGE_ENDPOINT && env.STORAGE_BUCKET && env.STORAGE_KEY_ID && env.STORAGE_SECRET)

const store = (env: BackupsEnv, fetchImpl: typeof fetch) =>
  objectStore({ endpoint: env.STORAGE_ENDPOINT, bucket: env.STORAGE_BUCKET, keyId: env.STORAGE_KEY_ID, secret: env.STORAGE_SECRET }, fetchImpl)

export function fileName(createdAt: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Warsaw',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(createdAt))
      .map((p) => [p.type, p.value]),
  )
  return `kopia-${parts.year}-${parts.month}-${parts.day}-${parts.hour}${parts.minute}.json`
}

// backup_export() puts meta.created_at and meta.migration first; the rest of the document is never parsed.
export function readMeta(bytes: Uint8Array): { created_at: string; migration: string } {
  const head = new TextDecoder().decode(bytes.subarray(0, META_HEAD_BYTES))
  const createdAt = /"created_at"\s*:\s*"([^"]+)"/.exec(head)?.[1]
  const migration = /"migration"\s*:\s*"([^"]+)"/.exec(head)?.[1]
  if (!head.startsWith('{"meta"') || !createdAt || !migration) throw new Error(`backup_export returned an unexpected document: ${head.slice(0, 200)}`)
  return { created_at: createdAt, migration }
}

// Streams the export into the bucket: buffering a multi-MB body costs more CPU than the Free plan allows.
async function storeExport(env: BackupsEnv, objects: ObjectStore, path: string, request: Request | null, email: string | null, fetchImpl: typeof fetch) {
  const issuer = env.AUTH_ISSUER ?? (request ? new URL(request.url).origin : 'worker')
  const response = await fetchImpl(`${env.DATA_API_URL.replace(/\/+$/, '')}/rpc/backup_export`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await serviceToken(env.AUTH_JWK, issuer)}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'Accept-Encoding': 'identity',
    },
    body: JSON.stringify({ p_email: email }),
  })
  if (!response.ok || !response.body) throw new Error(`backup_export: ${response.status} ${(await response.text()).slice(0, 300)}`)
  const length = Number(response.headers.get('Content-Length'))
  if (length > 0) {
    await objects.put(path, response.body, length, 'application/json')
    return length
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  await objects.put(path, bytes, bytes.length, 'application/json')
  return bytes.length
}

async function removeBackups(sql: Sql, objects: ObjectStore, backups: Pick<Backup, 'id' | 'path'>[]) {
  if (!backups.length) return
  await objects.delete(backups.map((b) => b.path))
  await sql.query(DELETE_SQL, [backups.map((b) => b.id)])
}

async function createBackup(env: BackupsEnv, sql: Sql, fetchImpl: typeof fetch, request: Request | null, createdBy: string | null, email: string | null): Promise<Backup> {
  const id = crypto.randomUUID()
  const path = `${id}.json`
  const objects = store(env, fetchImpl)
  const size = await storeExport(env, objects, path, request, email, fetchImpl)

  let backup: Backup
  try {
    const meta = readMeta(await objects.head(path, META_HEAD_BYTES))
    const [row] = await sql.query<{ backup: Backup }>(INSERT_SQL, [id, meta.created_at, createdBy, size, meta.migration, path])
    backup = row.backup
  } catch (error) {
    await objects.delete([path]).catch((removeError) => console.error(removeError))
    throw error
  }

  try {
    await removeBackups(sql, objects, await sql.query<{ id: string; path: string }>(BEYOND_KEEP_SQL))
  } catch (pruneError) {
    console.error(pruneError)
  }
  return backup
}

async function callerAccess(request: Request, sql: Sql): Promise<Caller | null> {
  const sid = readSessionToken(request)
  if (!sid) return null
  const [[session], [access]] = await sql.transaction([{ text: CALLER_SESSION_SQL, params: [await hashToken(sid)] }, { text: ACCESS_SQL }])
  if (!session) return null
  return { id: session.id as string, allowed: access?.allowed === true, email: typeof access?.email === 'string' ? access.email : null }
}

async function findBackup(sql: Sql, id: unknown): Promise<Backup | null> {
  if (typeof id !== 'string' || !UUID.test(id)) return null
  const [row] = await sql.query<{ backup: Backup }>(FIND_SQL, [id])
  return row?.backup ?? null
}

const download = (backup: Backup) => ({ url: `/api/backups/file?id=${backup.id}`, filename: fileName(backup.created_at) })

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json()
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export async function backupsRoute(request: Request, env: Env, openSql: OpenSql, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })
  if (!backupsConfigured(env)) return notConfigured()
  const sql = openSql(env.DATABASE_URL)
  const me = await callerAccess(request, sql)
  if (!me) return fail('not_authenticated', 401)
  const body = await readBody(request)
  if (!body) return fail('invalid', 400)
  if (!me.allowed) return fail('forbidden', 403)

  switch (body.action) {
    case 'create': {
      const backup = await createBackup(env, sql, fetchImpl, request, me.id, me.email)
      return json({ backup, ...download(backup) })
    }

    case 'list': {
      const [row] = await sql.query<{ backups: Row[] }>(LIST_SQL)
      return json({ backups: row?.backups ?? [] })
    }

    case 'download': {
      const backup = await findBackup(sql, body.id)
      return backup ? json(download(backup)) : fail('not_found', 404)
    }

    case 'delete': {
      const backup = await findBackup(sql, body.id)
      if (!backup) return fail('not_found', 404)
      await removeBackups(sql, store(env, fetchImpl), [backup])
      return json({ ok: true })
    }

    default:
      return fail('invalid', 400)
  }
}

export async function backupFileRoute(request: Request, env: Env, openSql: OpenSql, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' })
  if (!backupsConfigured(env)) return notConfigured()
  const sql = openSql(env.DATABASE_URL)
  const me = await callerAccess(request, sql)
  if (!me) return fail('not_authenticated', 401)
  if (!me.allowed) return fail('forbidden', 403)
  const backup = await findBackup(sql, new URL(request.url).searchParams.get('id'))
  const object = backup && (await store(env, fetchImpl).get(backup.path))
  if (!backup || !object) return fail('not_found', 404)
  const headers: Record<string, string> = {
    ...noStore,
    'Content-Type': 'application/json',
    'Content-Disposition': `attachment; filename="${fileName(backup.created_at)}"`,
  }
  const length = object.headers.get('Content-Length')
  if (length) headers['Content-Length'] = length
  return new Response(object.body, { headers })
}

export type NightlyOptions = { openSql: OpenSql; fetchImpl?: typeof fetch; neon?: Omit<NeonApiOptions, 'fetchImpl'> }

async function nightlyExport(env: Env, { openSql, fetchImpl = fetch }: NightlyOptions) {
  if (!backupsConfigured(env)) {
    console.log('nightly export skipped: backup secrets are not set')
    return
  }
  const backup = await createBackup(env, openSql(env.DATABASE_URL), fetchImpl, null, null, null)
  console.log(`nightly export ${backup.path}: ${backup.size_bytes} bytes`)
}

async function nightlyBranch(env: Env, now: Date, { fetchImpl = fetch, neon = {} }: NightlyOptions) {
  if (!env.NEON_API_KEY || !env.NEON_PROJECT_ID) {
    console.log('nightly branch skipped: NEON_API_KEY or NEON_PROJECT_ID is not set')
    return
  }
  const api = neonApi(env.NEON_API_KEY, env.NEON_PROJECT_ID, { ...neon, fetchImpl })
  const name = `nightly-${now.toISOString().slice(0, 10)}`
  try {
    await api.createBranch(name)
    console.log(`nightly branch ${name} created`)
  } catch (error) {
    if (!(error instanceof NeonApiError && error.code === 'BRANCH_ALREADY_EXISTS')) throw error
    console.log(`nightly branch ${name} already exists`)
  }
  const stale = (await api.listBranches())
    .filter((b) => NIGHTLY_BRANCH.test(b.name) && !b.default && !b.protected)
    .sort((a, b) => b.name.localeCompare(a.name))
    .slice(KEEP_NIGHTLY_BRANCHES)
  for (const branch of stale) {
    await api.deleteBranch(branch.id)
    console.log(`nightly branch ${branch.name} deleted`)
  }
}

export async function runNightly(env: Env, now: Date, options: NightlyOptions): Promise<void> {
  const failures: unknown[] = []
  for (const [half, run] of [
    ['export', () => nightlyExport(env, options)],
    ['branch', () => nightlyBranch(env, now, options)],
  ] as const) {
    try {
      await run()
    } catch (error) {
      console.error(`nightly ${half} failed`, error)
      failures.push(error)
    }
  }
  if (failures.length) throw new AggregateError(failures, `nightly backup: ${failures.length} part(s) failed`)
}
