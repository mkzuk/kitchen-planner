import { pathToFileURL } from 'node:url'
import pg from 'pg'
import { loadOrder, supabaseDatabaseRef } from './restore-backup.ts'

export type CopyOptions = {
  from: string
  to: string
  dryRun?: boolean
  force?: boolean
  allowDiff?: boolean
  check?: { email: string; password: string }
  log?: (line: string) => void
}

export type TableCount = { table: string; source: number; target: number }

type Schema = {
  migration: string | null
  columns: Record<string, Record<string, string>>
  references: { table: string; references: string }[]
  sequences: { name: string; last_value: string | null; start_value: string }[]
}

const USER_COLUMNS = [
  'id', 'aud', 'role', 'email', 'encrypted_password', 'email_confirmed_at', 'banned_until', 'last_sign_in_at',
  'raw_app_meta_data', 'raw_user_meta_data', 'created_at', 'updated_at',
]
// Supabase leaves some of these null or empty; the target columns are not null.
const SOURCE_USERS = `select id, coalesce(nullif(aud, ''), 'authenticated') as aud, coalesce(nullif(role, ''), 'authenticated') as role, email,
  nullif(encrypted_password, '') as encrypted_password, email_confirmed_at, banned_until, last_sign_in_at,
  coalesce(raw_app_meta_data, '{"provider": "email", "providers": ["email"]}') as raw_app_meta_data,
  coalesce(raw_user_meta_data, '{}') as raw_user_meta_data, coalesce(created_at, now()) as created_at, coalesce(updated_at, created_at, now()) as updated_at
  from auth.users`

const ident = (name: string) => `"${name.replaceAll('"', '""')}"`
const qualified = (table: string) => (table === 'auth.users' ? 'auth.users' : `public.${ident(table)}`)

async function connect(url: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  return client
}

async function readSchema(client: pg.Client): Promise<Schema> {
  const { rows } = await client.query<{ migrated: boolean }>("select to_regclass('supabase_migrations.schema_migrations') is not null as migrated")
  const { rows: info } = await client.query<Schema>(`select
  ${rows[0].migrated ? '(select max(version) from supabase_migrations.schema_migrations)' : 'null::text'} as migration,
  (select coalesce(json_object_agg(table_name, cols), '{}') from (
    select c.table_name, json_object_agg(c.column_name, c.data_type) as cols from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.is_generated = 'NEVER' group by c.table_name) x) as columns,
  (select coalesce(json_agg(json_build_object('table', conrelid::regclass::text, 'references', confrelid::regclass::text)), '[]')
    from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace and conrelid <> confrelid) as "references",
  (select coalesce(json_agg(json_build_object('name', sequencename, 'last_value', last_value::text, 'start_value', start_value::text)), '[]')
    from pg_sequences where schemaname = 'public') as sequences`)
  return info[0]
}

function schemaDiff(source: Schema, target: Schema): string[] {
  const diff: string[] = []
  const tables = new Set([...Object.keys(source.columns), ...Object.keys(target.columns)])
  for (const table of [...tables].sort()) {
    const s = source.columns[table]
    const t = target.columns[table]
    if (!s || !t) {
      diff.push(`table ${table} only on the ${s ? 'source' : 'target'}`)
      continue
    }
    for (const column of new Set([...Object.keys(s), ...Object.keys(t)])) {
      if (!(column in s) || !(column in t)) diff.push(`column ${table}.${column} only on the ${column in s ? 'source' : 'target'}`)
      else if (s[column] !== t[column]) diff.push(`column ${table}.${column}: ${s[column]} on the source, ${t[column]} on the target`)
    }
  }
  return diff
}

