import pg from 'pg'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { migrate } from '../../scripts/migrate'
import { restoreBackup, type BackupFile } from '../../scripts/restore-backup'
import { createHandler } from '../../worker/index'
import { LOCAL_PLAIN_DB_URL, LOCAL_PLAIN_REST_URL, PLAIN_JWK } from './plainBackend'

const suffix = crypto.randomUUID().replaceAll('-', '')
const databases = { source: `restore_source_${suffix}`, target: `restore_target_${suffix}` }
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
const exportBackup = async (url: string) => (await query<{ doc: BackupFile }>(url, 'select public.backup_export(null) as doc'))[0].doc

function signIn(email: string, password: string): Promise<Response> {
  const request = new Request(`${ORIGIN}/api/auth/sign-in`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ email, password }),
  })
  return createHandler()(request, { DATABASE_URL: targetUrl, AUTH_JWK: PLAIN_JWK })
}

describe('restore into a freshly migrated database', () => {
  const ids = { manager: '', carpenter: '', inactive: '' }
  let backup: BackupFile

  beforeAll(async () => {
    for (const database of Object.values(databases)) await onDatabase(LOCAL_PLAIN_DB_URL, (c) => c.query(`create database ${database}`))
    await migrate(sourceUrl)
    await migrate(targetUrl)

    await onDatabase(sourceUrl, async (c) => {
      const user = async (email: string) =>
        (await c.query<{ id: string }>(
          "insert into auth.users (email, encrypted_password, email_confirmed_at) values ($1, extensions.crypt($2, extensions.gen_salt('bf', 10)), now()) returning id",
          [email, PASSWORD],
        )).rows[0].id
      ids.manager = await user('kierownik@test.local')
      ids.carpenter = await user('stolarz@test.local')
      ids.inactive = await user('nieaktywny@test.local')
      await c.query("update public.profiles set rola = 'admin' where id = $1", [ids.manager])
      await c.query("update public.profiles set rola = 'stolarz', is_active = id <> $2 where id in ($1, $2)", [ids.carpenter, ids.inactive])
      const type = (await c.query<{ id: string }>("insert into public.accessory_types (name) values ('Zawias testowy') returning id")).rows[0].id
      await c.query("insert into public.accessories (name, price, type_id) values ('Zawias A', 12.5, $1)", [type])
      const cabinet = (await c.query<{ id: string }>("insert into public.cabinets (name, cabinet_type, width_mm, depth_mm) values ('Dolna 60', 'lower', 600, 510) returning id")).rows[0].id
      const quote = (await c.query<{ id: string }>("insert into public.quotes (name, created_by, coefficient, lower_height_mm, upper_height_mm) values ('Kuchnia', $1, 2.4, 720, 720) returning id", [ids.manager])).rows[0].id
      await c.query('insert into public.quote_items (quote_id, position, cabinet_id) values ($1, 1, $2), ($1, 2, $2)', [quote, cabinet])
      for (let i = 0; i < 3; i++) await c.query("insert into public.quote_saves (quote_id, saved_by, saved_by_email) values ($1, $2, 'kierownik@test.local')", [quote, ids.manager])
    })
    backup = await exportBackup(sourceUrl)

    // The manager's account was copied with its hash beforehand; the others are missing.
    const [manager] = await query(sourceUrl, 'select id, email, encrypted_password from auth.users where id = $1', [ids.manager])
    await query(targetUrl, 'insert into auth.users (id, email, encrypted_password, email_confirmed_at) values ($1, $2, $3, now())', [manager.id, manager.email, manager.encrypted_password])
  }, 300_000)

  afterAll(async () => {
    for (const database of Object.values(databases)) await onDatabase(LOCAL_PLAIN_DB_URL, (c) => c.query(`drop database if exists ${database} with (force)`))
  })

  test('loads identical rows, re-enables triggers, moves sequences and keeps existing password hashes', async () => {
    const result = await restoreBackup({ backup, dbUrl: targetUrl, dataApiUrl: LOCAL_PLAIN_REST_URL, force: true, confirm: async (ref) => ref, log: () => {} })

    expect(result.created.sort((a, b) => a.email.localeCompare(b.email))).toEqual([
      { id: ids.inactive, email: 'nieaktywny@test.local', active: false },
      { id: ids.carpenter, email: 'stolarz@test.local', active: true },
    ])
    expect((await exportBackup(targetUrl)).data).toEqual(backup.data)
    expect(await query(targetUrl, "select tgrelid::regclass::text as t, tgname from pg_trigger where not tgisinternal and tgenabled = 'D'")).toEqual([])

    const [save] = await query<{ id: string; max: string }>(
      targetUrl,
      `with s as (insert into public.quote_saves (quote_id, saved_by_email) select quote_id, 'x' from public.quote_saves limit 1 returning id)
       select s.id, (select max(id) from public.quote_saves where id <> s.id) as max from s`,
    )
    expect(Number(save.id)).toBe(Number(save.max) + 1)

    expect((await signIn('kierownik@test.local', PASSWORD)).status).toBe(200)
    expect((await signIn('stolarz@test.local', PASSWORD)).status).toBe(401)
    const users = await query<{ id: string; hash: string | null; banned: boolean }>(targetUrl, 'select id, encrypted_password as hash, banned_until is not null as banned from auth.users')
    expect(Object.fromEntries(users.map((u) => [u.id, { hash: u.hash !== null, banned: u.banned }]))).toEqual({
      [ids.manager]: { hash: true, banned: false },
      [ids.carpenter]: { hash: false, banned: false },
      [ids.inactive]: { hash: false, banned: true },
    })
  })
})
