// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { PASSWORD_SQL, SIGN_IN_SQL, SIGN_OUT_SQL, TOKEN_SQL } from '../../worker/auth/routes'
import { hashToken } from '../../worker/auth/session'
import type { Env } from '../../worker/env'
import { createHandler } from '../../worker/index'
import type { Row, Sql } from '../../worker/sql'
import { testJwk, verifyWithJwks } from './workerKey'

const ORIGIN = 'https://app.example'
const USER = { id: '6f1c7a52-0000-4000-8000-000000000001', email: 'jan@firma.pl' }

let env: Env
beforeAll(async () => {
  env = { DATABASE_URL: 'postgresql://worker_api@db.local/postgres', AUTH_JWK: await testJwk('k1') }
})

function fakeSql(rows: Row[] = []) {
  const query = vi.fn(async (_text: string, _params?: unknown[]) => rows)
  const sql = { query, transaction: vi.fn() } as unknown as Sql
  return { query, handle: createHandler(() => sql) }
}

function request(path: string, init: { method?: string; body?: unknown; cookie?: string; origin?: string | null; base?: string } = {}) {
  const base = init.base ?? ORIGIN
  const headers = new Headers({ 'Content-Type': 'application/json' })
  const method = init.method ?? 'GET'
  if (init.origin !== null && method !== 'GET') headers.set('Origin', init.origin ?? new URL(base).origin)
  if (init.cookie) headers.set('Cookie', init.cookie)
  return new Request(`${base}${path}`, { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) })
}

const signInRow = (fields: Partial<Record<'id' | 'email' | 'ok' | 'banned' | 'signed_in', unknown>>) => ({ id: null, email: null, ok: false, banned: false, signed_in: false, ...fields })
const signIn = (body: unknown = { email: USER.email, password: 'tajne-haslo' }) => request('/api/auth/sign-in', { method: 'POST', body })

