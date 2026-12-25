import { afterAll, beforeEach, expect, test } from 'vitest'
import { createScheduled } from '../../worker/index'
import { NEON_API } from '../../worker/neonApi'
import { adminClient, readBackupFile, removeBackupFiles, writeBackupFile } from './helpers'
import { PLAIN_REST_URL, workerEnv } from './plainBackend'

const PROJECT = 'test-project'
const RUN_AT = Date.UTC(2026, 10, 15, 1, 0)
const env = { ...workerEnv, NEON_API_KEY: 'test-key', NEON_PROJECT_ID: PROJECT }

type StubBranch = { id: string; name: string; default?: boolean; protected?: boolean }

let branches: StubBranch[]
let neonCalls: string[]
let failNeon: boolean
let failExport: boolean

const json = (body: unknown, status = 200) => Response.json(body, { status })

const stubFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init)
  if (failExport && request.url.startsWith(`${PLAIN_REST_URL}/rpc/backup_export`)) return json({ message: 'boom' }, 500)
  if (!request.url.startsWith(NEON_API)) return fetch(request)
  const path = request.url.slice(`${NEON_API}/projects/${PROJECT}/branches`.length)
  neonCalls.push(`${request.method} ${path}`)
  expect(request.headers.get('authorization')).toBe('Bearer test-key')
  if (failNeon) return json({ message: 'unavailable' }, 503)
  if (request.method === 'GET' && path === '') return json({ branches })
  if (request.method === 'POST' && path === '') {
    const { branch } = (await request.json()) as { branch: { name: string } }
    if (branches.some((b) => b.name === branch.name)) return json({ code: 'BRANCH_ALREADY_EXISTS', message: 'exists' }, 409)
    const created = { id: `br-${branch.name}`, name: branch.name }
    branches.push(created)
    return json({ branch: created, endpoints: [] }, 201)
  }
  if (request.method === 'DELETE') {
    branches = branches.filter((b) => `/${b.id}` !== path)
    return json({ branch: {} })
  }
  return json({ message: 'unexpected' }, 400)
}

const nightly = createScheduled(undefined, stubFetch)
const run = (runEnv: Record<string, string> = env) => nightly({ scheduledTime: RUN_AT }, runEnv)

async function clearBackups() {
  const { data, error } = await adminClient().from('backups').select('id, path')
  if (error) throw error
  await removeBackupFiles(data.map((b) => b.path))
  const removed = await adminClient().from('backups').delete().not('id', 'is', null)
  if (removed.error) throw removed.error
}

beforeEach(async () => {
  await clearBackups()
  branches = [
    { id: 'br-main', name: 'main', default: true },
    { id: 'br-preview', name: 'preview/pr-12' },
    { id: 'br-manual', name: 'nightly-manual' },
    { id: 'br-12', name: 'nightly-2026-11-12' },
    { id: 'br-13', name: 'nightly-2026-11-13' },
    { id: 'br-14', name: 'nightly-2026-11-14' },
  ]
  neonCalls = []
  failNeon = false
  failExport = false
})

afterAll(clearBackups)

test('writes a backup without an author, keeps 30, creates one branch and deletes only the oldest nightly branch beyond 3', async () => {
  const fixtures = Array.from({ length: 30 }, (_, i) => {
    const id = crypto.randomUUID()
    return { id, path: `${id}.json`, size_bytes: 2, migration: 'x', created_at: new Date(Date.UTC(2020, 0, 1, 0, i)).toISOString() }
  })
  for (const fixture of fixtures) await writeBackupFile(fixture.path, '{}')
  const inserted = await adminClient().from('backups').insert(fixtures)
  if (inserted.error) throw inserted.error

  await run()

  const { data: rows } = await adminClient().from('backups').select('*').order('created_at', { ascending: false })
  expect(rows).toHaveLength(30)
  const [nightlyRow] = rows!
  expect(nightlyRow.created_by).toBeNull()
  expect(rows!.map((r) => r.id)).not.toContain(fixtures[0].id)
  expect(await readBackupFile(fixtures[0].path)).toBeNull()
  expect(await readBackupFile(fixtures[1].path)).toBe('{}')

  const text = (await readBackupFile(nightlyRow.path))!
  expect(nightlyRow.size_bytes).toBe(new TextEncoder().encode(text).length)
  const file = JSON.parse(text)
  expect(file.meta.created_by_email).toBeNull()
  expect(file.meta.migration).toBe(nightlyRow.migration)
  expect(new Date(file.meta.created_at).getTime()).toBe(new Date(nightlyRow.created_at).getTime())

  expect(neonCalls.filter((c) => c.startsWith('POST'))).toEqual(['POST '])
  expect(neonCalls.filter((c) => c.startsWith('DELETE'))).toEqual(['DELETE /br-12'])
  expect(branches.map((b) => b.name)).toEqual(['main', 'preview/pr-12', 'nightly-manual', 'nightly-2026-11-13', 'nightly-2026-11-14', 'nightly-2026-11-15'])
})

test('a second run on the same day keeps the existing branch', async () => {
  await run()
  await run()
  expect(branches.filter((b) => b.name === 'nightly-2026-11-15')).toHaveLength(1)
  expect(branches.filter((b) => b.name.startsWith('nightly-20'))).toHaveLength(3)
})

test('a failing export does not stop the branch, and the run reports the failure', async () => {
  failExport = true
  await expect(run()).rejects.toThrow(/1 part\(s\) failed/)
  expect((await adminClient().from('backups').select('id')).data).toEqual([])
  expect(branches.map((b) => b.name)).toContain('nightly-2026-11-15')
})

test('a failing Neon API does not stop the export, and the run reports the failure', async () => {
  failNeon = true
  await expect(run()).rejects.toThrow(/1 part\(s\) failed/)
  expect((await adminClient().from('backups').select('id')).data).toHaveLength(1)
})

test('returns at once when the backup and Neon secrets are missing', async () => {
  const { DATABASE_URL, AUTH_JWK } = workerEnv
  await run({ DATABASE_URL, AUTH_JWK })
  expect(neonCalls).toEqual([])
  expect((await adminClient().from('backups').select('id')).data).toEqual([])
})
