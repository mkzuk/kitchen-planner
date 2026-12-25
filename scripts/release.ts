import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import pg from 'pg'
import { envFilePath, loadRegistry, SLUG } from './lib/companies.ts'
import { parseEnv } from './lib/envFile.ts'
import { formatResult, previewTarget, previewUrl, releasePlan, releaseSmoke, runRelease, type ReleaseDeps, type ReleaseTarget } from './lib/release.ts'
import { uploadWorker } from './lib/workerUpload.ts'
import { migrate, MIGRATIONS_DIR } from './migrate.ts'

const USAGE = `npm run release -- [--only <slug>] [--dry-run] [--skip-build]   release from this laptop with .env.<slug>.local
Steps used by .github/workflows/release.yml:
  release.ts plan [--only <slug>]     matrix → $GITHUB_OUTPUT (dev, companies)
  release.ts migrate <slug>           DATABASE_URL (owner) and NEON_API_KEY from the environment
  release.ts deploy <slug>            deploys dist/ to the company's Worker
  release.ts smoke <slug>             /api/config and /api/auth/jwks
  release.ts preview <alias>          uploads dist/ as a preview version of the preview company's Worker`

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`)
  process.exit(1)
}

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: { only: { type: 'string' }, 'dry-run': { type: 'boolean', default: false }, 'skip-build': { type: 'boolean', default: false } },
})

const summary = (text: string) => {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`)
}

async function rows<T>(url: string, text: string): Promise<T[]> {
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  try {
    return (await client.query(text)).rows as T[]
  } finally {
    await client.end()
  }
}

const latestMigration = async (url: string) =>
  (await rows<{ latest: string | null }>(url, 'select max(version) as latest from supabase_migrations.schema_migrations'))[0].latest

async function pendingMigrations(url: string): Promise<string[]> {
  const [{ table }] = await rows<{ table: string | null }>(url, "select to_regclass('supabase_migrations.schema_migrations')::text as table")
  const applied = new Set(table ? (await rows<{ version: string }>(url, 'select version from supabase_migrations.schema_migrations')).map((r) => r.version) : [])
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql') && !applied.has(f.split('_')[0])).sort()
}

const registry = loadRegistry()
const [command, arg] = positionals

function target(slug: string | undefined): ReleaseTarget {
  if (!slug || !SLUG.test(slug)) fail('Expected a company slug.')
  const plan = releasePlan(registry, slug)
  const found = [...plan.dev, ...plan.companies][0]
  if (!found) fail(`${slug} is not released by this workflow.`)
  return found
}

const deploy = (t: ReleaseTarget) => uploadWorker(t.worker, { cron: t.cron, previewUrls: t.preview || undefined })

async function smokeOrExit(t: ReleaseTarget) {
  const failures = await releaseSmoke(t)
  if (failures.length > 0) {
    summary(`- ${t.slug}: smoke failed`)
    fail(`${t.slug}: smoke failed:\n- ${failures.join('\n- ')}`)
  }
  console.log(`${t.slug}: ${t.origin} serves /api/config and /api/auth/jwks`)
  summary(`- ${t.slug}: released to ${t.origin}`)
}

switch (command) {
  case 'plan': {
    const plan = releasePlan(registry, flags.only || undefined)
    const out = `dev=${JSON.stringify(plan.dev)}\ncompanies=${JSON.stringify(plan.companies)}\n`
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out)
    console.log(out.trim())
    for (const s of plan.skipped) {
      console.log(`skipped ${s.slug}: ${s.reason}`)
      summary(`- ${s.slug}: skipped (${s.reason})`)
    }
    break
  }
  case 'migrate': {
    const t = target(arg)
    const url = process.env.DATABASE_URL
    if (!url) fail(`DATABASE_URL is empty; set the repository secret ${t.dbSecret}.`)
    if (!process.env.NEON_API_KEY) fail(`NEON_API_KEY is empty; set the repository secret ${t.keySecret}.`)
    try {
      await migrate(url)
    } catch (error) {
      summary(`- ${t.slug}: migration failed, the Worker keeps its previous version`)
      throw error
    }
    const latest = await latestMigration(url)
    console.log(`${t.slug}: latest migration ${latest}`)
    summary(`- ${t.slug}: latest migration ${latest}`)
    break
  }
  case 'deploy':
    deploy(target(arg))
    break
  case 'smoke':
    await smokeOrExit(target(arg))
    break
  case 'preview': {
    if (!arg || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(arg)) fail('Expected a preview alias such as pr-12.')
    const dev = previewTarget(registry)
    uploadWorker(dev.worker, { cron: false, previewAlias: arg, previewUrls: true })
    const url = previewUrl(dev, arg)
    console.log(`Preview: ${url}`)
    summary(`Preview on ${dev.slug} (its database, no migrations of this branch): ${url}`)
    break
  }
  case undefined:
    await releaseFromLaptop()
    break
  default:
    fail(`Unknown command ${command}.`)
}

async function releaseFromLaptop() {
  const dryRun = flags['dry-run']
  const plan = releasePlan(registry, flags.only || undefined)
  for (const s of plan.skipped) console.log(`skipped ${s.slug}: ${s.reason}`)
  const envs = new Map<string, Record<string, string>>()
  for (const t of [...plan.dev, ...plan.companies]) {
    const path = envFilePath(t.slug)
    if (!existsSync(path)) fail(`${path} is missing; it is written by company:create.`)
    const env = parseEnv(readFileSync(path, 'utf8'))
    if (!env.DATABASE_URL || !env.RELEASE_NEON_API_KEY) fail(`${path} needs DATABASE_URL and RELEASE_NEON_API_KEY.`)
    envs.set(t.slug, env)
  }
  if (!dryRun && !flags['skip-build']) {
    const build = spawnSync('npm', ['run', 'build'], { stdio: 'inherit', env: { ...process.env, VITE_BACKEND: 'neon' } })
    if (build.status !== 0) fail('Build failed.')
  }

  const deps: ReleaseDeps = {
    async migrate(t) {
      const env = envs.get(t.slug)!
      if (dryRun) {
        const pending = await pendingMigrations(env.DATABASE_URL)
        console.log(`${t.slug}: ${pending.length} pending migration(s)${pending.length ? `: ${pending.join(', ')}` : ''}`)
        return { applied: 0, latest: await latestMigration(env.DATABASE_URL) }
      }
      const previousKey = process.env.NEON_API_KEY
      process.env.NEON_API_KEY = env.RELEASE_NEON_API_KEY
      try {
        return { applied: await migrate(env.DATABASE_URL), latest: await latestMigration(env.DATABASE_URL) }
      } finally {
        if (previousKey === undefined) delete process.env.NEON_API_KEY
        else process.env.NEON_API_KEY = previousKey
      }
    },
    async deploy(t) {
      if (dryRun) console.log(`${t.slug}: would deploy dist/ to Worker ${t.worker}, cron ${t.cron ? 'on' : 'off'}`)
      else deploy(t)
    },
    smoke: (t) => releaseSmoke(t, fetch, dryRun ? { tries: 1 } : {}),
    log: (line) => console.log(`\n== ${line}`),
  }
  const results = await runRelease(plan, deps)
  console.log(`\n${dryRun ? 'Plan (current state)' : 'Release'}:`)
  for (const r of results) console.log(`  ${formatResult(r)}`)
  if (results.some((r) => r.status !== 'released')) process.exit(1)
}
