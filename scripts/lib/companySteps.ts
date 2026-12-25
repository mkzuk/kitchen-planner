import { createHash, randomBytes } from 'node:crypto'
import { githubSecretNames, jwksUrl, neonProjectName, upsertCompany, workerName, workerOrigin, type Company, type Registry } from './companies.ts'
import type { EnvValues } from './envFile.ts'
import type { Step } from './steps.ts'

export type DataApiState = { url: string; jwksUrls: string[]; cors: string | null }
export type DbEnv = { DATABASE_URL: string; DATA_API_URL: string; AUTH_JWK: string }

// Everything create-company reads from or changes in the outside world.
export interface Cloud {
  findProjectByName(name: string): Promise<{ id: string; region: string } | null>
  projectExists(id: string): Promise<boolean>
  createProject(name: string, region: string): Promise<string>
  ownerUrl(projectId: string): Promise<string>
  canConnect(url: string): Promise<boolean>
  dataApi(projectId: string): Promise<DataApiState | null>
  createDataApi(projectId: string, options: { jwksUrl: string; cors: string | null }): Promise<void>
  schemaCurrent(ownerUrl: string): Promise<boolean>
  migrate(ownerUrl: string): Promise<void>
  setWorkerApiPassword(ownerUrl: string, password: string): Promise<void>
  defaultBranch(projectId: string): Promise<string>
  hasBucket(projectId: string, branch: string, name: string): Promise<boolean>
  createBucket(projectId: string, branch: string, name: string): Promise<void>
  findCredential(projectId: string, branch: string, name: string): Promise<string | null>
  revealCredential(projectId: string, branch: string, tokenId: string): Promise<string>
  createCredential(projectId: string, branch: string, name: string): Promise<{ tokenId: string; secret: string }>
  apiKeyWorks(projectId: string, key: string): Promise<boolean>
  createApiKey(projectId: string, name: string): Promise<string>
  starterDataPresent(ownerUrl: string): Promise<boolean>
  initDatabase(env: DbEnv): Promise<void>
  adminPresent(ownerUrl: string, email: string): Promise<boolean>
  seedAdmin(env: DbEnv, email: string, password: string): Promise<boolean>
  ownerPresent(ownerUrl: string, email: string): Promise<boolean>
  seedOwner(ownerUrl: string, email: string, password: string): Promise<boolean>
  demoQuotesPresent(ownerUrl: string): Promise<boolean>
  seedDemoQuotes(env: DbEnv, adminEmail: string): Promise<void>
  workerSecretNames(worker: string): Promise<string[] | null>
  deployWorker(worker: string, options: { secrets: Record<string, string>; cron: boolean }): Promise<void>
  jwksKids(url: string): Promise<string[]>
  githubSecretNames(repo: string): Promise<string[]>
  setGithubSecret(repo: string, name: string, value: string): Promise<void>
  sleep(ms: number): Promise<void>
}

export type CompanyOptions = {
  slug: string
  name: string
  adminEmail: string
  ownerEmail: string
  region: string
  cron: boolean
  preview: boolean
  adopt: boolean
}

export type CompanyContext = {
  opts: CompanyOptions
  registry: Registry
  env: EnvValues
  cloud: Cloud
  now: Date
  saveEnv(): void
  saveRegistry(registry: Registry): void
  generateJwk(kid: string): Promise<string>
  log(line: string): void
  // Set when this run created the admin account; shown once by the CLI.
  createdAdminPassword?: string
}

export const BUCKET = 'backups'
export const CREDENTIAL_NAME = 'worker-backups'
export const NIGHTLY_KEY_NAME = 'furniture-nightly'
export const RELEASE_KEY_NAME = 'furniture-release'
// Neon API key names are unique per organisation, so each company gets its own.
const keyName = (base: string, ctx: CompanyContext) => `${base}-${ctx.opts.slug}`
const JWKS_WAIT_TRIES = 30
const JWKS_WAIT_MS = 5000

export const newPassword = () => randomBytes(24).toString('base64url')
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

const worker = (ctx: CompanyContext) => workerName(ctx.registry.companies.find((c) => c.slug === ctx.opts.slug) ?? { slug: ctx.opts.slug })
const origin = (ctx: CompanyContext) => workerOrigin(ctx.registry, worker(ctx))
const projectId = (ctx: CompanyContext) => need(ctx, 'NEON_PROJECT_ID')
const noCron = (ctx: CompanyContext) => (ctx.opts.cron ? false : 'no nightly cron and backups for this company')

function need(ctx: CompanyContext, key: string): string {
  const value = ctx.env[key]
  if (!value) throw new Error(`${key} is not known yet`)
  return value
}

