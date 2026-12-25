import { readFileSync, writeFileSync } from 'node:fs'

export const REGISTRY_PATH = 'companies.json'

export type Company = {
  slug: string
  name: string
  neonProjectId: string
  region: string
  dataApiUrl: string
  cron: boolean
  preview?: boolean
  workerName?: string
  renamePending?: boolean
}

export type Registry = {
  workersSubdomain: string
  neonOrgId: string
  githubRepo: string
  companies: Company[]
}

export const DEFAULT_OWNER_EMAIL = 'owner@example.com'

export const SLUG = /^[a-z][a-z0-9-]{1,40}$/
const SUBDOMAIN = /^[a-z0-9][a-z0-9-]{0,62}$/
const PROJECT_ID = /^[a-z]+-[a-z]+-\d+$/
const REGION = /^(aws|azure)-[a-z0-9-]+$/
const DATA_API_URL = /^https:\/\/ep-[a-z0-9-]+\.apirest\.[a-z0-9.-]+\.neon\.tech\/[a-z0-9_]+\/rest\/v1$/
const ORG_ID = /^org-[a-z0-9-]+$/
const REPO = /^[\w.-]+\/[\w.-]+$/

export const workerName = (company: Pick<Company, 'slug' | 'workerName'>) => company.workerName ?? company.slug
export const workerOrigin = (registry: Pick<Registry, 'workersSubdomain'>, worker: string) => `https://${worker}.${registry.workersSubdomain}.workers.dev`
export const jwksUrl = (origin: string) => `${origin}/api/auth/jwks`
export const neonProjectName = (slug: string) => (slug.startsWith('furniture-') ? slug : `furniture-${slug}`)
export const envFilePath = (slug: string) => `.env.${slug}.local`

// Repository secrets the release workflow reads for one company.
export function githubSecretNames(slug: string) {
  const suffix = slug.toUpperCase().replaceAll('-', '_')
  return { databaseUrl: `NEON_DB_URL_${suffix}`, neonApiKey: `NEON_API_KEY_${suffix}` }
}

function companyErrors(c: Company, i: number): string[] {
  const at = `companies[${i}] (${c.slug ?? '?'})`
  const errors: string[] = []
  if (typeof c.slug !== 'string' || !SLUG.test(c.slug)) errors.push(`${at}: slug must match ${SLUG}`)
  if (typeof c.name !== 'string' || !c.name.trim()) errors.push(`${at}: name is required`)
  if (typeof c.neonProjectId !== 'string' || !PROJECT_ID.test(c.neonProjectId)) errors.push(`${at}: neonProjectId looks wrong`)
  if (typeof c.region !== 'string' || !REGION.test(c.region)) errors.push(`${at}: region looks wrong`)
  if (typeof c.dataApiUrl !== 'string' || !DATA_API_URL.test(c.dataApiUrl)) errors.push(`${at}: dataApiUrl must be a Neon Data API URL ending in /rest/v1`)
  if (typeof c.cron !== 'boolean') errors.push(`${at}: cron must be true or false`)
  if (c.preview !== undefined && typeof c.preview !== 'boolean') errors.push(`${at}: preview must be a boolean`)
  if (c.renamePending !== undefined && typeof c.renamePending !== 'boolean') errors.push(`${at}: renamePending must be a boolean`)
  if (c.workerName !== undefined && (typeof c.workerName !== 'string' || !SLUG.test(c.workerName))) errors.push(`${at}: workerName must match ${SLUG}`)
  return errors
}

const duplicates = (values: string[]) => values.filter((v, i) => values.indexOf(v) !== i)

export function validateRegistry(value: unknown): Registry {
  const r = value as Registry
  const errors: string[] = []
  if (!r || typeof r !== 'object') throw new Error('companies.json: not an object')
  if (typeof r.workersSubdomain !== 'string' || !SUBDOMAIN.test(r.workersSubdomain)) errors.push('workersSubdomain looks wrong')
  if (typeof r.neonOrgId !== 'string' || !ORG_ID.test(r.neonOrgId)) errors.push('neonOrgId looks wrong')
  if (typeof r.githubRepo !== 'string' || !REPO.test(r.githubRepo)) errors.push('githubRepo must be owner/name')
  if (!Array.isArray(r.companies)) errors.push('companies must be a list')
  else {
    r.companies.forEach((c, i) => errors.push(...companyErrors(c, i)))
    for (const [field, values] of [
      ['slug', r.companies.map((c) => c.slug)],
      ['neonProjectId', r.companies.map((c) => c.neonProjectId)],
      ['worker name', r.companies.map(workerName)],
      ['GitHub secret name', r.companies.map((c) => githubSecretNames(String(c.slug)).databaseUrl)],
    ] as const) {
      for (const d of new Set(duplicates(values))) errors.push(`duplicate ${field}: ${d}`)
    }
  }
  if (errors.length > 0) throw new Error(`companies.json:\n- ${errors.join('\n- ')}`)
  return r
}

export const loadRegistry = (path = REGISTRY_PATH): Registry => validateRegistry(JSON.parse(readFileSync(path, 'utf8')))

export function upsertCompany(registry: Registry, company: Company): Registry {
  const exists = registry.companies.some((c) => c.slug === company.slug)
  const companies = exists ? registry.companies.map((c) => (c.slug === company.slug ? company : c)) : [...registry.companies, company]
  return validateRegistry({ ...registry, companies })
}

export const formatRegistry = (registry: Registry) => `${JSON.stringify(registry, null, 2)}\n`

export const saveRegistry = (registry: Registry, path = REGISTRY_PATH) => writeFileSync(path, formatRegistry(validateRegistry(registry)))
