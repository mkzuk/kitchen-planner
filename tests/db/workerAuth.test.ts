import pg from 'pg'
import { afterAll, describe, expect, it } from 'vitest'
import { MAX_FAILURES } from '../../worker/auth/routes'
import { hashToken } from '../../worker/auth/session'
import { createHandler } from '../../worker/index'
import { openSql } from '../../worker/sql'
import { verifyWithJwks } from '../unit/workerKey'
import { callWorker, PLAIN_DB_URL, PLAIN_REST_URL, WORKER_ORIGIN, workerEnv } from './plainBackend'

const RUN = Date.now()
const email = (name: string) => `worker-${name}-${RUN}@test.local`
const PASSWORD = 'stare-haslo-1'

describe('worker auth on Postgres', () => {
  const admin = new pg.Pool({ connectionString: PLAIN_DB_URL, max: 1 })

  async function createUser(name: string, password = PASSWORD): Promise<string> {
    const { rows } = await admin.query<{ id: string }>(
      "insert into auth.users (email, encrypted_password) values ($1, extensions.crypt($2, extensions.gen_salt('bf', 10))) returning id",
      [email(name), password],
    )
    return rows[0].id
  }

  const call = (path: string, method = 'GET', body?: unknown, cookie?: string) => callWorker(path, { method, body, cookie })
  const signIn = (address: string, password: string) => call('/api/auth/sign-in', 'POST', { email: address, password })
  const sid = (response: Response) => /^sid=([^;]+)/.exec(response.headers.get('Set-Cookie') ?? '')?.[1] ?? ''

  afterAll(async () => {
    await admin.query('delete from auth.users where email like $1', [`worker-%-${RUN}@test.local`])
    await admin.query('delete from auth.sign_in_attempts where email like $1', [`worker-%-${RUN}@test.local`])
    await admin.end()
  })

  it('signs in with a bcrypt $2a$10$ hash and stores only the session hash', async () => {
    const id = await createUser('ok')
    const { rows: hash } = await admin.query('select encrypted_password from auth.users where id = $1', [id])
    expect(hash[0].encrypted_password).toMatch(/^\$2a\$10\$/)

    const response = await signIn(email('OK').toUpperCase(), PASSWORD)
    expect(response.status).toBe(200)
    expect(response.headers.get('Set-Cookie')).toMatch(/^sid=[^;]+; HttpOnly; SameSite=Lax; Path=\/; Max-Age=2592000$/)
    expect((await response.json()).user).toEqual({ id, email: email('ok') })

    const { rows } = await admin.query('select token_hash, expires_at, u.last_sign_in_at from auth.sessions s join auth.users u on u.id = s.user_id where user_id = $1', [id])
    expect(rows).toHaveLength(1)
    expect(rows[0].token_hash).toBe(await hashToken(sid(response)))
    expect(rows[0].expires_at.getTime() - Date.now()).toBeGreaterThan(29 * 86400_000)
    expect(rows[0].last_sign_in_at).not.toBeNull()
  })

  it('answers wrong password, unknown e-mail and locked e-mail identically, and locks after repeated failures', async () => {
    const id = await createUser('locked')
    const wrong = await signIn(email('locked'), 'zle-haslo')
    const unknown = await signIn(email('nobody'), 'zle-haslo')
    for (let i = 1; i < MAX_FAILURES; i++) await signIn(email('locked'), 'zle-haslo')
    const locked = await signIn(email('locked'), PASSWORD)

    const seen = await Promise.all([wrong, unknown, locked].map(async (r) => ({ status: r.status, body: await r.text(), cookie: r.headers.get('Set-Cookie') })))
    for (const s of seen) expect(s).toEqual({ status: 401, body: '{"error":"invalid_credentials"}', cookie: null })
    expect((await admin.query('select 1 from auth.sessions where user_id = $1', [id])).rowCount).toBe(0)

    await admin.query("update auth.sign_in_attempts set attempted_at = now() - interval '16 minutes' where email = $1", [email('locked')])
    expect((await signIn(email('locked'), PASSWORD)).status).toBe(200)
    expect((await admin.query('select 1 from auth.sign_in_attempts where email = $1', [email('locked')])).rowCount).toBe(0)
  })

  it('reports a ban only for the right password and refuses the next token', async () => {
    const id = await createUser('banned')
    const cookie = `sid=${sid(await signIn(email('banned'), PASSWORD))}`
    expect((await call('/api/auth/token', 'GET', undefined, cookie)).status).toBe(200)

    await admin.query("update auth.users set banned_until = 'infinity' where id = $1", [id])
    expect((await call('/api/auth/token', 'GET', undefined, cookie)).status).toBe(401)
    const right = await signIn(email('banned'), PASSWORD)
    expect(right.status).toBe(403)
    expect(await right.json()).toEqual({ error: 'banned' })
    expect((await signIn(email('banned'), 'zle-haslo')).status).toBe(401)
  })

  it('issues tokens for a live session until sign-out', async () => {
    await createUser('out')
    const cookie = `sid=${sid(await signIn(email('out'), PASSWORD))}`
    const token = await call('/api/auth/token', 'GET', undefined, cookie)
    expect(token.status).toBe(200)
    expect((await token.json()).user.email).toBe(email('out'))

    expect((await call('/api/auth/sign-out', 'POST', undefined, cookie)).status).toBe(200)
    expect((await call('/api/auth/token', 'GET', undefined, cookie)).status).toBe(401)
  })

  it('changes the password and ends the other sessions only', async () => {
    await createUser('password')
    const here = `sid=${sid(await signIn(email('password'), PASSWORD))}`
    const elsewhere = `sid=${sid(await signIn(email('password'), PASSWORD))}`

    const wrong = await call('/api/auth/password', 'POST', { current_password: 'zle-haslo', new_password: 'nowe-haslo-1' }, here)
    expect(wrong.status).toBe(400)
    const changed = await call('/api/auth/password', 'POST', { current_password: PASSWORD, new_password: 'nowe-haslo-1' }, here)
    expect(changed.status).toBe(200)

    expect((await call('/api/auth/token', 'GET', undefined, here)).status).toBe(200)
    expect((await call('/api/auth/token', 'GET', undefined, elsewhere)).status).toBe(401)
    expect((await signIn(email('password'), PASSWORD)).status).toBe(401)
    expect((await signIn(email('password'), 'nowe-haslo-1')).status).toBe(200)
    const { rows } = await admin.query('select encrypted_password from auth.users where email = $1', [email('password')])
    expect(rows[0].encrypted_password).toMatch(/^\$2a\$10\$/)
  })

  it('signs tokens that verify against /jwks and that PostgREST accepts for the caller only', async () => {
    const id = await createUser('rest')
    const { jwt } = await (await signIn(email('rest'), PASSWORD)).json()
    const verified = await verifyWithJwks(jwt, await (await call('/api/auth/jwks')).json())
    expect(verified?.claims).toMatchObject({ sub: id, email: email('rest'), role: 'authenticated', aud: 'furniture-data', iss: WORKER_ORIGIN })

    const response = await fetch(`${PLAIN_REST_URL}/profiles?select=id,email`, { headers: { Authorization: `Bearer ${jwt}` } })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([{ id, email: email('rest') }])
  })

  it('refuses a foreign Origin and answers 503 without secrets', async () => {
    await createUser('guarded')
    const handle = createHandler()
    const foreign = new Request(`${WORKER_ORIGIN}/api/auth/sign-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ email: email('guarded'), password: PASSWORD }),
    })
    expect((await handle(foreign, workerEnv)).status).toBe(403)
    expect((await admin.query('select 1 from auth.sign_in_attempts where email = $1', [email('guarded')])).rowCount).toBe(0)

    for (const env of [{}, { DATABASE_URL: workerEnv.DATABASE_URL }, { AUTH_JWK: workerEnv.AUTH_JWK }]) {
      const request = new Request(`${WORKER_ORIGIN}/api/auth/sign-in`, { method: 'POST', headers: { Origin: WORKER_ORIGIN }, body: JSON.stringify({ email: email('guarded'), password: PASSWORD }) })
      const response = await handle(request, env)
      expect(response.status).toBe(503)
      expect(await response.json()).toEqual({ error: 'not_configured' })
    }
  })

  it('connects as worker_api, which cannot change the schema', async () => {
    const sql = openSql(workerEnv.DATABASE_URL)
    expect(await sql.query('select current_user as who')).toEqual([{ who: 'worker_api' }])
    await expect(sql.query('create table public.worker_api_probe (id int)')).rejects.toThrow(/permission denied/)
  })
})
