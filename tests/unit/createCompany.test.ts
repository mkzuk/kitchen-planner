// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { Registry } from '../../scripts/lib/companies'
import { companySteps, storageEndpoint, type Cloud, type CompanyContext, type CompanyOptions, type DataApiState } from '../../scripts/lib/companySteps'
import type { EnvValues } from '../../scripts/lib/envFile'
import { runSteps } from '../../scripts/lib/steps'

const REGISTRY: Registry = { workersSubdomain: 'acme', neonOrgId: 'org-test-1', githubRepo: 'owner/repo', companies: [] }
const ORIGIN = 'https://furniture-dev.acme.workers.dev'
const DATA_API = 'https://ep-a-b-1.apirest.c-1.eu-central-1.aws.neon.tech/neondb/rest/v1'
const OWNER_URL = 'postgresql://neondb_owner:owner-secret@ep-a-b-1.c-1.eu-central-1.aws.neon.tech/neondb?sslmode=require'

type Worker = { secrets: Record<string, string>; cron: boolean }

class FakeCloud implements Cloud {
  writes: string[] = []
  failOnce = new Set<string>()
  projects = new Map<string, string>()
  dataApiState: DataApiState | null = null
  migrated = false
  workerPassword: string | null = null
  buckets = new Set<string>()
  credentials = new Map<string, string>()
  apiKeys = new Map<string, string>()
  starter = false
  admins = new Map<string, string>()
  owners = new Map<string, { password: string; superuser: boolean }>()
  demo = false
  workers = new Map<string, Worker>()
  github = new Map<string, string>()

  private write(op: string) {
    if (this.failOnce.delete(op)) throw new Error(`${op} failed`)
    this.writes.push(op)
  }

  async findProjectByName(name: string) {
    const id = this.projects.get(name)
    return id ? { id, region: 'aws-eu-central-1' } : null
  }
  async projectExists(id: string) {
    return [...this.projects.values()].includes(id)
  }
  async createProject(name: string) {
    this.write('createProject')
    this.projects.set(name, 'proj-dev-1')
    return 'proj-dev-1'
  }
  async ownerUrl() {
    return OWNER_URL
  }
  async canConnect(url: string) {
    if (url === OWNER_URL) return this.projects.size > 0
    return this.workerPassword !== null && new URL(url).password === this.workerPassword
  }
  async dataApi() {
    return this.dataApiState
  }
  async createDataApi(_: string, { jwksUrl, cors }: { jwksUrl: string; cors: string | null }) {
    this.write('createDataApi')
    if (!(await this.jwksKids(jwksUrl)).length) throw new Error('JWKS unreachable')
    this.dataApiState = { url: DATA_API, jwksUrls: [jwksUrl], cors }
  }
  async schemaCurrent() {
    return this.migrated
  }
  async migrate() {
    this.write('migrate')
    this.migrated = true
  }
  async setWorkerApiPassword(_: string, password: string) {
    this.write('setWorkerApiPassword')
    this.workerPassword = password
  }
  async defaultBranch() {
    return 'br-main-1'
  }
  async hasBucket(_: string, __: string, name: string) {
    return this.buckets.has(name)
  }
  async createBucket(_: string, __: string, name: string) {
    this.write('createBucket')
    this.buckets.add(name)
  }
  async findCredential(_: string, __: string, name: string) {
    return this.credentials.has(name) ? `token-${name}` : null
  }
  async revealCredential(_: string, __: string, tokenId: string) {
    return this.credentials.get(tokenId.replace('token-', ''))!
  }
  async createCredential(_: string, __: string, name: string) {
    this.write('createCredential')
    this.credentials.set(name, 'storage-secret')
    return { tokenId: `token-${name}`, secret: 'storage-secret' }
  }
  async apiKeyWorks(_: string, key: string) {
    return [...this.apiKeys.values()].includes(key)
  }
  async createApiKey(_: string, name: string) {
    this.write(`createApiKey ${name}`)
    const key = `napi-${name}-${this.writes.length}`
    this.apiKeys.set(name, key)
    return key
  }
  async starterDataPresent() {
    return this.starter
  }
  async initDatabase() {
    this.write('initDatabase')
    this.starter = true
  }
  async adminPresent(_: string, email: string) {
    return this.admins.has(email)
  }
  async seedAdmin(_: unknown, email: string, password: string) {
    this.write('seedAdmin')
    const created = !this.admins.has(email)
    this.admins.set(email, password)
    return created
  }
  async ownerPresent(_: string, email: string) {
    return this.owners.get(email)?.superuser ?? false
  }
  async seedOwner(_: string, email: string, password: string) {
    this.write('seedOwner')
    const existing = this.owners.get(email)
    this.owners.set(email, { password: existing?.password ?? password, superuser: true })
    return !existing
  }
  async demoQuotesPresent() {
    return this.demo
  }
  async seedDemoQuotes() {
    this.write('seedDemoQuotes')
    this.demo = true
  }
  async workerSecretNames(worker: string) {
    const w = this.workers.get(worker)
    return w ? Object.keys(w.secrets) : null
  }
  async deployWorker(worker: string, { secrets, cron }: Worker) {
    this.write(`deployWorker ${Object.keys(secrets).sort().join(',')}`)
    this.workers.set(worker, { secrets: { ...this.workers.get(worker)?.secrets, ...secrets }, cron })
  }
  async jwksKids(url: string) {
    const worker = this.workers.get(new URL(url).hostname.split('.')[0])
    return worker?.secrets.AUTH_JWK ? [JSON.parse(worker.secrets.AUTH_JWK).kid as string] : []
  }
  async githubSecretNames() {
    return [...this.github.keys()]
  }
  async setGithubSecret(_: string, name: string, value: string) {
    this.write(`setGithubSecret ${name}`)
    this.github.set(name, value)
  }
  async sleep() {}
}

