import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { MIGRATIONS_DIR, migrate } from '../../scripts/migrate'
import { LOCAL_PLAIN_DB_URL } from './plainBackend'

const database = `migrate_test_${crypto.randomUUID().replaceAll('-', '')}`
const scratchUrl = Object.assign(new URL(LOCAL_PLAIN_DB_URL), { pathname: `/${database}` }).href
const lastVersion = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort().at(-1)!.split('_')[0]

async function onDatabase<T>(url: string, work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  try {
    return await work(client)
  } finally {
    await client.end()
  }
}

const versionCount = () => onDatabase(scratchUrl, async (c) => Number((await c.query('select count(*) from supabase_migrations.schema_migrations')).rows[0].count))

describe('migration runner', () => {
  beforeAll(() => onDatabase(LOCAL_PLAIN_DB_URL, (c) => c.query(`create database ${database}`)))
  afterAll(() => onDatabase(LOCAL_PLAIN_DB_URL, (c) => c.query(`drop database if exists ${database} with (force)`)))

  test('builds an empty database, then has nothing left to apply', { timeout: 120_000 }, async () => {
    const total = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).length
    expect(await migrate(scratchUrl)).toBe(total)
    expect(await versionCount()).toBe(total)
    expect(await migrate(scratchUrl)).toBe(0)
    const latest = await onDatabase(scratchUrl, async (c) => (await c.query('select public.latest_migration() as v')).rows[0].v)
    expect(latest).toBe(lastVersion)
  })

  test('re-applies the idempotent bootstrap files to an already built database', { timeout: 60_000 }, async () => {
    await onDatabase(scratchUrl, (c) => c.query('drop table auth.sessions, auth.sign_in_attempts'))
    expect(await migrate(scratchUrl)).toBe(0)
    const tables = await onDatabase(scratchUrl, async (c) => (await c.query("select to_regclass('auth.sessions')::text as s, to_regclass('auth.sign_in_attempts')::text as a")).rows[0])
    expect(tables).toEqual({ s: 'auth.sessions', a: 'auth.sign_in_attempts' })
    const grants = await onDatabase(scratchUrl, async (c) => (await c.query("select has_table_privilege('worker_api', 'auth.sessions', 'insert') as ok")).rows[0].ok)
    expect(grants).toBe(true)
  })

  test('rolls back a failing file and records nothing for it', { timeout: 60_000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'migrations-'))
    try {
      cpSync(MIGRATIONS_DIR, dir, { recursive: true })
      writeFileSync(join(dir, '99991231000000_broken.sql'), 'create table public.migrate_probe (id int);\nselect 1 / 0;\n')
      const before = await versionCount()
      await expect(migrate(scratchUrl, { migrationsDir: dir })).rejects.toThrow(/99991231000000_broken\.sql: division by zero/)
      expect(await versionCount()).toBe(before)
      const probe = await onDatabase(scratchUrl, async (c) => (await c.query("select to_regclass('public.migrate_probe') as t")).rows[0].t)
      expect(probe).toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
