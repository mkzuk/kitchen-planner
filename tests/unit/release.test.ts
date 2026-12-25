// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { loadRegistry, type Company, type Registry } from '../../scripts/lib/companies'
import { previewUrl, releaseCompany, releasePlan, releaseSmoke, runRelease, type ReleaseDeps, type ReleaseTarget } from '../../scripts/lib/release'
import { wranglerArgs, wranglerConfig } from '../../scripts/lib/workerUpload'

const url = (id: string) => `https://ep-${id}.apirest.c-2.eu-central-1.aws.neon.tech/neondb/rest/v1`
const company = (slug: string, patch: Partial<Company> = {}): Company => ({
  slug,
  name: slug,
  neonProjectId: `${slug.replaceAll('-', '')}-sun-1`,
  region: 'aws-eu-central-1',
  dataApiUrl: url(slug),
  cron: true,
  ...patch,
})
const registry: Registry = {
  workersSubdomain: 'acme-co',
  neonOrgId: 'org-x-1',
  githubRepo: 'o/r',
  companies: [
    company('old', { workerName: 'legacy', renamePending: true }),
    company('dev', { preview: true, cron: false }),
    company('acme'),
    company('beta-co', { cron: false }),
  ],
}

describe('release plan', () => {
  it('releases preview companies first, skips renamePending ones and maps secrets and cron per company', () => {
    const plan = releasePlan(registry)
    expect(plan.dev.map((t) => t.slug)).toEqual(['dev'])
    expect(plan.companies.map((t) => t.slug)).toEqual(['acme', 'beta-co'])
    expect(plan.skipped).toEqual([{ slug: 'old', reason: expect.stringContaining('renamePending') }])
    expect(plan.companies[1]).toEqual({
      slug: 'beta-co',
      worker: 'beta-co',
      origin: 'https://beta-co.acme-co.workers.dev',
      cron: false,
      preview: false,
      dataApiUrl: url('beta-co'),
      dbSecret: 'NEON_DB_URL_BETA_CO',
      keySecret: 'NEON_API_KEY_BETA_CO',
    })
    expect(plan.dev[0]).toMatchObject({ cron: false, preview: true, dbSecret: 'NEON_DB_URL_DEV' })
  })

  it('--only picks one company and refuses unknown or renamePending ones', () => {
    expect(releasePlan(registry, 'acme')).toMatchObject({ dev: [], companies: [{ slug: 'acme' }], skipped: [] })
    expect(releasePlan(registry, 'dev')).toMatchObject({ dev: [{ slug: 'dev' }], companies: [] })
    expect(() => releasePlan(registry, 'nope')).toThrow('not in companies.json')
    expect(() => releasePlan(registry, 'old')).toThrow('renamePending')
  })

  it('the committed registry releases dev first, then every other company with its own cron setting', () => {
    const registry = loadRegistry()
    const plan = releasePlan(registry)
    expect(plan.dev.map((t) => [t.slug, t.cron])).toEqual([['furniture-dev', false]])
    const companies = registry.companies.filter((c) => !c.preview)
    expect(plan.companies.map((t) => [t.slug, t.worker, t.cron])).toEqual(companies.map((c) => [c.slug, c.slug, c.cron]))
    expect(plan.companies.map((t) => t.slug)).toContain('acme-kitchens')
    expect(plan.skipped).toEqual([])
  })

  it('names the preview URL after the alias and the Worker', () => {
    expect(previewUrl(releasePlan(registry).dev[0], 'pr-12')).toBe('https://pr-12-dev.acme-co.workers.dev')
  })
})

