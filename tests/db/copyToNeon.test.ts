import pg from 'pg'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { copyToNeon } from '../../scripts/copy-to-neon'
import { migrate } from '../../scripts/migrate'
import { createHandler } from '../../worker/index'
import { LOCAL_PLAIN_DB_URL, PLAIN_JWK } from './plainBackend'

const suffix = crypto.randomUUID().replaceAll('-', '')
const databases = { source: `copy_source_${suffix}`, target: `copy_target_${suffix}`, empty: `copy_empty_${suffix}` }
const urlOf = (database: string) => Object.assign(new URL(LOCAL_PLAIN_DB_URL), { pathname: `/${database}` }).href
const sourceUrl = urlOf(databases.source)
const targetUrl = urlOf(databases.target)
const PASSWORD = 'stare-haslo-1'
const ORIGIN = 'http://worker.local'

async function onDatabase<T>(url: string, work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  try {
    return await work(client)
  } finally {
    await client.end()
  }
}

const query = <R extends pg.QueryResultRow>(url: string, text: string, params: unknown[] = []) => onDatabase(url, async (c) => (await c.query<R>(text, params)).rows)
const copy = (options: Partial<Parameters<typeof copyToNeon>[0]> = {}) => copyToNeon({ from: sourceUrl, to: targetUrl, log: () => {}, ...options })

function signIn(email: string, password: string): Promise<Response> {
  const request = new Request(`${ORIGIN}/api/auth/sign-in`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ email, password }),
  })
  return createHandler()(request, { DATABASE_URL: targetUrl, AUTH_JWK: PLAIN_JWK })
}

const snapshot = (url: string) =>
  query(
    url,
    `select (select json_agg(u order by id)::text from (select id, email, encrypted_password, banned_until, created_at from auth.users) u) as users,
      (select json_agg(s order by id)::text from public.quote_saves s) as saves,
      (select json_agg(q)::text from public.quotes q) as quotes,
      (select json_agg(f)::text from public.furniture_settings f) as settings,
      (select json_agg(m order by m::text)::text from public.app_modules m) as modules`,
  )

describe('copy to Neon', () => {
  let manager = ''

  beforeAll(async () => {
    for (const database of Object.values(databases)) await onDatabase(LOCAL_PLAIN_DB_URL, (c) => c.query(`create database ${database}`))
    await migrate(sourceUrl)
    await migrate(targetUrl)

    await onDatabase(sourceUrl, async (c) => {
      const user = (email: string, banned = false) =>
        c.query<{ id: string }>(
          `insert into auth.users (email, encrypted_password, email_confirmed_at, banned_until, raw_user_meta_data, created_at)
           values ($1, extensions.crypt($2, extensions.gen_salt('bf', 10)), now(), $3, '{"name": "x"}', '2026-01-02T03:04:05Z') returning id`,
          [email, PASSWORD, banned ? 'infinity' : null],
        )
      manager = (await user('kierownik@test.local')).rows[0].id
      await user('zablokowany@test.local', true)
      await c.query("update public.profiles set rola = 'admin' where id = $1", [manager])
      const cabinet = (await c.query<{ id: string }>("insert into public.cabinets (name, cabinet_type, width_mm, depth_mm) values ('Dolna 60', 'lower', 600, 510) returning id")).rows[0].id
      const quote = (await c.query<{ id: string }>(
        "insert into public.quotes (name, created_by, coefficient, lower_height_mm, upper_height_mm, updated_at) values ('Kuchnia Nowak', $1, 2.4, 720, 720, '2026-02-03T04:05:06Z') returning id",
        [manager],
      )).rows[0].id
      await c.query('insert into public.quote_items (quote_id, position, cabinet_id) values ($1, 1, $2), ($1, 2, $2)', [quote, cabinet])
      for (let i = 0; i < 3; i++) await c.query("insert into public.quote_saves (quote_id, saved_by, saved_by_email) values ($1, $2, 'kierownik@test.local')", [quote, manager])
      await c.query('update public.furniture_settings set quote_coefficient = 3.1')
      await c.query('delete from public.app_modules where ctid = (select min(ctid) from public.app_modules)')
    })
  }, 300_000)

  afterAll(async () => {
    for (const database of Object.values(databases)) await onDatabase(LOCAL_PLAIN_DB_URL, (c) => c.query(`drop database if exists ${database} with (force)`))
  })

  test('refuses an unmigrated target and mismatched migration versions', async () => {
    await expect(copy({ to: urlOf(databases.empty) })).rejects.toThrow(/no supabase_migrations/)
    await query(targetUrl, "insert into supabase_migrations.schema_migrations (version, name) values ('99991231000000', 'later')")
    try {
      await expect(copy()).rejects.toThrow(/source \d{14}, target 99991231000000/)
    } finally {
      await query(targetUrl, "delete from supabase_migrations.schema_migrations where version = '99991231000000'")
    }
  })

  test('a dry run reports counts and writes nothing', async () => {
    const before = await snapshot(targetUrl)
    const { counts, copied } = await copy({ dryRun: true })
    expect(copied).toBe(false)
    expect(counts.find((c) => c.table === 'auth.users')).toEqual({ table: 'auth.users', source: 2, target: 0 })
    expect(await snapshot(targetUrl)).toEqual(before)
  })

  test('copies accounts and data so the target equals the source', { timeout: 60_000 }, async () => {
    const { counts, copied } = await copy()
    expect(copied).toBe(true)
    expect(counts.filter((c) => c.source !== c.target)).toEqual([])
    expect(await snapshot(targetUrl)).toEqual(await snapshot(sourceUrl))

    const next = await query<{ id: string }>(targetUrl, "insert into public.quote_saves (quote_id, saved_by_email) select quote_id, 'x' from public.quote_saves limit 1 returning id")
    expect(next[0].id).toBe('4')
    const disabled = await query(
      targetUrl,
      "select tgrelid::regclass::text, tgname from pg_trigger where not tgisinternal and tgenabled <> 'O' and (tgrelid = 'auth.users'::regclass or tgrelid::regclass::text not like '%.%')",
    )
    expect(disabled).toEqual([])
  })

  test('copied accounts sign in through the Worker with their old passwords', async () => {
    const response = await signIn('kierownik@test.local', PASSWORD)
    expect(response.status).toBe(200)
    expect((await response.json()).user).toEqual({ id: manager, email: 'kierownik@test.local' })
    expect((await signIn('zablokowany@test.local', PASSWORD)).status).toBe(403)
    await expect(copy({ force: true, check: { email: 'kierownik@test.local', password: 'zle-haslo' } })).rejects.toThrow(/does not match/)
  })

  test('needs --force on a target with accounts, then replaces its data', { timeout: 60_000 }, async () => {
    await query(targetUrl, "insert into public.clients (name) values ('Tylko w celu')")
    await expect(copy()).rejects.toThrow(/--force/)
    const { counts } = await copy({ force: true, check: { email: 'KIEROWNIK@test.local', password: PASSWORD } })
    expect(counts.filter((c) => c.source !== c.target)).toEqual([])
    expect(await query(targetUrl, "select 1 from public.clients where name = 'Tylko w celu'")).toEqual([])
    expect(await snapshot(targetUrl)).toEqual(await snapshot(sourceUrl))
  })
})
