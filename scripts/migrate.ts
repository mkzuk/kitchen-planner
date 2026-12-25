import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import pg from 'pg'

export const BOOTSTRAP_DIR = 'db/bootstrap'
export const MIGRATIONS_DIR = 'supabase/migrations'

const sqlFiles = (dir: string) => readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
// Bootstrap files from 20- on are idempotent and re-applied on every run, so existing databases pick them up.
const everyRun = (file: string) => file >= '20-'

async function inTransaction(client: pg.Client, work: () => Promise<void>): Promise<void> {
  await client.query('begin')
  try {
    await work()
    await client.query('commit')
  } catch (error) {
    await client.query('rollback')
    throw error
  }
}

async function bootstrap(client: pg.Client, dir: string): Promise<void> {
  const { rows } = await client.query<{ present: boolean }>("select exists (select from pg_roles where rolname = 'authenticated') as present")
  const files = sqlFiles(dir).filter((f) => !everyRun(f) && !(f.startsWith('00-') && rows[0].present))
  await inTransaction(client, async () => {
    for (const file of files) await client.query(readFileSync(join(dir, file), 'utf8'))
    await client.query('grant anon, service_role to authenticator')
  })
  console.log(`Bootstrap: ${files.join(', ')}`)
}

async function reapply(client: pg.Client, dir: string): Promise<void> {
  const files = sqlFiles(dir).filter(everyRun)
  await inTransaction(client, async () => {
    for (const file of files) await client.query(readFileSync(join(dir, file), 'utf8'))
  })
}

type NeonTarget = { project: string; branch: string; database: string }

async function neonTarget(client: pg.Client): Promise<NeonTarget | null> {
  const { rows } = await client.query<NeonTarget>(
    "select current_setting('neon.project_id', true) as project, current_setting('neon.branch_id', true) as branch, current_database() as database",
  )
  return rows[0].project && rows[0].branch ? rows[0] : null
}

// The Neon Data API ignores notify pgrst; neonctl authenticates with its login or NEON_API_KEY.
function refreshNeonDataApi({ project, branch, database }: NeonTarget): void {
  const args = ['-y', 'neonctl@8.16.0', 'data-api', 'refresh-schema', '--project-id', project, '--branch', branch, '--database', database]
  const result = spawnSync('npx', args, { stdio: 'inherit' })
  if (result.status !== 0) throw new Error('Data API schema refresh failed; run: npx neonctl ' + args.slice(2).join(' '))
}

export async function migrate(databaseUrl: string, { bootstrapDir = BOOTSTRAP_DIR, migrationsDir = MIGRATIONS_DIR } = {}): Promise<number> {
  const client = new pg.Client({ connectionString: databaseUrl })
  await client.connect()
  try {
    await client.query('set client_min_messages = warning')
    const neon = await neonTarget(client)
    const { rows } = await client.query<{ table: string | null }>("select to_regclass('supabase_migrations.schema_migrations')::text as table")
    if (!rows[0].table) await bootstrap(client, bootstrapDir)
    await reapply(client, bootstrapDir)

    const applied = new Set((await client.query<{ version: string }>('select version from supabase_migrations.schema_migrations')).rows.map((r) => r.version))
    const files = sqlFiles(migrationsDir)
    const pending = files.filter((f) => !applied.has(f.split('_')[0]))
    for (const file of pending) {
      const [version, ...rest] = file.replace(/\.sql$/, '').split('_')
      await inTransaction(client, async () => {
        await client.query(readFileSync(join(migrationsDir, file), 'utf8'))
        await client.query('insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)', [version, rest.join('_')])
      }).catch((error: Error) => {
        throw new Error(`${file}: ${error.message}`, { cause: error })
      })
    }
    await client.query("notify pgrst, 'reload schema'")
    if (neon) refreshNeonDataApi(neon)
    console.log(`Applied ${pending.length} migration(s), ${files.length} in total.`)
    return pending.length
  } finally {
    await client.end()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.DATABASE_URL) {
    console.error('Set DATABASE_URL to the target database.')
    process.exit(1)
  }
  await migrate(process.env.DATABASE_URL)
}
