import { githubSecretNames, workerName, workerOrigin, type Registry } from './companies.ts'

export type ReleaseTarget = {
  slug: string
  worker: string
  origin: string
  cron: boolean
  preview: boolean
  dataApiUrl: string
  dbSecret: string
  keySecret: string
}

export type ReleasePlan = { dev: ReleaseTarget[]; companies: ReleaseTarget[]; skipped: { slug: string; reason: string }[] }

export const RENAME_PENDING_REASON = 'renamePending: still deployed by Workers Builds until the rename'

// Preview companies are released first as the canary; renamePending companies are left alone.
export function releasePlan(registry: Registry, only?: string): ReleasePlan {
  if (only !== undefined && !registry.companies.some((c) => c.slug === only)) throw new Error(`${only} is not in companies.json`)
  const plan: ReleasePlan = { dev: [], companies: [], skipped: [] }
  for (const company of registry.companies) {
    if (only !== undefined && company.slug !== only) continue
    if (company.renamePending) {
      if (only !== undefined) throw new Error(`${only}: ${RENAME_PENDING_REASON}`)
      plan.skipped.push({ slug: company.slug, reason: RENAME_PENDING_REASON })
      continue
    }
    const worker = workerName(company)
    const secrets = githubSecretNames(company.slug)
    const target: ReleaseTarget = {
      slug: company.slug,
      worker,
      origin: workerOrigin(registry, worker),
      cron: company.cron,
      preview: company.preview === true,
      dataApiUrl: company.dataApiUrl,
      dbSecret: secrets.databaseUrl,
      keySecret: secrets.neonApiKey,
    }
    ;(target.preview ? plan.dev : plan.companies).push(target)
  }
  return plan
}

export const previewTarget = (registry: Registry): ReleaseTarget => {
  const [dev] = releasePlan(registry).dev
  if (!dev) throw new Error('companies.json has no preview company')
  return dev
}

export const previewUrl = (target: Pick<ReleaseTarget, 'origin' | 'worker'>, alias: string) => target.origin.replace(`://${target.worker}.`, `://${alias}-${target.worker}.`)

export type SmokeOptions = { tries?: number; delayMs?: number; sleep?: (ms: number) => Promise<void> }

async function smokeOnce(target: ReleaseTarget, fetchImpl: typeof fetch): Promise<string[]> {
  const failures: string[] = []
  try {
    const config = await fetchImpl(`${target.origin}/api/config`, { headers: { 'Cache-Control': 'no-cache' } })
    const body = config.ok ? ((await config.json()) as { dataApiUrl?: string }) : {}
    if (body.dataApiUrl !== target.dataApiUrl) failures.push(`/api/config: HTTP ${config.status}, dataApiUrl ${body.dataApiUrl ?? 'missing'}, expected ${target.dataApiUrl}`)
  } catch (error) {
    failures.push(`/api/config: ${(error as Error).message}`)
  }
  try {
    const jwks = await fetchImpl(`${target.origin}/api/auth/jwks`, { headers: { 'Cache-Control': 'no-cache' } })
    const keys = jwks.ok ? (((await jwks.json()) as { keys?: unknown[] }).keys ?? []) : []
    if (keys.length === 0) failures.push(`/api/auth/jwks: HTTP ${jwks.status}, no keys`)
  } catch (error) {
    failures.push(`/api/auth/jwks: ${(error as Error).message}`)
  }
  return failures
}

// Retries for a while: a fresh deploy can take a few seconds to answer everywhere.
export async function releaseSmoke(target: ReleaseTarget, fetchImpl: typeof fetch = fetch, { tries = 6, delayMs = 5000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: SmokeOptions = {}): Promise<string[]> {
  let failures: string[] = []
  for (let i = 0; i < tries; i++) {
    failures = await smokeOnce(target, fetchImpl)
    if (failures.length === 0) return []
    if (i < tries - 1) await sleep(delayMs)
  }
  return failures
}

export type ReleaseDeps = {
  migrate(target: ReleaseTarget): Promise<{ applied: number; latest: string | null }>
  deploy(target: ReleaseTarget): Promise<void>
  smoke(target: ReleaseTarget): Promise<string[]>
  log(line: string): void
}

export type ReleaseStatus = 'released' | 'migrate failed' | 'deploy failed' | 'smoke failed' | 'not run'
export type ReleaseResult = { slug: string; status: ReleaseStatus; detail?: string; applied?: number; latest?: string | null }

// Migrate, then deploy only if the migration succeeded, then check the live Worker.
export async function releaseCompany(target: ReleaseTarget, deps: ReleaseDeps): Promise<ReleaseResult> {
  const { slug } = target
  let migrated: { applied: number; latest: string | null }
  try {
    deps.log(`${slug}: migrate`)
    migrated = await deps.migrate(target)
  } catch (error) {
    return { slug, status: 'migrate failed', detail: (error as Error).message }
  }
  try {
    deps.log(`${slug}: deploy ${target.worker}`)
    await deps.deploy(target)
  } catch (error) {
    return { slug, status: 'deploy failed', detail: (error as Error).message, ...migrated }
  }
  deps.log(`${slug}: smoke ${target.origin}`)
  const failures = await deps.smoke(target)
  if (failures.length > 0) return { slug, status: 'smoke failed', detail: failures.join('; '), ...migrated }
  return { slug, status: 'released', ...migrated }
}

// A failed canary stops the run; a failed company does not stop the others.
export async function runRelease(plan: ReleasePlan, deps: ReleaseDeps): Promise<ReleaseResult[]> {
  const results: ReleaseResult[] = []
  for (const target of plan.dev) {
    const result = await releaseCompany(target, deps)
    results.push(result)
    if (result.status !== 'released') {
      return [...results, ...plan.companies.map((c) => ({ slug: c.slug, status: 'not run' as const, detail: `${target.slug} failed first` }))]
    }
  }
  for (const target of plan.companies) results.push(await releaseCompany(target, deps))
  return results
}

export const formatResult = (r: ReleaseResult) =>
  `${r.slug}: ${r.status}${r.applied === undefined ? '' : `, ${r.applied} migration(s) applied, latest ${r.latest ?? 'none'}`}${r.detail ? ` (${r.detail})` : ''}`
