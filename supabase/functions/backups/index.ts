import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

type ErrorCode = 'not_authenticated' | 'forbidden' | 'not_found' | 'invalid'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const BUCKET = 'backups'
const KEEP = 30
const PAGE = 1000
const URL_TTL_SECONDS = 60
const COLUMNS = 'id, created_at, created_by, size_bytes, migration, path'

type Backup = { id: string; created_at: string; created_by: string | null; size_bytes: number; migration: string; path: string }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const fail = (error: ErrorCode, status: number) => json({ error }, status)

function fileName(createdAt: string) {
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

async function allRows(service: SupabaseClient, table: string, keys: string[]) {
  const rows: unknown[] = []
  let total: number | null = null
  for (let from = 0; ; from += PAGE) {
    let query = service.from(table).select('*', from === 0 ? { count: 'exact' } : {})
    for (const key of keys) query = query.order(key)
    const { data, error, count } = await query.range(from, from + PAGE - 1)
    if (error) throw error
    if (from === 0) total = count
    rows.push(...data)
    if (data.length < PAGE) break
  }
  if (rows.length !== total) throw new Error(`${table}: read ${rows.length} of ${total} rows`)
  return rows
}

// The local stack's SUPABASE_URL is the internal gateway, which the caller cannot reach.
function callerOrigin(req: Request, url: string) {
  const host = req.headers.get('x-forwarded-host')
  if (new URL(url).hostname !== 'kong' || !host) return url
  const port = req.headers.get('x-forwarded-port')
  return `${req.headers.get('x-forwarded-proto') ?? 'http'}://${host}${port ? `:${port}` : ''}`
}

async function signedUrl(service: SupabaseClient, backup: Backup, publicUrl: string) {
  const filename = fileName(backup.created_at)
  const { data, error } = await service.storage.from(BUCKET).createSignedUrl(backup.path, URL_TTL_SECONDS, { download: filename })
  if (error) throw error
  const signed = new URL(data.signedUrl)
  return { url: new URL(signed.pathname + signed.search, publicUrl).toString(), filename }
}

async function findBackup(service: SupabaseClient, id: unknown) {
  if (typeof id !== 'string') return null
  const { data, error } = await service.from('backups').select(COLUMNS).eq('id', id).maybeSingle()
  if (error && error.code !== '22P02') throw error
  return data as Backup | null
}

async function removeBackups(service: SupabaseClient, backups: Pick<Backup, 'id' | 'path'>[]) {
  if (!backups.length) return
  const removed = await service.storage.from(BUCKET).remove(backups.map((b) => b.path))
  if (removed.error) throw removed.error
  const { error } = await service.from('backups').delete().in('id', backups.map((b) => b.id))
  if (error) throw error
}

async function pruneBackups(service: SupabaseClient) {
  const { data, error } = await service
    .from('backups')
    .select('id, path')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(KEEP, KEEP + PAGE - 1)
  if (error) throw error
  await removeBackups(service, data)
}

async function createBackup(service: SupabaseClient, userId: string, email: string | null) {
  const [keys, migration] = await Promise.all([service.rpc('backup_table_keys'), service.rpc('latest_migration')])
  if (keys.error) throw keys.error
  if (migration.error) throw migration.error

  const data: Record<string, unknown[]> = {}
  const tables: Record<string, number> = {}
  for (const { table_name, key_columns } of keys.data as { table_name: string; key_columns: string[] }[]) {
    data[table_name] = await allRows(service, table_name, key_columns)
    tables[table_name] = data[table_name].length
  }

  const id = crypto.randomUUID()
  const createdAt = new Date().toISOString()
  const meta = { created_at: createdAt, created_by_email: email, migration: migration.data, app: 'furniture-planner', tables }
  const bytes = new TextEncoder().encode(JSON.stringify({ meta, data }))
  const path = `${id}.json`

  const uploaded = await service.storage.from(BUCKET).upload(path, bytes, { contentType: 'application/json' })
  if (uploaded.error) throw uploaded.error
  const { data: backup, error } = await service
    .from('backups')
    .insert({ id, created_at: createdAt, created_by: userId, size_bytes: bytes.length, migration: migration.data, path })
    .select(COLUMNS)
    .single()
  if (error) {
    const removed = await service.storage.from(BUCKET).remove([path])
    if (removed.error) console.error(removed.error)
    throw error
  }

  try {
    await pruneBackups(service)
  } catch (pruneError) {
    console.error(pruneError)
  }

  return backup as Backup
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  const url = Deno.env.get('SUPABASE_URL')!
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  })
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  const { data: auth } = await caller.auth.getUser()
  if (!auth.user) return fail('not_authenticated', 401)

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return fail('invalid', 400)
  }
  if (!body || typeof body !== 'object') return fail('invalid', 400)

  try {
    const [admin, module] = await Promise.all([
      caller.rpc('is_admin'),
      caller.rpc('module_enabled', { p: 'backups' }),
    ])
    if (admin.data !== true || module.data !== true) return fail('forbidden', 403)

    const publicUrl = callerOrigin(req, url)

    switch (body.action) {
      case 'create': {
        const { data: me } = await service.from('profiles').select('email').eq('id', auth.user.id).maybeSingle()
        const backup = await createBackup(service, auth.user.id, me?.email ?? auth.user.email ?? null)
        return json({ backup, ...(await signedUrl(service, backup, publicUrl)) })
      }

      case 'list': {
        const { data, error } = await service
          .from('backups')
          .select(`${COLUMNS}, author:profiles(email)`)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
        if (error) throw error
        const backups = (data as (Backup & { author: { email: string } | null })[]).map(({ author, ...backup }) => ({
          ...backup,
          created_by_email: author?.email ?? null,
        }))
        return json({ backups })
      }

      case 'download': {
        const backup = await findBackup(service, body.id)
        if (!backup) return fail('not_found', 404)
        return json(await signedUrl(service, backup, publicUrl))
      }

      case 'delete': {
        const backup = await findBackup(service, body.id)
        if (!backup) return fail('not_found', 404)
        await removeBackups(service, [backup])
        return json({ ok: true })
      }

      default:
        return fail('invalid', 400)
    }
  } catch (error) {
    console.error(error)
    return json({ error: 'internal' }, 500)
  }
})