const DEV: CompanyOptions = { slug: 'furniture-dev', name: 'Dev', adminEmail: 'dev@example.com', ownerEmail: 'owner@example.com', region: 'aws-eu-central-1', cron: false, preview: true, adopt: false }

function harness(opts: Partial<CompanyOptions> = {}, cloud = new FakeCloud()) {
  const disk = { env: {} as EnvValues, registry: REGISTRY, envSaves: 0, registrySaves: 0 }
  const logs: string[] = []
  const run = async (overrides: Partial<CompanyOptions> = {}, dryRun = false) => {
    const ctx: CompanyContext = {
      opts: { ...DEV, ...opts, ...overrides },
      registry: disk.registry,
      env: { ...disk.env },
      cloud,
      now: new Date('2026-11-15T12:00:00Z'),
      saveEnv: () => {
        if (dryRun) return
        disk.envSaves++
        disk.env = { ...ctx.env }
      },
      saveRegistry: (r) => {
        if (dryRun) return
        disk.registrySaves++
        disk.registry = r
      },
      generateJwk: async (kid) => JSON.stringify({ kty: 'EC', kid, d: 'private-part' }),
      log: (line) => logs.push(line),
    }
    try {
      return await runSteps(companySteps(), ctx, { dryRun, log: (line) => logs.push(line), afterStep: () => ctx.saveEnv() })
    } finally {
      ctx.saveEnv()
    }
  }
  return { cloud, disk, logs, run }
}

