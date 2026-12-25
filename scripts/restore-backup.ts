import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { pathToFileURL } from 'node:url'
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import pg from 'pg'

export type BackupFile = {
  meta: { created_at: string; created_by_email: string | null; migration: string; app: string; tables: Record<string, number> }
  data: Record<string, Record<string, unknown>[]>
}

export type RestoreOptions = {
  backup: BackupFile
  dbUrl: string
  // Set for Neon and plain Postgres: accounts are then restored into auth.users by SQL instead of through Supabase Auth.
  dataApiUrl?: string
  supabaseUrl?: string
  serviceKey?: string
  force?: boolean
  confirm?: (projectRef: string) => Promise<string>
  setPassword?: { email: string; password: string }
  log?: (line: string) => void
}

export type RestoredAccount = { id: string; email: string; active: boolean }
export type RestoreResult = { created: RestoredAccount[]; withoutProfile: string[] }

type Profile = { id: string; email: string; is_active?: boolean; deleted_at?: string | null }
type TargetInfo = {
  migration: string | null
  counts: Record<string, number>
  columns: Record<string, string[]>
  references: { table: string; references: string }[]
}

const BAN_FOREVER = '876000h'
export const LOCAL_DB_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

const ident = (name: string) => `"${name.replaceAll('"', '""')}"`
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`
const isActive = (p: Profile) => p.is_active !== false && !p.deleted_at

const TARGET_INFO_SQL = `select json_build_object(
  'migration', (select max(version) from supabase_migrations.schema_migrations),
  'counts', (select coalesce(json_object_agg(t.table_name, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', t.table_name), false, true, '')))[1]::text::bigint), '{}')
    from information_schema.tables t where t.table_schema = 'public' and t.table_type = 'BASE TABLE'),
  'columns', (select coalesce(json_object_agg(c.table_name, c.cols), '{}') from (
    select table_name, json_agg(column_name order by ordinal_position) as cols from information_schema.columns
    where table_schema = 'public' and is_generated = 'NEVER' group by table_name) c),
  'references', (select coalesce(json_agg(json_build_object('table', conrelid::regclass::text, 'references', confrelid::regclass::text)), '[]')
    from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace and conrelid <> confrelid)
) as info`

const SYNC_BANS_SQL = `update auth.users u
set banned_until = case when p.is_active is false or p.deleted_at is not null then 'infinity'::timestamptz end, updated_at = now()
from public.profiles p
where p.id = u.id and (p.is_active is false or p.deleted_at is not null) is distinct from coalesce(u.banned_until > now(), false)`
const END_BANNED_SESSIONS_SQL = 'delete from auth.sessions s using public.profiles p where p.id = s.user_id and (p.is_active is false or p.deleted_at is not null)'
const SET_PASSWORD_SQL = "update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 10)), updated_at = now() where id = $1"

export function loadOrder(tables: string[], references: TargetInfo['references']): string[] {
  const pending = new Set(tables)
  const order: string[] = []
  while (pending.size) {
    const ready = [...pending].filter((t) => !references.some((r) => r.table === t && r.references !== t && pending.has(r.references)))
    const next = ready.length ? ready : [[...pending][0]]
    for (const t of next.sort()) {
      pending.delete(t)
      order.push(t)
    }
  }
  return order
}

async function inTransaction<T>(client: pg.Client, work: () => Promise<T>): Promise<T> {
  await client.query('begin')
  try {
    const result = await work()
    await client.query('commit')
    return result
  } catch (error) {
    await client.query('rollback')
    const { code, constraint } = error as { code?: string; constraint?: string }
    if (code === '23503') throw new Error(`Kopia zawiera wiersze wskazujące na brakujące rekordy (${constraint}); nic nie zmieniono.`)
    throw error
  }
}

// Foreign keys stay enforced; only user triggers (e.g. the initial price inserts) are off during the load.
async function loadTables(client: pg.Client, backup: BackupFile, order: string[], columns: TargetInfo['columns'], log: (line: string) => void) {
  const each = (tables: string[], statement: (table: string) => string) => client.query(tables.map((t) => statement(`public.${ident(t)}`)).join(';\n'))
  await each(order, (t) => `alter table ${t} disable trigger user`)
  await each([...order].reverse(), (t) => `delete from ${t}`)
  for (const table of order) {
    const rows = backup.data[table]
    if (!rows.length) continue
    const target = new Set(columns[table])
    const cols = Object.keys(rows[0]).filter((c) => target.has(c))
    const dropped = Object.keys(rows[0]).filter((c) => !target.has(c))
    if (dropped.length) log(`${table}: pomijam kolumny, których nie ma w bazie docelowej: ${dropped.join(', ')}`)
    const list = cols.map(ident).join(', ')
    await client.query(
      `insert into public.${ident(table)} (${list}) overriding system value select ${list} from jsonb_populate_recordset(null::public.${ident(table)}, $1::jsonb)`,
      [JSON.stringify(rows)],
    )
  }
  await client.query(`do $$
declare r record; m bigint;
begin
  for r in select table_name, column_name, pg_get_serial_sequence(format('public.%I', table_name), column_name) as seq
    from information_schema.columns where table_schema = 'public' and table_name in (${order.map(literal).join(', ')})
      and pg_get_serial_sequence(format('public.%I', table_name), column_name) is not null
  loop
    execute format('select max(%I) from public.%I', r.column_name, r.table_name) into m;
    perform setval(r.seq, coalesce(m, 1), m is not null);
  end loop;
end $$`)
  await each(order, (t) => `alter table ${t} enable trigger user`)
}

export function projectRef(apiUrl: string): string {
  const host = new URL(apiUrl).hostname
  if (host === '127.0.0.1' || host === 'localhost') return 'local'
  if (host.endsWith('.supabase.co')) return host.split('.')[0]
  return neonEndpoint(host) ?? host
}

const neonEndpoint = (host: string) => host.match(/^(ep-[a-z0-9-]+?)(?:-pooler)?\.(?:[a-z0-9-]+\.)*neon\.tech$/)?.[1] ?? null

export function supabaseDatabaseRef(dbUrl: string): string | null {
  const url = new URL(dbUrl)
  const direct = url.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/)
  if (direct) return direct[1]
  const pooled = decodeURIComponent(url.username).match(/^postgres\.([a-z0-9]+)$/)
  return pooled && url.hostname.endsWith('.pooler.supabase.com') ? pooled[1] : null
}

// Neon: the compute endpoint id, which the Data API host carries too.
export function databaseRef(dbUrl: string): string | null {
  const { hostname } = new URL(dbUrl)
  if (hostname === '127.0.0.1' || hostname === 'localhost') return 'local'
  return supabaseDatabaseRef(dbUrl) ?? neonEndpoint(hostname)
}

const isBanned = (u: User) => !!u.banned_until && new Date(u.banned_until) > new Date()

async function askInTerminal(ref: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return await rl.question(`Wpisz „${ref}”, aby wyczyścić dane aplikacji w tym projekcie i wgrać kopię: `)
  } finally {
    rl.close()
  }
}

async function allUsers(client: SupabaseClient): Promise<User[]> {
  const users: User[] = []
  for (let page = 1; ; page++) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    users.push(...data.users)
    if (data.users.length < 1000) return users
  }
}

function accountChecks(profiles: Profile[], users: { id: string; email?: string | null }[], where: string) {
  const ids = new Set(users.map((u) => u.id))
  const emails = new Set(users.map((u) => u.email?.toLowerCase()))
  const conflicts = profiles.filter((p) => !ids.has(p.id) && emails.has(p.email.toLowerCase()))
  if (conflicts.length) throw new Error(`Te adresy mają już konta o innym id; usuń je ${where} i powtórz: ${conflicts.map((p) => p.email).join(', ')}`)
  const profileIds = new Set(profiles.map((p) => p.id))
  return {
    missing: profiles.filter((p) => !ids.has(p.id)).map((p) => ({ id: p.id, email: p.email, active: isActive(p) })),
    withoutProfile: users.filter((u) => !profileIds.has(u.id)).map((u) => u.email ?? u.id),
  }
}

// Missing accounts get no password hash, so they cannot sign in until a manager sets a password.
async function restoreWithSql(client: pg.Client, profiles: Profile[], load: () => Promise<void>, password?: { id: string; password: string }): Promise<RestoreResult> {
  return inTransaction(client, async () => {
    const { rows: users } = await client.query<{ id: string; email: string | null }>('select id, email from auth.users')
    const { missing, withoutProfile } = accountChecks(profiles, users, '(delete from auth.users)')
    await client.query('alter table auth.users disable trigger user')
    await client.query(
      'insert into auth.users (id, email, email_confirmed_at) select id, lower(trim(email)), now() from jsonb_to_recordset($1::jsonb) as a(id uuid, email text)',
      [JSON.stringify(missing)],
    )
    await load()
    await client.query('alter table auth.users enable trigger user')
    await client.query(SYNC_BANS_SQL)
    await client.query(END_BANNED_SESSIONS_SQL)
    if (password) await client.query(SET_PASSWORD_SQL, [password.id, password.password])
    return { created: missing.filter((a) => a.id !== password?.id), withoutProfile }
  })
}

async function restoreWithGoTrue(
  client: pg.Client,
  profiles: Profile[],
  load: () => Promise<void>,
  auth: SupabaseClient,
  password?: { id: string; email: string; password: string },
): Promise<RestoreResult> {
  const users = await allUsers(auth)
  const byId = new Map(users.map((u) => [u.id, u]))
  const { missing, withoutProfile } = accountChecks(profiles, users, 'w panelu Supabase')

  const created: RestoredAccount[] = []
  try {
    for (const account of missing) {
      const { error } = await auth.auth.admin.createUser({
        id: account.id,
        email: account.email,
        password: randomBytes(24).toString('base64url'),
        email_confirm: true,
        ...(account.active ? {} : { ban_duration: BAN_FOREVER }),
      })
      if (error) throw new Error(`Nie udało się utworzyć konta ${account.email}: ${error.message}`)
      created.push(account)
    }
    await inTransaction(client, load)
  } catch (error) {
    for (const account of created) await auth.auth.admin.deleteUser(account.id)
    throw error
  }

  for (const p of profiles) {
    const user = byId.get(p.id)
    const banned = !isActive(p)
    if (!user || isBanned(user) === banned) continue
    const { error } = await auth.auth.admin.updateUserById(p.id, { ban_duration: banned ? BAN_FOREVER : 'none' })
    if (error) throw new Error(`Wgrano kopię, ale nie udało się ustawić blokady konta ${p.email}: ${error.message}`)
  }

  if (password) {
    const { error } = await auth.auth.admin.updateUserById(password.id, { password: password.password })
    if (error) throw new Error(`Wgrano kopię, ale nie udało się ustawić hasła ${password.email}: ${error.message}`)
  }
  return { created: created.filter((a) => a.id !== password?.id), withoutProfile }
}

export async function restoreBackup(options: RestoreOptions): Promise<RestoreResult> {
  const { backup, dbUrl, dataApiUrl, force = false, confirm = askInTerminal, log = console.log, setPassword } = options
  const apiUrl = dataApiUrl ?? options.supabaseUrl
  if (!apiUrl || (!dataApiUrl && !options.serviceKey)) throw new Error('Podaj adres Data API (Neon) albo adres i klucz service role projektu Supabase.')
  const api = dataApiUrl ? 'Data API' : 'Supabase'
  const ref = projectRef(apiUrl)
  const dbRef = databaseRef(dbUrl)
  const db = new URL(dbUrl)
  log(`Baza: ${db.hostname}:${db.port || 5432}${db.pathname} (projekt ${dbRef ?? 'nieznany'}); ${api}: ${apiUrl} (projekt ${ref})`)
  if (dbRef !== ref)
    throw new Error(`Baza i ${api} wskazują różne projekty (${dbRef ?? 'nieznany'} ≠ ${ref}). Sprawdź --db-url i ${dataApiUrl ? '--data-api-url' : '--supabase-url'}.`)
  if (backup?.meta?.app !== 'furniture-planner' || typeof backup.data !== 'object') throw new Error('To nie jest plik kopii zapasowej tej aplikacji.')
  const profiles = (backup.data.profiles ?? []) as Profile[]
  const passwordFor = setPassword && profiles.find((p) => p.email.toLowerCase() === setPassword.email.toLowerCase())
  if (setPassword && !passwordFor) throw new Error(`W kopii nie ma konta ${setPassword.email}.`)
  if (setPassword && setPassword.password.length < 8) throw new Error('Hasło musi mieć co najmniej 8 znaków.')
  const password = passwordFor ? { id: passwordFor.id, email: passwordFor.email, password: setPassword!.password } : undefined

  const client = new pg.Client({ connectionString: dbUrl })
  await client.connect()
  try {
    const info = (await client.query<{ info: TargetInfo }>(TARGET_INFO_SQL)).rows[0].info
    if (!info.migration || info.migration < backup.meta.migration)
      throw new Error(
        `Baza docelowa jest starsza niż kopia (baza: ${info.migration ?? 'brak migracji'}, kopia: ${backup.meta.migration}). Najpierw uruchom „${dataApiUrl ? 'npm run db:migrate' : 'supabase db push'}”.`,
      )
    // Plate prices became per m² in this migration; older backups hold per-sheet prices.
    if (backup.meta.migration < '20261206100000') throw new Error(`Kopia sprzed migracji cen płyt za m² (${backup.meta.migration}). Po odtworzeniu przelicz ceny płyt ręcznie albo użyj nowszej kopii.`)
    const missing = Object.keys(backup.data).filter((t) => !(t in info.columns))
    if (missing.length) throw new Error(`W bazie docelowej brakuje tabel: ${missing.join(', ')}`)

    if ((info.counts.profiles ?? 0) > 0) {
      const filled = Object.keys(backup.data).filter((t) => info.counts[t] > 0).map((t) => `  ${t}: ${info.counts[t]}`)
      const message = `Docelowa baza nie jest pusta (ma konta w profiles):\n${filled.join('\n')}`
      if (!force) throw new Error(`${message}\nUżyj --force, aby ją wyczyścić i wgrać kopię.`)
      log(message)
      if ((await confirm(ref)).trim() !== ref) throw new Error('Przerwano: nie wpisano identyfikatora projektu.')
    }

    const order = loadOrder(Object.keys(backup.data), info.references)
    const load = () => loadTables(client, backup, order, info.columns, log)
    if (dataApiUrl) return await restoreWithSql(client, profiles, load, password)
    const auth = createClient(options.supabaseUrl!, options.serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } })
    return await restoreWithGoTrue(client, profiles, load, auth, password)
  } finally {
    await client.end()
  }
}

function parseArgs(argv: string[]) {
  const options: Record<string, string | boolean> = {}
  const positional: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--force' || arg === '--set-admin-password') options[arg.slice(2)] = true
    else if (arg.startsWith('--')) options[arg.slice(2)] = argv[++i] ?? ''
    else positional.push(arg)
  }
  return { file: positional[0], options }
}

const USAGE =
  'Użycie: restore-backup <plik> [--db-url <postgres url>] [--data-api-url <url> | --supabase-url <url> --service-key <klucz>] [--force] [--set-admin-password]'

async function main() {
  const { file, options } = parseArgs(process.argv.slice(2))
  const dataApiUrl = (options['data-api-url'] as string) || (options['supabase-url'] ? '' : process.env.DATA_API_URL)
  const supabaseUrl = (options['supabase-url'] as string) || process.env.VITE_SUPABASE_URL
  const serviceKey = (options['service-key'] as string) || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!file || !(dataApiUrl || (supabaseUrl && serviceKey))) {
    console.error(USAGE)
    process.exit(1)
  }
  const dbUrl =
    (options['db-url'] as string) ||
    (dataApiUrl ? process.env.DATABASE_URL : process.env.SUPABASE_DB_URL || (projectRef(supabaseUrl!) === 'local' ? LOCAL_DB_URL : ''))
  if (!dbUrl) {
    console.error(dataApiUrl ? 'Podaj --db-url albo DATABASE_URL (connection string właściciela bazy Neon).' : 'Podaj --db-url (Supabase: Project Settings → Database → Connection string).')
    process.exit(1)
  }

  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env
  if (options['set-admin-password'] && !(ADMIN_EMAIL && ADMIN_PASSWORD)) {
    console.error('--set-admin-password wymaga ADMIN_EMAIL i ADMIN_PASSWORD w pliku env.')
    process.exit(1)
  }
  const setPassword = options['set-admin-password'] ? { email: ADMIN_EMAIL!, password: ADMIN_PASSWORD! } : undefined

  try {
    const backup = JSON.parse(readFileSync(file, 'utf8')) as BackupFile
    const target = dataApiUrl ? { dataApiUrl } : { supabaseUrl, serviceKey }
    const { created, withoutProfile } = await restoreBackup({ backup, dbUrl, ...target, force: options.force === true, setPassword })
    if (setPassword) console.log(`Ustawiono hasło z ADMIN_PASSWORD dla ${setPassword.email}.`)
    console.log(`Wgrano kopię z ${backup.meta.created_at} do projektu ${projectRef(dataApiUrl || supabaseUrl!)}.`)
    const active = created.filter((a) => a.active)
    if (active.length) {
      console.log(`Konta ${dataApiUrl ? 'bez hasła' : 'z losowym hasłem'} — ustaw im hasło:`)
      for (const a of active) console.log(`  ${a.email}`)
    }
    const blocked = created.filter((a) => !a.active)
    if (blocked.length) console.log(`Konta nieaktywne lub w koszu (zablokowane): ${blocked.map((a) => a.email).join(', ')}`)
    if (withoutProfile.length)
      console.log(`Konta logowania spoza kopii (bez profilu, bez dostępu do aplikacji; usuń je, jeśli są zbędne): ${withoutProfile.join(', ')}`)
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
