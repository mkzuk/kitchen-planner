// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { githubSecretNames, loadRegistry, neonProjectName, upsertCompany, validateRegistry, workerName, workerOrigin, type Company } from '../../scripts/lib/companies'
import { formatEnv, parseEnv } from '../../scripts/lib/envFile'

const company: Company = {
  slug: 'acme',
  name: 'Acme',
  neonProjectId: 'quiet-sun-123',
  region: 'aws-eu-central-1',
  dataApiUrl: 'https://ep-quiet-sun-a1.apirest.c-2.eu-central-1.aws.neon.tech/neondb/rest/v1',
  cron: true,
}
const registry = { workersSubdomain: 'acme-co', neonOrgId: 'org-x-1', githubRepo: 'o/r', companies: [company] }

describe('company registry', () => {
  it('the committed companies.json is valid and releases production as Worker acme-kitchens', () => {
    const committed = loadRegistry()
    const acme = committed.companies.find((c) => c.slug === 'acme-kitchens')!
    expect(acme).toMatchObject({ neonProjectId: 'example-acme-10000001', cron: true })
    expect(acme.renamePending).toBeUndefined()
    expect(workerOrigin(committed, workerName(acme))).toBe(`https://acme-kitchens.${committed.workersSubdomain}.workers.dev`)
  })

  it('rejects bad slugs, URLs and duplicates', () => {
    expect(() => validateRegistry(registry)).not.toThrow()
    const bad = (patch: Partial<Company>) => () => validateRegistry({ ...registry, companies: [{ ...company, ...patch }] })
    expect(bad({ slug: 'Acme' })).toThrow('slug')
    expect(bad({ slug: '1acme' })).toThrow('slug')
    expect(bad({ dataApiUrl: 'https://example.com/rest/v1' })).toThrow('dataApiUrl')
    expect(bad({ neonProjectId: 'x' })).toThrow('neonProjectId')
    expect(bad({ cron: 'yes' as unknown as boolean })).toThrow('cron')
    expect(() => validateRegistry({ ...registry, companies: [company, { ...company, slug: 'other' }] })).toThrow('duplicate neonProjectId: quiet-sun-123')
    expect(() => validateRegistry({ ...registry, companies: [company, { ...company, neonProjectId: 'a-b-2', workerName: 'acme', slug: 'b' }] })).toThrow('duplicate worker name: acme')
    expect(() => validateRegistry({ ...registry, workersSubdomain: 'Bad Sub' })).toThrow('workersSubdomain')
  })

  it('adds or replaces an entry by slug', () => {
    const other = { ...company, slug: 'other', neonProjectId: 'a-b-2' }
    expect(upsertCompany(registry, other).companies.map((c) => c.slug)).toEqual(['acme', 'other'])
    expect(upsertCompany(registry, { ...company, name: 'Acme 2' }).companies).toEqual([{ ...company, name: 'Acme 2' }])
  })

  it('derives names from the slug', () => {
    expect(githubSecretNames('oak-studio')).toEqual({ databaseUrl: 'NEON_DB_URL_OAK_STUDIO', neonApiKey: 'NEON_API_KEY_OAK_STUDIO' })
    expect(neonProjectName('oak-studio')).toBe('furniture-oak-studio')
    expect(neonProjectName('furniture-dev')).toBe('furniture-dev')
  })
})

describe('operator env file', () => {
  it('round-trips JSON keys and connection strings', () => {
    const values = { AUTH_JWK: '{"kty":"EC","kid":"a-2026-11"}', DATABASE_URL: 'postgresql://u:p@h/db?sslmode=require&x=1' }
    expect(parseEnv(formatEnv(values))).toEqual(values)
    expect(parseEnv('# comment\nA=plain\nB="quoted"\n')).toEqual({ A: 'plain', B: 'quoted' })
    expect(() => formatEnv({ A: "it's" })).toThrow('A')
  })
})