describe('create-company steps', () => {
  it('builds a dev company in order: Worker JWKS before the Data API, no cron and no backup resources', async () => {
    const { cloud, disk, run } = harness()
    await run()
    expect(cloud.writes).toEqual([
      'createProject',
      'deployWorker AUTH_JWK',
      'createDataApi',
      'migrate',
      'setWorkerApiPassword',
      'initDatabase',
      'seedAdmin',
      'seedOwner',
      'seedDemoQuotes',
      'deployWorker AUTH_JWK,DATABASE_URL,DATA_API_URL',
      'createApiKey furniture-release-furniture-dev',
      'setGithubSecret NEON_DB_URL_FURNITURE_DEV',
      'setGithubSecret NEON_API_KEY_FURNITURE_DEV',
    ])
    expect(cloud.workers.get('furniture-dev')?.cron).toBe(false)
    expect(cloud.workers.get('furniture-dev')?.secrets.DATABASE_URL).toBe(disk.env.WORKER_DATABASE_URL)
    expect(new URL(disk.env.WORKER_DATABASE_URL).username).toBe('worker_api')
    expect(cloud.dataApiState).toEqual({ url: DATA_API, jwksUrls: [`${ORIGIN}/api/auth/jwks`], cors: null })
    expect(cloud.buckets.size + cloud.credentials.size).toBe(0)
    expect(disk.env.STORAGE_SECRET).toBeUndefined()
    expect(disk.env.NEON_API_KEY).toBeUndefined()
    expect(JSON.parse(disk.env.AUTH_JWK).kid).toBe('furniture-dev-2026-11')
    expect(cloud.github.get('NEON_DB_URL_FURNITURE_DEV')).toBe(OWNER_URL)
    expect(cloud.github.get('NEON_API_KEY_FURNITURE_DEV')).toBe(disk.env.RELEASE_NEON_API_KEY)
    expect(cloud.admins.get('dev@example.com')).toBe(disk.env.INITIAL_ADMIN_PASSWORD)
    expect(disk.registry.companies).toEqual([
      { slug: 'furniture-dev', name: 'Dev', neonProjectId: 'proj-dev-1', region: 'aws-eu-central-1', dataApiUrl: DATA_API, cron: false, preview: true },
    ])
  })

  it('a second run changes nothing and reports every step done', async () => {
    const { cloud, disk, run } = harness()
    await run()
    const envBefore = { ...disk.env }
    const writes = cloud.writes.length
    const saves = disk.registrySaves
    const reports = await run()
    expect(cloud.writes.length).toBe(writes)
    expect(disk.registrySaves).toBe(saves)
    expect(disk.env).toEqual(envBefore)
    expect(reports.map((r) => r.status).filter((s) => s !== 'skipped')).toEqual(Array(reports.filter((r) => r.status !== 'skipped').length).fill('done'))
  })

  it('resumes after a failed step without repeating the finished ones', async () => {
    const { cloud, disk, run } = harness()
    cloud.failOnce.add('migrate')
    await expect(run()).rejects.toThrow('migrate failed')
    expect(disk.env.NEON_PROJECT_ID).toBe('proj-dev-1')
    expect(disk.env.DATA_API_URL).toBe(DATA_API)
    const before = cloud.writes.length
    await run()
    expect(cloud.writes.slice(before)[0]).toBe('migrate')
    expect(cloud.writes.filter((w) => w === 'createProject' || w === 'createDataApi')).toEqual(['createProject', 'createDataApi'])
  })

  it('keeps the generated admin password across a failure in seed-admin', async () => {
    const { cloud, disk, run } = harness()
    cloud.failOnce.add('seedAdmin')
    await expect(run()).rejects.toThrow('seedAdmin failed')
    const password = disk.env.INITIAL_ADMIN_PASSWORD
    expect(password).toMatch(/^[\w-]{32}$/)
    await run()
    expect(cloud.admins.get('dev@example.com')).toBe(password)
  })

  it('gives every company the platform owner as superuser admin with a generated password kept out of the logs', async () => {
    const { cloud, disk, logs, run } = harness()
    await run()
    const password = disk.env.OWNER_PASSWORD
    expect(password).toMatch(/^[\w-]{32}$/)
    expect(disk.env.OWNER_EMAIL).toBe('owner@example.com')
    expect(cloud.owners.get('owner@example.com')).toEqual({ password, superuser: true })
    expect(logs.some((l) => l.includes('OWNER_PASSWORD'))).toBe(true)
    for (const line of logs) expect(line).not.toContain(password)

    const writes = cloud.writes.length
    await run()
    expect(cloud.writes.length).toBe(writes)
    expect(disk.env.OWNER_PASSWORD).toBe(password)
  })

  it('fixes an existing non-superuser owner account without touching its password', async () => {
    const cloud = new FakeCloud()
    cloud.owners.set('owner@example.com', { password: 'existing-secret', superuser: false })
    const { disk, run } = harness({}, cloud)
    await run()
    expect(cloud.owners.get('owner@example.com')).toEqual({ password: 'existing-secret', superuser: true })
    expect(disk.env.OWNER_PASSWORD).toBeUndefined()
  })

  it('--owner-email overrides the owner account', async () => {
    const { cloud, disk, run } = harness({ ownerEmail: 'other@example.com' })
    await run()
    expect([...cloud.owners.keys()]).toEqual(['other@example.com'])
    expect(disk.env.OWNER_EMAIL).toBe('other@example.com')
  })

  it('--dry-run changes nothing, before and after a real run', async () => {
    const { cloud, disk, run } = harness()
    const plan = await run({}, true)
    expect(cloud.writes).toEqual([])
    expect(disk.envSaves + disk.registrySaves).toBe(0)
    expect(plan[0]).toEqual({ name: 'Neon project', status: 'todo', note: undefined })
    expect(plan.filter((r) => r.status === 'done')).toEqual([])

    await run()
    const writes = cloud.writes.length
    const saves = disk.envSaves
    const again = await run({}, true)
    expect(cloud.writes.length).toBe(writes)
    expect(disk.envSaves).toBe(saves)
    expect(again.every((r) => r.status === 'done' || r.status === 'skipped')).toBe(true)
  })

  it('a company with cron gets the bucket, storage credential and nightly key as Worker secrets', async () => {
    const { cloud, disk, run } = harness({ slug: 'acme', cron: true, preview: false })
    await run()
    expect(cloud.writes).toContain('createBucket')
    expect(cloud.writes).toContain('createCredential')
    expect(cloud.writes).toContain('createApiKey furniture-nightly-acme')
    const worker = cloud.workers.get('acme')!
    expect(worker.cron).toBe(true)
    expect(worker.secrets).toMatchObject({
      STORAGE_ENDPOINT: storageEndpoint(OWNER_URL, 'br-main-1'),
      STORAGE_BUCKET: 'backups',
      STORAGE_KEY_ID: 'token-worker-backups',
      STORAGE_SECRET: 'storage-secret',
      NEON_API_KEY: disk.env.NEON_API_KEY,
      NEON_PROJECT_ID: 'proj-dev-1',
    })
    expect(worker.secrets.NEON_API_KEY).not.toBe(disk.env.RELEASE_NEON_API_KEY)
    expect(cloud.dataApiState?.cors).toBe('https://acme.acme.workers.dev')
    expect(cloud.writes).not.toContain('seedDemoQuotes')
  })

  it('reveals an existing storage credential instead of creating a second one', async () => {
    const cloud = new FakeCloud()
    cloud.credentials.set('worker-backups', 'revealed-secret')
    const { disk, run } = harness({ slug: 'acme', cron: true, preview: false }, cloud)
    await run()
    expect(cloud.writes).not.toContain('createCredential')
    expect(disk.env.STORAGE_SECRET).toBe('revealed-secret')
  })

  it('re-uploads Worker and GitHub secrets when a secret was re-issued', async () => {
    const { cloud, run } = harness()
    await run()
    cloud.workerPassword = 'rotated-elsewhere'
    cloud.apiKeys.clear()
    const before = cloud.writes.length
    await run()
    expect(cloud.writes.slice(before)).toEqual([
      'setWorkerApiPassword',
      'deployWorker AUTH_JWK,DATABASE_URL,DATA_API_URL',
      'createApiKey furniture-release-furniture-dev',
      'setGithubSecret NEON_DB_URL_FURNITURE_DEV',
      'setGithubSecret NEON_API_KEY_FURNITURE_DEV',
    ])
  })

  it('passes the optional mail secrets to the Worker once the env file has them', async () => {
    const { cloud, disk, run } = harness()
    await run()
    expect(Object.keys(cloud.workers.get('furniture-dev')!.secrets)).not.toContain('BREVO_API_KEY')

    disk.env = { ...disk.env, BREVO_API_KEY: 'xkeysib-1', MAIL_FROM: 'hasla@firma.pl', MAIL_FROM_NAME: 'Stolarnia' }
    const before = cloud.writes.length
    await run()
    expect(cloud.writes.slice(before)).toEqual(['deployWorker AUTH_JWK,BREVO_API_KEY,DATABASE_URL,DATA_API_URL,MAIL_FROM,MAIL_FROM_NAME'])
    expect(cloud.workers.get('furniture-dev')!.secrets).toMatchObject({ BREVO_API_KEY: 'xkeysib-1', MAIL_FROM: 'hasla@firma.pl', MAIL_FROM_NAME: 'Stolarnia' })
  })

  it('refuses an existing project or Worker unless --adopt is given', async () => {
    const cloud = new FakeCloud()
    cloud.projects.set('furniture-dev', 'proj-old-9')
    const { run } = harness({}, cloud)
    await expect(run()).rejects.toThrow('pass --adopt')
    expect(cloud.writes).toEqual([])

    const taken = new FakeCloud()
    taken.workers.set('furniture-dev', { secrets: { OTHER: 'x' }, cron: false })
    await expect(harness({}, taken).run()).rejects.toThrow('pass --adopt')
    expect(taken.writes).toEqual(['createProject'])

    const adopted = harness({ adopt: true }, cloud)
    await adopted.run()
    expect(adopted.disk.env.NEON_PROJECT_ID).toBe('proj-old-9')
    expect(cloud.writes).not.toContain('createProject')
  })

  it('stops when the Data API trusts another JWKS URL', async () => {
    const cloud = new FakeCloud()
    const { run } = harness({}, cloud)
    cloud.failOnce.add('migrate')
    await expect(run()).rejects.toThrow()
    cloud.dataApiState = { url: DATA_API, jwksUrls: ['https://elsewhere/jwks'], cors: null }
    await expect(run()).rejects.toThrow('not https://furniture-dev.acme.workers.dev/api/auth/jwks')
  })

  it('never logs a secret', async () => {
    const { disk, logs, run } = harness({ slug: 'acme', cron: true, preview: false })
    await run()
    await run({}, true)
    const secrets = ['DATABASE_URL', 'WORKER_DATABASE_URL', 'AUTH_JWK', 'STORAGE_SECRET', 'NEON_API_KEY', 'RELEASE_NEON_API_KEY', 'INITIAL_ADMIN_PASSWORD'].map((k) => disk.env[k])
    expect(secrets.every(Boolean)).toBe(true)
    for (const line of logs) for (const secret of secrets) expect(line).not.toContain(secret)
  })
})

describe('step runner', () => {
  it('stops when a step is still not done after running it, and skips steps with a reason', async () => {
    const ran: string[] = []
    const steps = [
      { name: 'skipped', skip: () => 'not needed', done: async () => false, run: async () => void ran.push('skipped') },
      { name: 'broken', done: async () => false, run: async () => void ran.push('broken') },
      { name: 'later', done: async () => false, run: async () => void ran.push('later') },
    ]
    await expect(runSteps(steps, {}, { log: () => {} })).rejects.toThrow('broken: still not done after running it')
    expect(ran).toEqual(['broken'])
  })
})