const dbEnv = (ctx: CompanyContext): DbEnv => ({ DATABASE_URL: need(ctx, 'DATABASE_URL'), DATA_API_URL: need(ctx, 'DATA_API_URL'), AUTH_JWK: need(ctx, 'AUTH_JWK') })

export function withLogin(url: string, user: string, password: string): string {
  const u = new URL(url)
  u.username = user
  u.password = password
  return u.toString()
}

// https://<branch id>.storage.<cell>.<region>.aws.neon.tech from the compute host ep-x.<cell>.<region>.aws.neon.tech
export function storageEndpoint(ownerUrl: string, branchId: string): string {
  const host = new URL(ownerUrl).hostname.split('.').slice(1).join('.')
  return `https://${branchId}.storage.${host}`
}

// Optional: without them the Worker offers no e-mail password reset.
export const MAIL_SECRETS = ['BREVO_API_KEY', 'MAIL_FROM', 'MAIL_FROM_NAME']

export function workerSecrets(ctx: CompanyContext): Record<string, string> {
  const secrets: Record<string, string> = {
    DATABASE_URL: need(ctx, 'WORKER_DATABASE_URL'),
    AUTH_JWK: need(ctx, 'AUTH_JWK'),
    DATA_API_URL: need(ctx, 'DATA_API_URL'),
  }
  for (const key of MAIL_SECRETS) if (ctx.env[key]) secrets[key] = ctx.env[key]
  if (!ctx.opts.cron) return secrets
  for (const key of ['STORAGE_ENDPOINT', 'STORAGE_BUCKET', 'STORAGE_KEY_ID', 'STORAGE_SECRET', 'NEON_API_KEY', 'NEON_PROJECT_ID']) secrets[key] = need(ctx, key)
  return secrets
}

const githubSecrets = (ctx: CompanyContext) => {
  const names = githubSecretNames(ctx.opts.slug)
  return { [names.databaseUrl]: need(ctx, 'DATABASE_URL'), [names.neonApiKey]: need(ctx, 'RELEASE_NEON_API_KEY') }
}

export function registryEntry(ctx: CompanyContext): Company {
  const existing = ctx.registry.companies.find((c) => c.slug === ctx.opts.slug)
  return {
    ...existing,
    slug: ctx.opts.slug,
    name: ctx.opts.name,
    neonProjectId: projectId(ctx),
    region: ctx.opts.region,
    dataApiUrl: need(ctx, 'DATA_API_URL'),
    cron: ctx.opts.cron,
    ...(ctx.opts.preview ? { preview: true } : {}),
  }
}

async function apiKeyStep(ctx: CompanyContext, key: string, name: string) {
  ctx.env[key] = await ctx.cloud.createApiKey(projectId(ctx), name)
}

