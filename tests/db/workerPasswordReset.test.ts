import pg from 'pg'
import { afterAll, describe, expect, it } from 'vitest'
import { hashToken } from '../../worker/auth/session'
import { createHandler } from '../../worker/index'
import { WORKER_ORIGIN, PLAIN_DB_URL, workerEnv } from './plainBackend'

const RUN = Date.now()
const email = (name: string) => `reset-${name}-${RUN}@test.local`
const PASSWORD = 'stare-haslo-1'
const NEW_PASSWORD = 'nowe-haslo-1'
const env = { ...workerEnv, BREVO_API_KEY: 'test-key', MAIL_FROM: 'hasla@test.local' }

describe('worker password reset on Postgres', () => {
  const admin = new pg.Pool({ connectionString: PLAIN_DB_URL, max: 1 })
  const mails: { to: string; text: string }[] = []
  const brevo: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body))
    mails.push({ to: body.to[0].email, text: body.textContent })
    return Response.json({ messageId: `<${mails.length}@test>` }, { status: 201 })
  }
  const handle = createHandler(undefined, brevo)

  function call(path: string, body?: unknown, cookie?: string) {
    const headers = new Headers({ 'content-type': 'application/json', origin: WORKER_ORIGIN })
    if (cookie) headers.set('cookie', cookie)
    return handle(new Request(`${WORKER_ORIGIN}${path}`, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) }), env)
  }
  const signIn = (address: string, password: string) => call('/api/auth/sign-in', { email: address, password })
  const sid = (response: Response) => `sid=${/^sid=([^;]+)/.exec(response.headers.get('Set-Cookie') ?? '')?.[1] ?? ''}`
  const linkToken = (text: string) => new URL(/(http\S+)/.exec(text)![1]).searchParams.get('token')!

  async function createUser(name: string): Promise<string> {
    const { rows } = await admin.query<{ id: string }>(
      "insert into auth.users (email, encrypted_password) values ($1, extensions.crypt($2, extensions.gen_salt('bf', 10))) returning id",
      [email(name), PASSWORD],
    )
    return rows[0].id
  }

  afterAll(async () => {
    await admin.query('delete from auth.users where email like $1', [`reset-%-${RUN}@test.local`])
    await admin.query('delete from auth.sign_in_attempts where email like $1', [`reset-%-${RUN}@test.local`])
    await admin.end()
  })

  it('mails a link whose token sets a new password once and ends every session', async () => {
    const id = await createUser('flow')
    const here = sid(await signIn(email('flow'), PASSWORD))
    const elsewhere = sid(await signIn(email('flow'), PASSWORD))
    await signIn(email('flow'), 'zle-haslo')

    mails.length = 0
    const requested = await call('/api/auth/reset-request', { email: ` ${email('FLOW').toUpperCase()} ` })
    expect(requested.status).toBe(200)
    expect(mails).toHaveLength(1)
    expect(mails[0].to).toBe(email('flow'))
    expect(mails[0].text).toContain(`${WORKER_ORIGIN}/haslo/nowe?token=`)
    const token = linkToken(mails[0].text)

    const { rows } = await admin.query('select token_hash, expires_at, used_at from auth.password_resets where user_id = $1', [id])
    expect(rows).toEqual([{ token_hash: await hashToken(token), expires_at: expect.any(Date), used_at: null }])
    expect(Math.round((rows[0].expires_at.getTime() - Date.now()) / 60_000)).toBe(60)

    expect((await call('/api/auth/reset', { token, new_password: 'krotkie' })).status).toBe(400)
    expect((await call('/api/auth/reset', { token: `${token}x`, new_password: NEW_PASSWORD })).status).toBe(400)
    const done = await call('/api/auth/reset', { token, new_password: NEW_PASSWORD })
    expect(done.status).toBe(200)

    expect((await signIn(email('flow'), PASSWORD)).status).toBe(401)
    expect((await call('/api/auth/token', undefined, here)).status).toBe(401)
    expect((await call('/api/auth/token', undefined, elsewhere)).status).toBe(401)
    expect((await signIn(email('flow'), NEW_PASSWORD)).status).toBe(200)
    const { rows: hash } = await admin.query('select encrypted_password from auth.users where id = $1', [id])
    expect(hash[0].encrypted_password).toMatch(/^\$2a\$10\$/)

    const reused = await call('/api/auth/reset', { token, new_password: 'trzecie-haslo' })
    expect(reused.status).toBe(400)
    expect(await reused.json()).toEqual({ error: 'invalid_token' })
  })

  it('clears the sign-in lockout for the account', async () => {
    await createUser('locked')
    for (let i = 0; i < 10; i++) await signIn(email('locked'), 'zle-haslo')
    mails.length = 0
    await call('/api/auth/reset-request', { email: email('locked') })
    expect((await call('/api/auth/reset', { token: linkToken(mails[0].text), new_password: NEW_PASSWORD })).status).toBe(200)
    expect((await signIn(email('locked'), NEW_PASSWORD)).status).toBe(200)
  })

  it('answers 200 without a mail for unknown, inactive, trashed and banned accounts', async () => {
    const inactive = await createUser('inactive')
    const trashed = await createUser('trashed')
    const banned = await createUser('banned')
    await admin.query('update public.profiles set is_active = false where id = $1', [inactive])
    await admin.query('update public.profiles set deleted_at = now() where id = $1', [trashed])
    await admin.query("update auth.users set banned_until = 'infinity' where id = $1", [banned])

    mails.length = 0
    for (const name of ['nobody', 'inactive', 'trashed', 'banned']) {
      const response = await call('/api/auth/reset-request', { email: email(name) })
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ ok: true })
    }
    expect(mails).toHaveLength(0)
    expect((await admin.query('select 1 from auth.password_resets where user_id = any($1)', [[inactive, trashed, banned]])).rowCount).toBe(0)
  })

  it('sends at most 3 links per hour, and using one invalidates the others', async () => {
    const id = await createUser('limit')
    mails.length = 0
    for (let i = 0; i < 5; i++) expect((await call('/api/auth/reset-request', { email: email('limit') })).status).toBe(200)
    expect(mails).toHaveLength(3)

    expect((await call('/api/auth/reset', { token: linkToken(mails[0].text), new_password: NEW_PASSWORD })).status).toBe(200)
    expect((await call('/api/auth/reset', { token: linkToken(mails[2].text), new_password: 'trzecie-haslo' })).status).toBe(400)

    await admin.query("update auth.password_resets set created_at = created_at - interval '61 minutes', expires_at = expires_at - interval '61 minutes' where user_id = $1", [id])
    mails.length = 0
    await call('/api/auth/reset-request', { email: email('limit') })
    expect(mails).toHaveLength(1)
    expect((await admin.query('select 1 from auth.password_resets where user_id = $1', [id])).rowCount).toBe(1)
  })

  it('refuses an expired token', async () => {
    const id = await createUser('expired')
    mails.length = 0
    await call('/api/auth/reset-request', { email: email('expired') })
    await admin.query("update auth.password_resets set expires_at = now() - interval '1 second' where user_id = $1", [id])
    const response = await call('/api/auth/reset', { token: linkToken(mails[0].text), new_password: NEW_PASSWORD })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'invalid_token' })
    expect((await signIn(email('expired'), PASSWORD)).status).toBe(200)
  })
})