describe('wrangler upload', () => {
  it('deploys or uploads a preview version under --name with the cron setting of the company', () => {
    expect(wranglerArgs('acme', '/t/w.json', {})).toEqual(['wrangler', 'deploy', '--config', '/t/w.json', '--name', 'acme'])
    expect(wranglerArgs('dev', '/t/w.json', { previewAlias: 'pr-3' })).toEqual(['wrangler', 'versions', 'upload', '--preview-alias', 'pr-3', '--config', '/t/w.json', '--name', 'dev'])
    expect(wranglerArgs('acme', '/t/w.json', { secretsPath: '/t/s.json' })).toContain('--secrets-file')
    expect(wranglerConfig({ cron: false }).triggers).toEqual({ crons: [] })
    expect(wranglerConfig({ cron: true }).triggers).toEqual({ crons: ['0 1 * * *'] })
    expect(wranglerConfig({ cron: true })).not.toHaveProperty('preview_urls')
    expect(wranglerConfig({ cron: false, previewUrls: true }).preview_urls).toBe(true)
  })
})

const target = (slug: string): ReleaseTarget => releasePlan(registry, slug).dev[0] ?? releasePlan(registry, slug).companies[0]

function fakeDeps(failMigrate: string[] = [], smokeFailures: Record<string, string[]> = {}) {
  const calls: string[] = []
  const deps: ReleaseDeps = {
    async migrate(t) {
      calls.push(`migrate ${t.slug}`)
      if (failMigrate.includes(t.slug)) throw new Error('relation exists')
      return { applied: 1, latest: '20261201000000' }
    },
    async deploy(t) {
      calls.push(`deploy ${t.worker}`)
    },
    async smoke(t) {
      calls.push(`smoke ${t.slug}`)
      return smokeFailures[t.slug] ?? []
    },
    log: () => {},
  }
  return { calls, deps }
}

describe('release order', () => {
  it('migrates, then deploys, then checks each company, dev first', async () => {
    const { calls, deps } = fakeDeps()
    const results = await runRelease(releasePlan(registry), deps)
    expect(calls).toEqual(['migrate dev', 'deploy dev', 'smoke dev', 'migrate acme', 'deploy acme', 'smoke acme', 'migrate beta-co', 'deploy beta-co', 'smoke beta-co'])
    expect(results.every((r) => r.status === 'released')).toBe(true)
  })

  it('a company whose migration fails is not deployed; the others still are', async () => {
    const { calls, deps } = fakeDeps(['acme'])
    const results = await runRelease(releasePlan(registry), deps)
    expect(calls).not.toContain('deploy acme')
    expect(calls).toContain('deploy beta-co')
    expect(results.find((r) => r.slug === 'acme')).toMatchObject({ status: 'migrate failed', detail: 'relation exists' })
    expect(results.find((r) => r.slug === 'beta-co')?.status).toBe('released')
  })

  it('a failed dev release stops the run before any company', async () => {
    const { calls, deps } = fakeDeps(['dev'])
    const results = await runRelease(releasePlan(registry), deps)
    expect(calls).toEqual(['migrate dev'])
    expect(results.map((r) => r.status)).toEqual(['migrate failed', 'not run', 'not run'])
  })

  it('reports a failed smoke check', async () => {
    const { deps } = fakeDeps([], { acme: ['/api/config: wrong'] })
    expect(await releaseCompany(target('acme'), deps)).toMatchObject({ status: 'smoke failed', detail: '/api/config: wrong', applied: 1 })
  })
})

describe('release smoke', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const fakeFetch = (config: unknown, keys: unknown[]) =>
    (async (input: string | URL | Request) => (String(input).endsWith('/api/config') ? json(config) : json({ keys }))) as typeof fetch

  it('passes when /api/config serves the registry URL and the JWKS has keys', async () => {
    expect(await releaseSmoke(target('acme'), fakeFetch({ dataApiUrl: url('acme') }, [{ kid: 'k' }]), { tries: 1 })).toEqual([])
  })

  it('fails on another Data API URL or an empty JWKS after retrying', async () => {
    let sleeps = 0
    const failures = await releaseSmoke(target('acme'), fakeFetch({ dataApiUrl: url('dev') }, []), { tries: 3, delayMs: 1, sleep: async () => void sleeps++ })
    expect(sleeps).toBe(2)
    expect(failures).toHaveLength(2)
    expect(failures[0]).toContain('/api/config')
    expect(failures[1]).toContain('/api/auth/jwks')
  })
})