describe('worker auth routes', () => {
  it('signs in, sets the session cookie and stores only its hash', async () => {
    const { query, handle } = fakeSql([signInRow({ ...USER, ok: true, signed_in: true })])
    const response = await handle(signIn(), env)

    expect(response.status).toBe(200)
    const cookie = response.headers.get('Set-Cookie') ?? ''
    expect(cookie).toMatch(/^sid=[\w-]{43}; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=2592000$/)
    const sid = /^sid=([^;]+)/.exec(cookie)![1]
    const [text, params] = query.mock.calls[0]
    expect(text).toBe(SIGN_IN_SQL)
    expect(params?.[0]).toBe(USER.email)
    expect(params?.[1]).toBe('tajne-haslo')
    expect(params?.[3]).toBe(await hashToken(sid))
    expect(params).not.toContain(sid)

    const body = await response.json()
    expect(body.user).toEqual(USER)
    const verified = await verifyWithJwks(body.jwt, (await (await handle(request('/api/auth/jwks'), env)).json()))
    expect(verified?.claims).toMatchObject({ sub: USER.id, email: USER.email, role: 'authenticated', aud: 'furniture-data', iss: ORIGIN, exp: body.expires_at })
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  it('drops Secure from the cookie on plain http', async () => {
    const { handle } = fakeSql([signInRow({ ...USER, ok: true, signed_in: true })])
    const response = await handle(request('/api/auth/sign-in', { method: 'POST', base: 'http://localhost:8787', body: { email: USER.email, password: 'x' } }), env)
    expect(response.headers.get('Set-Cookie')).toMatch(/^sid=[^;]+; HttpOnly; SameSite=Lax; Path=\/; Max-Age=2592000$/)
  })

  it('uses AUTH_ISSUER for iss when set', async () => {
    const { handle } = fakeSql([signInRow({ ...USER, ok: true, signed_in: true })])
    const { jwt } = await (await handle(signIn(), { ...env, AUTH_ISSUER: 'https://issuer.example' })).json()
    expect(JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).iss).toBe('https://issuer.example')
  })

  it('answers wrong password, unknown e-mail and locked e-mail identically', async () => {
    const outcomes = [signInRow({ ...USER }), signInRow({}), signInRow({ ...USER, banned: true })]
    const responses = await Promise.all(outcomes.map((row) => fakeSql([row]).handle(signIn(), env)))
    const seen = await Promise.all(responses.map(async (r) => ({ status: r.status, cookie: r.headers.get('Set-Cookie'), body: await r.text() })))
    for (const s of seen) expect(s).toEqual({ status: 401, cookie: null, body: '{"error":"invalid_credentials"}' })
  })

  it('reports a ban only when the password was right', async () => {
    const { handle } = fakeSql([signInRow({ ...USER, ok: true, banned: true })])
    const response = await handle(signIn(), env)
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'banned' })
    expect(response.headers.get('Set-Cookie')).toBeNull()
  })

  it('rejects malformed sign-in bodies without touching the database', async () => {
    const { query, handle } = fakeSql()
    for (const body of [{ email: USER.email }, { email: 1, password: 'x' }, 'text', null]) expect((await handle(signIn(body), env)).status).toBe(400)
    expect(query).not.toHaveBeenCalled()
  })

  it('issues a fresh token for a live session and slides the cookie', async () => {
    const { query, handle } = fakeSql([USER])
    const response = await handle(request('/api/auth/token', { cookie: 'theme=dark; sid=abc' }), env)
    expect(response.status).toBe(200)
    expect(query).toHaveBeenCalledWith(TOKEN_SQL, [await hashToken('abc')])
    expect(response.headers.get('Set-Cookie')).toMatch(/^sid=abc; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=2592000$/)
    const body = await response.json()
    expect(body.user).toEqual(USER)
    expect(body.expires_at - Math.floor(Date.now() / 1000)).toBeGreaterThan(890)
  })

  it('refuses a token for an unknown, expired or banned session and clears the cookie', async () => {
    const { handle } = fakeSql([])
    const response = await handle(request('/api/auth/token', { cookie: 'sid=abc' }), env)
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'no_session' })
    expect(response.headers.get('Set-Cookie')).toMatch(/^sid=; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=0$/)
    expect((await handle(request('/api/auth/token'), env)).status).toBe(401)
  })

  it('signs out by deleting the session hash and clearing the cookie', async () => {
    const { query, handle } = fakeSql()
    const response = await handle(request('/api/auth/sign-out', { method: 'POST', cookie: 'sid=abc' }), env)
    expect(response.status).toBe(200)
    expect(query).toHaveBeenCalledWith(SIGN_OUT_SQL, [await hashToken('abc')])
    expect(response.headers.get('Set-Cookie')).toContain('Max-Age=0')
  })

  it('changes the password with the current one and a new one of at least 8 characters', async () => {
    const changed = fakeSql([{ has_session: true, changed: true }])
    const ok = await changed.handle(request('/api/auth/password', { method: 'POST', cookie: 'sid=abc', body: { current_password: 'old', new_password: '12345678' } }), env)
    expect(ok.status).toBe(200)
    expect(changed.query).toHaveBeenCalledWith(PASSWORD_SQL, [await hashToken('abc'), 'old', '12345678'])

    const short = fakeSql()
    const weak = await short.handle(request('/api/auth/password', { method: 'POST', cookie: 'sid=abc', body: { current_password: 'old', new_password: '1234567' } }), env)
    expect(weak.status).toBe(400)
    expect(await weak.json()).toEqual({ error: 'weak_password' })
    expect(short.query).not.toHaveBeenCalled()

    const wrong = await fakeSql([{ has_session: true, changed: false }]).handle(request('/api/auth/password', { method: 'POST', cookie: 'sid=abc', body: { current_password: 'bad', new_password: '12345678' } }), env)
    expect(wrong.status).toBe(400)
    expect(await wrong.json()).toEqual({ error: 'wrong_password' })

    const signedOut = await fakeSql([{ has_session: false, changed: false }]).handle(request('/api/auth/password', { method: 'POST', cookie: 'sid=abc', body: { current_password: 'old', new_password: '12345678' } }), env)
    expect(signedOut.status).toBe(401)
    expect((await fakeSql().handle(request('/api/auth/password', { method: 'POST', body: { current_password: 'old', new_password: '12345678' } }), env)).status).toBe(401)
  })

  it('refuses non-GET requests without a same-origin Origin header', async () => {
    const { query, handle } = fakeSql()
    for (const origin of [null, 'https://evil.example', 'http://app.example']) {
      const response = await handle(request('/api/auth/sign-in', { method: 'POST', origin, body: { email: 'a', password: 'b' } }), env)
      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: 'forbidden_origin' })
    }
    expect((await handle(request('/api/auth/sign-out', { method: 'POST', origin: 'https://evil.example', cookie: 'sid=abc' }), env)).status).toBe(403)
    expect((await handle(request('/api/nothing-here', { method: 'DELETE', origin: 'https://evil.example' }), env)).status).toBe(403)
    expect(query).not.toHaveBeenCalled()
  })

  it('answers 503 not_configured while secrets are missing', async () => {
    const { query, handle } = fakeSql()
    for (const missing of [{}, { DATABASE_URL: env.DATABASE_URL }, { AUTH_JWK: env.AUTH_JWK }]) {
      const response = await handle(signIn(), missing)
      expect(response.status).toBe(503)
      expect(await response.json()).toEqual({ error: 'not_configured' })
      expect((await handle(request('/api/auth/token', { cookie: 'sid=abc' }), missing)).status).toBe(503)
    }
    expect((await handle(request('/api/auth/jwks'), {})).status).toBe(503)
    expect((await handle(request('/api/auth/jwks'), { AUTH_JWK: env.AUTH_JWK })).status).toBe(200)
    expect(query).not.toHaveBeenCalled()
  })

  it('serves the JWKS with a public cache header', async () => {
    const response = await fakeSql().handle(request('/api/auth/jwks'), env)
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=300')
    const { keys } = await response.json()
    expect(keys).toEqual([expect.objectContaining({ kid: 'k1', alg: 'ES256' })])
    expect(keys[0]).not.toHaveProperty('d')
  })

  it('returns 404 or 405 for unknown routes and wrong methods, and leaves non-/api paths alone', async () => {
    const { query, handle } = fakeSql()
    expect((await handle(request('/api/auth/service-token', { method: 'POST' }), env)).status).toBe(404)
    expect((await handle(request('/api/auth/constructor'), env)).status).toBe(404)
    expect((await handle(request('/api/other'), env)).status).toBe(404)
    expect((await handle(request('/api/auth/sign-in'), env)).status).toBe(405)
    for (const path of ['/', '/admin/login', '/assets/index.js', '/apix']) expect((await handle(request(path), env)).status).toBe(404)
    expect(query).not.toHaveBeenCalled()
  })

  it('answers 500 without details when the database fails', async () => {
    const sql = { query: vi.fn().mockRejectedValue(new Error('connection refused')), transaction: vi.fn() } as unknown as Sql
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await createHandler(() => sql)(signIn(), env)
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'internal' })
    errors.mockRestore()
  })
})
