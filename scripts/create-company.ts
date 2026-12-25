import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { webcrypto } from 'node:crypto'
import { parseArgs } from 'node:util'
import { DEFAULT_OWNER_EMAIL, envFilePath, loadRegistry, SLUG, saveRegistry, workerName, workerOrigin } from './lib/companies.ts'
import { realCloud } from './lib/companyCloud.ts'
import { companySteps, type CompanyContext } from './lib/companySteps.ts'
import { formatEnv, parseEnv } from './lib/envFile.ts'
import { smoke } from './lib/smoke.ts'
import { runSteps } from './lib/steps.ts'

const USAGE = `npm run company:create -- <slug> --name "<Display name>" --admin-email <e-mail>
  [--owner-email <e-mail>] [--region aws-eu-central-1] [--no-cron | --cron] [--preview] [--adopt] [--dry-run]`

async function generateJwk(kid: string): Promise<string> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as webcrypto.CryptoKeyPair
  return JSON.stringify({ ...(await crypto.subtle.exportKey('jwk', pair.privateKey)), kid, alg: 'ES256', use: 'sig' })
}

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`)
  process.exit(1)
}

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: 'string' },
    'admin-email': { type: 'string' },
    'owner-email': { type: 'string' },
    region: { type: 'string' },
    cron: { type: 'boolean' },
    'no-cron': { type: 'boolean' },
    preview: { type: 'boolean' },
    adopt: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
  },
})

const slug = positionals[0]
if (positionals.length !== 1 || !SLUG.test(slug)) fail(`Expected one slug matching ${SLUG}.`)
if (flags.cron && flags['no-cron']) fail('Pass --cron or --no-cron, not both.')

const registry = loadRegistry()
const existing = registry.companies.find((c) => c.slug === slug)
if (existing?.renamePending) fail(`${slug} is registered with renamePending; it is changed only through the rename runbook.`)

const envPath = envFilePath(slug)
const env = existsSync(envPath) ? parseEnv(readFileSync(envPath, 'utf8')) : {}
const name = flags.name ?? existing?.name
const adminEmail = flags['admin-email'] ?? env.ADMIN_EMAIL
if (!name) fail('--name is required for a new company.')
if (!adminEmail || !adminEmail.includes('@')) fail('--admin-email is required.')

const ownerEmail = flags['owner-email'] ?? env.OWNER_EMAIL ?? DEFAULT_OWNER_EMAIL
if (!ownerEmail.includes('@')) fail('--owner-email must be an e-mail address.')

const dryRun = flags['dry-run']
const ctx: CompanyContext = {
  opts: {
    slug,
    name,
    adminEmail: adminEmail.trim().toLowerCase(),
    ownerEmail: ownerEmail.trim().toLowerCase(),
    region: flags.region ?? existing?.region ?? 'aws-eu-central-1',
    cron: flags['no-cron'] ? false : (flags.cron ?? existing?.cron ?? true),
    preview: flags.preview ?? existing?.preview ?? false,
    adopt: flags.adopt,
  },
  registry,
  env,
  cloud: realCloud(registry.neonOrgId),
  now: new Date(),
  saveEnv() {
    if (dryRun) return
    writeFileSync(envPath, formatEnv(ctx.env), { mode: 0o600 })
    chmodSync(envPath, 0o600)
  },
  saveRegistry: (r) => (dryRun ? undefined : saveRegistry(r)),
  generateJwk,
  log: (line) => console.log(line),
}

const origin = workerOrigin(registry, workerName(existing ?? { slug }))
console.log(`${dryRun ? 'Plan for' : 'Creating'} ${slug} (${origin}), cron ${ctx.opts.cron ? 'on' : 'off'}${ctx.opts.preview ? ', preview' : ''}`)

let reports
try {
  reports = await runSteps(companySteps(), ctx, { dryRun, afterStep: () => ctx.saveEnv() })
} catch (error) {
  ctx.saveEnv()
  console.error(`\nStopped: ${(error as Error).message}\nFix the cause and run the same command again; finished steps are skipped.`)
  process.exit(1)
}
ctx.saveEnv()

if (dryRun) process.exit(0)
if (ctx.createdAdminPassword) {
  console.log(`\nInitial password for ${ctx.opts.adminEmail} (shown once; also INITIAL_ADMIN_PASSWORD in ${envPath}):\n  ${ctx.createdAdminPassword}\n`)
}
if (reports.some((r) => r.status === 'ran') && env.INITIAL_ADMIN_PASSWORD) {
  const failures = await smoke({ origin, dataApiUrl: env.DATA_API_URL, kid: JSON.parse(env.AUTH_JWK).kid, email: ctx.opts.adminEmail, password: env.INITIAL_ADMIN_PASSWORD })
  if (failures.length > 0) {
    console.error(`Smoke check failed:\n- ${failures.join('\n- ')}`)
    process.exit(1)
  }
  console.log('Smoke check passed: JWKS, sign-in, Data API profile, sign-out.')
}
console.log(`\n${origin}\nOperator secrets: ${envPath} (git-ignored). Commit companies.json if it changed.`)
