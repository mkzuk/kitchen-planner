import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import pg from 'pg'
import { initDatabase, INIT_MARKERS } from '../../src/lib/initDatabase.ts'
import { seedAdmin } from '../../src/lib/seedAdmin.ts'
import { migrate, MIGRATIONS_DIR } from '../migrate.ts'
import type { Cloud, DbEnv } from './companySteps.ts'
import { seedDemoQuotes } from './demoQuotes.ts'
import { openTarget } from './target.ts'
import { uploadWorker } from './workerUpload.ts'

const NEONCTL = ['-y', 'neonctl@8.16.0']
const NEON_API = 'https://console.neon.tech/api/v2'
const DATABASE = 'neondb'

type Exec = { status: number; stdout: string; stderr: string }

// Output is captured, never echoed: neonctl prints passwords and keys.
function exec(command: string, args: string[], input?: string): Exec {
  const result = spawnSync(command, args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
  if (result.error) throw result.error
  return { status: result.status ?? 1, stdout: result.stdout, stderr: result.stderr }
}

function neonExec(args: string[]): Exec {
  return exec('npx', [...NEONCTL, ...args])
}

function neon<T>(args: string[]): T {
  const result = neonExec([...args, '-o', 'json'])
  if (result.status !== 0) throw new Error(`neonctl ${args.slice(0, 2).join(' ')} failed: ${result.stderr.trim()}`)
  return JSON.parse(result.stdout) as T
}

async function query<T>(url: string, text: string, values: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  try {
    await client.query('set client_min_messages = warning')
    return (await client.query(text, values)).rows as T[]
  } finally {
    await client.end()
  }
}

async function withTarget<T>(env: DbEnv, work: (target: ReturnType<typeof openTarget>) => Promise<T>): Promise<T> {
  const target = openTarget(env)
  try {
    return await work(target)
  } finally {
    await target.close()
  }
}

export function realCloud(orgId: string): Cloud {
  return {
    async findProjectByName(name) {
      const projects = neon<{ id: string; name: string; region_id: string }[]>(['projects', 'list', '--org-id', orgId])
      const found = projects.find((p) => p.name === name)
      return found ? { id: found.id, region: found.region_id } : null
    },
    async projectExists(id) {
      return neonExec(['projects', 'get', id, '-o', 'json']).status === 0
    },
    async createProject(name, region) {
      const created = neon<{ project: { id: string } }>(['projects', 'create', '--name', name, '--region-id', region, '--pg-version', '17', '--org-id', orgId])
      return created.project.id
    },
    async ownerUrl(projectId) {
      const result = neonExec(['connection-string', '--project-id', projectId, '--database-name', DATABASE, '--role-name', 'neondb_owner'])
      if (result.status !== 0) throw new Error(`neonctl connection-string failed: ${result.stderr.trim()}`)
      return result.stdout.trim()
    },
    async canConnect(url) {
      try {
        await query(url, 'select 1')
        return true
      } catch {
        return false
      }
    },
    async dataApi(projectId) {
      const result = neonExec(['data-api', 'get', '--project-id', projectId, '--database', DATABASE, '-o', 'json'])
      if (result.status !== 0) {
        if (/not found|not (been )?(provisioned|enabled)|404/i.test(result.stderr)) return null
        throw new Error(`neonctl data-api get failed: ${result.stderr.trim()}`)
      }
      const state = JSON.parse(result.stdout) as { url?: string; status?: string; settings?: { server_cors_allowed_origins?: string } }
      if (!state.url) return null
      const jwks = neon<{ jwks: { jwks_url: string }[] }>(['api', `/projects/${projectId}/jwks`])
      return { url: state.url, jwksUrls: jwks.jwks.map((j) => j.jwks_url), cors: state.settings?.server_cors_allowed_origins ?? null }
    },
    async createDataApi(projectId, { jwksUrl, cors }) {
      neon([
        'data-api', 'create', '--project-id', projectId, '--database', DATABASE,
        '--auth-provider', 'external', '--provider-name', 'furniture', '--jwks-url', jwksUrl, '--jwt-audience', 'furniture-data',
        '--skip-auth-schema', '--db-schemas', 'public',
        ...(cors ? ['--server-cors-allowed-origins', cors] : []),
      ])
    },
    async schemaCurrent(ownerUrl) {
      const [{ table }] = await query<{ table: string | null }>(ownerUrl, "select to_regclass('supabase_migrations.schema_migrations')::text as table")
      if (!table) return false
      const versions = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).map((f) => f.split('_')[0])
      const applied = new Set((await query<{ version: string }>(ownerUrl, 'select version from supabase_migrations.schema_migrations')).map((r) => r.version))
      return versions.every((v) => applied.has(v))
    },
    async migrate(ownerUrl) {
      await migrate(ownerUrl)
    },
    async setWorkerApiPassword(ownerUrl, password) {
      if (!/^[\w-]+$/.test(password)) throw new Error('unexpected characters in the generated password')
      await query(ownerUrl, `alter role worker_api with login password '${password}'`)
    },
    async defaultBranch(projectId) {
      const branches = neon<{ id: string; default: boolean }[]>(['branches', 'list', '--project-id', projectId])
      const branch = branches.find((b) => b.default)
      if (!branch) throw new Error(`project ${projectId} has no default branch`)
      return branch.id
    },
    async hasBucket(projectId, branch, name) {
      const buckets = neon<{ name: string }[]>(['buckets', 'list', '--project-id', projectId, '--branch', branch])
      return buckets.some((b) => b.name === name)
    },
    async createBucket(projectId, branch, name) {
      neon(['buckets', 'create', name, '--project-id', projectId, '--branch', branch])
    },
    async findCredential(projectId, branch, name) {
      const credentials = neon<{ token_id: string; name: string }[]>(['credentials', 'list', '--project-id', projectId, '--branch', branch])
      return credentials.find((c) => c.name === name)?.token_id ?? null
    },
    async revealCredential(projectId, branch, tokenId) {
      const revealed = neon<{ s3_secret_access_key?: string; secret?: string }>(['credentials', 'reveal', tokenId, '--project-id', projectId, '--branch', branch])
      const secret = revealed.s3_secret_access_key ?? revealed.secret
      if (!secret) throw new Error('neonctl credentials reveal returned no secret')
      return secret
    },
    async createCredential(projectId, branch, name) {
      const created = neon<{ token_id: string; s3_secret_access_key: string }>([
        'credentials', 'create', '--project-id', projectId, '--branch', branch, '--name', name, '--scope', 'storage:read', '--scope', 'storage:write',
      ])
      return { tokenId: created.token_id, secret: created.s3_secret_access_key }
    },
    async apiKeyWorks(projectId, key) {
      const response = await fetch(`${NEON_API}/projects/${projectId}`, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } })
      return response.ok
    },
    async createApiKey(projectId, name) {
      const created = neon<{ key: string }>(['api-keys', 'create', '--name', name, '--project-id', projectId])
      return created.key
    },
    async starterDataPresent(ownerUrl) {
      const [row] = await query<{ ok: boolean }>(
        ownerUrl,
        'select exists (select from public.furniture_settings) and (select count(*) from public.init_markers where key = any($1)) = cardinality($1::text[]) as ok',
        [INIT_MARKERS],
      )
      return row.ok
    },
    async initDatabase(env) {
      await withTarget(env, (target) => initDatabase(target.db))
    },
    async adminPresent(ownerUrl, email) {
      const [row] = await query<{ ok: boolean }>(
        ownerUrl,
        "select exists (select from auth.users u join public.profiles p on p.id = u.id where lower(u.email) = lower(trim($1)) and p.rola = 'admin' and p.is_active and p.deleted_at is null and u.banned_until is null) as ok",
        [email],
      )
      return row.ok
    },
    async seedAdmin(env, email, password) {
      return (await withTarget(env, (target) => seedAdmin(target, email, password))).created
    },
    async ownerPresent(ownerUrl, email) {
      const [row] = await query<{ ok: boolean }>(
        ownerUrl,
        "select exists (select from auth.users u join public.profiles p on p.id = u.id where lower(u.email) = lower(trim($1)) and p.rola = 'admin' and p.is_superuser and p.is_active and p.deleted_at is null) as ok",
        [email],
      )
      return row.ok
    },
    async seedOwner(ownerUrl, email, password) {
      const [found] = await query<{ id: string }>(ownerUrl, 'select id from auth.users where lower(email) = lower(trim($1))', [email])
      const [inserted] = found
        ? []
        : await query<{ id: string }>(
            ownerUrl,
            "insert into auth.users (email, encrypted_password, email_confirmed_at) values (lower(trim($1)), extensions.crypt($2, extensions.gen_salt('bf', 10)), now()) returning id",
            [email, password],
          )
      const id = (found ?? inserted).id
      const updated = await query(
        ownerUrl,
        "update public.profiles set rola = 'admin', is_active = true, deleted_at = null, deleted_by = null, is_superuser = true where id = $1 returning id",
        [id],
      )
      if (updated.length === 0) throw new Error(`no profile for ${email}`)
      return !found
    },
    async demoQuotesPresent(ownerUrl) {
      const [row] = await query<{ ok: boolean }>(ownerUrl, "select exists (select from public.quotes where name like 'Demo: %') as ok")
      return row.ok
    },
    async seedDemoQuotes(env, adminEmail) {
      const [admin] = await query<{ id: string; email: string }>(env.DATABASE_URL, 'select id, email from auth.users where lower(email) = lower(trim($1))', [adminEmail])
      if (!admin) throw new Error(`no account ${adminEmail}`)
      await seedDemoQuotes(env.DATA_API_URL, env.AUTH_JWK, admin)
    },
    async workerSecretNames(worker) {
      const result = exec('npx', ['wrangler', 'secret', 'list', '--name', worker, '--format', 'json'])
      if (result.status !== 0) {
        if (/not found|does not exist|10007/.test(result.stderr + result.stdout)) return null
        throw new Error(`wrangler secret list failed: ${result.stderr.trim()}`)
      }
      return (JSON.parse(result.stdout) as { name: string }[]).map((s) => s.name)
    },
    async deployWorker(worker, { secrets, cron }) {
      uploadWorker(worker, { secrets, cron })
    },
    async jwksKids(url) {
      try {
        const response = await fetch(url, { headers: { 'Cache-Control': 'no-cache' } })
        if (!response.ok) return []
        const body = (await response.json()) as { keys?: { kid?: string }[] }
        return (body.keys ?? []).map((k) => k.kid ?? '')
      } catch {
        return []
      }
    },
    async githubSecretNames(repo) {
      const result = exec('gh', ['secret', 'list', '-R', repo, '--json', 'name'])
      if (result.status !== 0) throw new Error(`gh secret list failed: ${result.stderr.trim()}`)
      return (JSON.parse(result.stdout) as { name: string }[]).map((s) => s.name)
    },
    async setGithubSecret(repo, name, value) {
      const result = exec('gh', ['secret', 'set', name, '-R', repo], value)
      if (result.status !== 0) throw new Error(`gh secret set ${name} failed: ${result.stderr.trim()}`)
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }
}