export const companySteps = (): Step<CompanyContext>[] => [
  {
    name: 'Neon project',
    async done(ctx) {
      const { cloud, env, opts } = ctx
      if (env.NEON_PROJECT_ID) {
        if (await cloud.projectExists(env.NEON_PROJECT_ID)) return true
        throw new Error(`project ${env.NEON_PROJECT_ID} from the env file does not exist`)
      }
      const found = await cloud.findProjectByName(neonProjectName(opts.slug))
      if (!found) return false
      if (!opts.adopt) throw new Error(`project ${neonProjectName(opts.slug)} (${found.id}) already exists; pass --adopt to use it`)
      env.NEON_PROJECT_ID = found.id
      return true
    },
    async run(ctx) {
      ctx.env.NEON_PROJECT_ID = await ctx.cloud.createProject(neonProjectName(ctx.opts.slug), ctx.opts.region)
    },
  },
  {
    name: 'owner connection string',
    async done(ctx) {
      return Boolean(ctx.env.DATABASE_URL) && (await ctx.cloud.canConnect(ctx.env.DATABASE_URL))
    },
    async run(ctx) {
      ctx.env.DATABASE_URL = await ctx.cloud.ownerUrl(projectId(ctx))
    },
  },
  {
    name: 'signing key AUTH_JWK',
    async done(ctx) {
      return Boolean(ctx.env.AUTH_JWK)
    },
    async run(ctx) {
      ctx.env.AUTH_JWK = await ctx.generateJwk(`${ctx.opts.slug}-${ctx.now.toISOString().slice(0, 7)}`)
    },
  },
  {
    name: 'Worker serves the JWKS',
    async done(ctx) {
      const kid = JSON.parse(need(ctx, 'AUTH_JWK')).kid as string
      return (await ctx.cloud.jwksKids(jwksUrl(origin(ctx)))).includes(kid)
    },
    async run(ctx) {
      const { cloud } = ctx
      const name = worker(ctx)
      if ((await cloud.workerSecretNames(name)) !== null && !ctx.opts.adopt) {
        throw new Error(`Worker ${name} exists but does not serve this company's key; pass --adopt to take it over`)
      }
      await cloud.deployWorker(name, { secrets: { AUTH_JWK: need(ctx, 'AUTH_JWK') }, cron: ctx.opts.cron })
      const kid = JSON.parse(need(ctx, 'AUTH_JWK')).kid as string
      for (let i = 0; i < JWKS_WAIT_TRIES; i++) {
        if ((await cloud.jwksKids(jwksUrl(origin(ctx)))).includes(kid)) return
        await cloud.sleep(JWKS_WAIT_MS)
      }
    },
  },
  {
    name: 'Data API',
    async done(ctx) {
      const state = await ctx.cloud.dataApi(projectId(ctx))
      if (!state) return false
      const expected = jwksUrl(origin(ctx))
      if (!state.jwksUrls.includes(expected)) throw new Error(`the Data API trusts ${state.jwksUrls.join(', ') || 'no JWKS URL'}, not ${expected}`)
      const cors = ctx.opts.preview ? null : origin(ctx)
      if (cors && state.cors !== cors) ctx.log(`warning: Data API CORS is ${state.cors ?? 'unrestricted'}, expected ${cors}`)
      ctx.env.DATA_API_URL = state.url
      return true
    },
    async run(ctx) {
      await ctx.cloud.createDataApi(projectId(ctx), { jwksUrl: jwksUrl(origin(ctx)), cors: ctx.opts.preview ? null : origin(ctx) })
    },
  },
  {
    name: 'schema (db:migrate)',
    done: (ctx) => ctx.cloud.schemaCurrent(need(ctx, 'DATABASE_URL')),
    run: (ctx) => ctx.cloud.migrate(need(ctx, 'DATABASE_URL')),
  },
  {
    name: 'worker_api login',
    async done(ctx) {
      return Boolean(ctx.env.WORKER_DATABASE_URL) && (await ctx.cloud.canConnect(ctx.env.WORKER_DATABASE_URL))
    },
    async run(ctx) {
      const password = newPassword()
      await ctx.cloud.setWorkerApiPassword(need(ctx, 'DATABASE_URL'), password)
      ctx.env.WORKER_DATABASE_URL = withLogin(need(ctx, 'DATABASE_URL'), 'worker_api', password)
    },
  },
  {
    name: `bucket ${BUCKET}`,
    skip: noCron,
    async done(ctx) {
      return ctx.cloud.hasBucket(projectId(ctx), await ctx.cloud.defaultBranch(projectId(ctx)), BUCKET)
    },
    async run(ctx) {
      await ctx.cloud.createBucket(projectId(ctx), await ctx.cloud.defaultBranch(projectId(ctx)), BUCKET)
    },
  },
  {
    name: `storage credential ${CREDENTIAL_NAME}`,
    skip: noCron,
    async done(ctx) {
      const { env } = ctx
      if (!env.STORAGE_KEY_ID || !env.STORAGE_SECRET || !env.STORAGE_ENDPOINT || !env.STORAGE_BUCKET) return false
      const branch = await ctx.cloud.defaultBranch(projectId(ctx))
      return (await ctx.cloud.findCredential(projectId(ctx), branch, CREDENTIAL_NAME)) === env.STORAGE_KEY_ID
    },
    async run(ctx) {
      const { cloud, env } = ctx
      const branch = await cloud.defaultBranch(projectId(ctx))
      const tokenId = await cloud.findCredential(projectId(ctx), branch, CREDENTIAL_NAME)
      const credential = tokenId
        ? { tokenId, secret: await cloud.revealCredential(projectId(ctx), branch, tokenId) }
        : await cloud.createCredential(projectId(ctx), branch, CREDENTIAL_NAME)
      env.STORAGE_ENDPOINT = storageEndpoint(need(ctx, 'DATABASE_URL'), branch)
      env.STORAGE_BUCKET = BUCKET
      env.STORAGE_KEY_ID = credential.tokenId
      env.STORAGE_SECRET = credential.secret
    },
  },
  {
    name: `Neon API key ${NIGHTLY_KEY_NAME} (Worker)`,
    skip: noCron,
    async done(ctx) {
      return Boolean(ctx.env.NEON_API_KEY) && (await ctx.cloud.apiKeyWorks(projectId(ctx), ctx.env.NEON_API_KEY))
    },
    run: (ctx) => apiKeyStep(ctx, 'NEON_API_KEY', keyName(NIGHTLY_KEY_NAME, ctx)),
  },
  {
    name: 'starter data (db-init)',
    done: (ctx) => ctx.cloud.starterDataPresent(need(ctx, 'DATABASE_URL')),
    run: (ctx) => ctx.cloud.initDatabase(dbEnv(ctx)),
  },
  {
    name: 'admin account (seed-admin)',
    done: (ctx) => ctx.cloud.adminPresent(need(ctx, 'DATABASE_URL'), ctx.opts.adminEmail),
    async run(ctx) {
      const { env, opts } = ctx
      if (env.ADMIN_EMAIL !== opts.adminEmail || !env.INITIAL_ADMIN_PASSWORD) {
        env.ADMIN_EMAIL = opts.adminEmail
        env.INITIAL_ADMIN_PASSWORD = newPassword()
      }
      ctx.saveEnv()
      if (await ctx.cloud.seedAdmin(dbEnv(ctx), opts.adminEmail, env.INITIAL_ADMIN_PASSWORD)) ctx.createdAdminPassword = env.INITIAL_ADMIN_PASSWORD
    },
  },
  {
    name: 'platform owner account (superuser)',
    done: (ctx) => ctx.cloud.ownerPresent(need(ctx, 'DATABASE_URL'), ctx.opts.ownerEmail),
    async run(ctx) {
      const { env, opts } = ctx
      const generated = env.OWNER_EMAIL !== opts.ownerEmail || !env.OWNER_PASSWORD
      if (generated) {
        env.OWNER_EMAIL = opts.ownerEmail
        env.OWNER_PASSWORD = newPassword()
      }
      ctx.saveEnv()
      const created = await ctx.cloud.seedOwner(need(ctx, 'DATABASE_URL'), opts.ownerEmail, env.OWNER_PASSWORD)
      if (created && generated) ctx.log('Owner password was generated and stored as OWNER_PASSWORD in the company env file.')
      else if (!created && generated) delete env.OWNER_PASSWORD
    },
  },
  {
    name: 'demo quotes',
    skip: (ctx) => (ctx.opts.preview ? false : 'only for preview companies'),
    done: (ctx) => ctx.cloud.demoQuotesPresent(need(ctx, 'DATABASE_URL')),
    run: (ctx) => ctx.cloud.seedDemoQuotes(dbEnv(ctx), ctx.opts.adminEmail),
  },
  {
    name: 'Worker secrets and cron',
    async done(ctx) {
      const secrets = workerSecrets(ctx)
      if (ctx.env.WORKER_DEPLOY_SHA !== fingerprint([worker(ctx), ctx.opts.cron, secrets])) return false
      const names = await ctx.cloud.workerSecretNames(worker(ctx))
      return names !== null && Object.keys(secrets).every((name) => names.includes(name))
    },
    async run(ctx) {
      const secrets = workerSecrets(ctx)
      await ctx.cloud.deployWorker(worker(ctx), { secrets, cron: ctx.opts.cron })
      ctx.env.WORKER_DEPLOY_SHA = fingerprint([worker(ctx), ctx.opts.cron, secrets])
    },
  },
  {
    name: `Neon API key ${RELEASE_KEY_NAME} (GitHub)`,
    async done(ctx) {
      return Boolean(ctx.env.RELEASE_NEON_API_KEY) && (await ctx.cloud.apiKeyWorks(projectId(ctx), ctx.env.RELEASE_NEON_API_KEY))
    },
    run: (ctx) => apiKeyStep(ctx, 'RELEASE_NEON_API_KEY', keyName(RELEASE_KEY_NAME, ctx)),
  },
  {
    name: 'GitHub repository secrets',
    async done(ctx) {
      const secrets = githubSecrets(ctx)
      if (ctx.env.GITHUB_SECRETS_SHA !== fingerprint(secrets)) return false
      const names = await ctx.cloud.githubSecretNames(ctx.registry.githubRepo)
      return Object.keys(secrets).every((name) => names.includes(name))
    },
    async run(ctx) {
      const secrets = githubSecrets(ctx)
      for (const [name, value] of Object.entries(secrets)) await ctx.cloud.setGithubSecret(ctx.registry.githubRepo, name, value)
      ctx.env.GITHUB_SECRETS_SHA = fingerprint(secrets)
    },
  },
  {
    name: 'companies.json entry',
    async done(ctx) {
      const current = ctx.registry.companies.find((c) => c.slug === ctx.opts.slug)
      return current !== undefined && fingerprint(sorted(current)) === fingerprint(sorted(registryEntry(ctx)))
    },
    async run(ctx) {
      ctx.registry = upsertCompany(ctx.registry, registryEntry(ctx))
      ctx.saveRegistry(ctx.registry)
    },
  },
]

const sorted = (value: object) => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