async function countRows(client: pg.Client, tables: string[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  for (const table of tables) counts[table] = Number((await client.query(`select count(*) as n from ${qualified(table)}`)).rows[0].n)
  return counts
}

export function formatCounts(counts: TableCount[], { before = false } = {}): string {
  const width = Math.max(5, ...counts.map((c) => c.table.length))
  const line = (table: string, source: string, target: string, mark = '') => `${table.padEnd(width)}  ${source.padStart(8)}  ${target.padStart(13)}${mark}`
  const mark = (c: TableCount) => (before || c.source === c.target ? '' : '  MISMATCH')
  return [line('table', 'source', before ? 'target (now)' : 'target'), ...counts.map((c) => line(c.table, String(c.source), String(c.target), mark(c)))].join('\n')
}

async function insertJson(target: pg.Client, table: string, columns: string[], rows: string): Promise<void> {
  const list = columns.map(ident).join(', ')
  await target.query(`insert into ${qualified(table)} (${list}) overriding system value select ${list} from json_populate_recordset(null::${qualified(table)}, $1::json)`, [rows])
}

export async function copyToNeon(options: CopyOptions): Promise<{ counts: TableCount[]; copied: boolean }> {
  const { from, to, dryRun = false, force = false, allowDiff = false, check, log = console.log } = options
  const targetRef = supabaseDatabaseRef(to)
  if (targetRef) throw new Error(`--to points at the Supabase project ${targetRef}; the target must be the Neon database.`)
  if (from === to) throw new Error('--from and --to are the same database.')

  const source = await connect(from)
  const target = await connect(to)
  try {
    await source.query('begin isolation level repeatable read read only')
    const [sourceSchema, targetSchema] = [await readSchema(source), await readSchema(target)]
    if (!targetSchema.migration) throw new Error('The target has no supabase_migrations; build it with `npm run db:migrate` first.')
    if (sourceSchema.migration !== targetSchema.migration)
      throw new Error(`Latest migration differs: source ${sourceSchema.migration ?? 'none'}, target ${targetSchema.migration}. Migrate both to the same version.`)

    const diff = schemaDiff(sourceSchema, targetSchema)
    for (const line of diff) log(`Schema difference: ${line}`)
    if (diff.length && !allowDiff) throw new Error(`${diff.length} schema difference(s) between source and target; fix them or pass --allow-diff to copy the common columns only.`)

    const common = Object.keys(sourceSchema.columns).filter((t) => t in targetSchema.columns)
    const order = loadOrder(common, targetSchema.references)
    const tables = ['auth.users', ...order]
    const before = { source: await countRows(source, tables), target: await countRows(target, tables) }
    const counts = () => tables.map((table) => ({ table, source: before.source[table], target: before.target[table] }))

    const filled = before.target['auth.users'] + before.target.profiles
    if (filled && !force) throw new Error(`The target already has accounts (auth.users: ${before.target['auth.users']}, profiles: ${before.target.profiles}); pass --force to replace its data.`)
    if (dryRun) {
      log(formatCounts(counts(), { before: true }))
      return { counts: counts(), copied: false }
    }

    const users = (await source.query<{ rows: string }>(`select coalesce(json_agg(u), '[]')::text as rows from (${SOURCE_USERS}) u`)).rows[0].rows
    const noHash = (JSON.parse(users) as { email: string; encrypted_password: string | null }[]).filter((u) => !u.encrypted_password?.startsWith('$2'))
    for (const u of noHash) log(`Account without a bcrypt password hash (cannot sign in until a manager sets a password): ${u.email}`)

    await target.query('begin')
    try {
      for (const table of tables) await target.query(`alter table ${qualified(table)} disable trigger user`)
      await target.query(`truncate table ${order.map(qualified).join(', ')}`)
      await target.query('delete from auth.users')
      await insertJson(target, 'auth.users', USER_COLUMNS, users)
      for (const table of order) {
        if (!before.source[table]) continue
        const columns = Object.keys(sourceSchema.columns[table]).filter((c) => c in targetSchema.columns[table])
        const rows = (await source.query<{ rows: string }>(`select coalesce(json_agg(t), '[]')::text as rows from public.${ident(table)} t`)).rows[0].rows
        await insertJson(target, table, columns, rows)
      }
      const targetSequences = new Set(targetSchema.sequences.map((s) => s.name))
      for (const s of sourceSchema.sequences.filter((s) => targetSequences.has(s.name)))
        await target.query('select setval($1::regclass, $2::bigint, $3)', [`public.${ident(s.name)}`, s.last_value ?? s.start_value, s.last_value !== null])
      for (const table of tables) await target.query(`alter table ${qualified(table)} enable trigger user`)
      await target.query('commit')
    } catch (error) {
      await target.query('rollback')
      throw error
    }

    const after = await countRows(target, tables)
    const result = tables.map((table) => ({ table, source: before.source[table], target: after[table] }))
    log(formatCounts(result))
    if (before.source.backups) log(`backups: ${before.source.backups} row(s) copied; the backup files themselves stay in Supabase Storage.`)

    if (check) {
      const { rows } = await target.query<{ ok: boolean }>(
        'select extensions.crypt($2, encrypted_password) = encrypted_password as ok from auth.users where lower(email) = lower($1)',
        [check.email, check.password],
      )
      if (!rows[0]) throw new Error(`Password check: no account ${check.email} on the target.`)
      if (!rows[0].ok) throw new Error(`Password check: the password does not match the copied hash of ${check.email}.`)
      log(`Password check: ${check.email} OK.`)
    }
    const mismatched = result.filter((c) => c.source !== c.target)
    if (mismatched.length) throw new Error(`Row counts differ for: ${mismatched.map((c) => c.table).join(', ')}`)
    return { counts: result, copied: true }
  } finally {
    await source.end()
    await target.end()
  }
}

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const flags = new Set(['--dry-run', '--force', '--allow-diff'])
  const options: Record<string, string | boolean> = {}
  for (let i = 0; i < argv.length; i++) {
    if (flags.has(argv[i])) options[argv[i].slice(2)] = true
    else if (argv[i].startsWith('--')) options[argv[i].slice(2)] = argv[++i] ?? ''
    else throw new Error(`Unexpected argument: ${argv[i]}`)
  }
  return options
}

async function main() {
  try {
    const options = parseArgs(process.argv.slice(2))
    const from = (options.from as string) || process.env.SOURCE_DB_URL
    const to = (options.to as string) || process.env.TARGET_DB_URL
    if (!from || !to) throw new Error('Usage: copy-to-neon --from <Supabase DB URL> --to <Neon DB URL> [--dry-run] [--force] [--allow-diff] [--check-email <e-mail> --check-password <password>]')
    const email = options['check-email'] as string | undefined
    const password = (options['check-password'] as string | undefined) ?? process.env.CHECK_PASSWORD
    const { copied } = await copyToNeon({
      from,
      to,
      dryRun: options['dry-run'] === true,
      force: options.force === true,
      allowDiff: options['allow-diff'] === true,
      check: email && password ? { email, password } : undefined,
    })
    console.log(copied ? 'Copy finished; all row counts match.' : 'Dry run: nothing was written.')
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
