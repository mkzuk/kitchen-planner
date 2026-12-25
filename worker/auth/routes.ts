import { configured, json, notConfigured, type ConfiguredEnv, type Env } from '../env.ts'
import type { OpenSql, Sql } from '../sql.ts'
import { jwks, userToken, type TokenUser } from './jwt.ts'
import { requestReset, resetPassword, type WaitUntil } from './reset.ts'
import { clearedCookie, hashToken, newSessionToken, readSessionToken, sessionCookie, SESSION_DAYS } from './session.ts'

export const MAX_FAILURES = 10
export const LOCK_MINUTES = 15
export const MIN_PASSWORD_LENGTH = 8
// Hash of a random string: unknown e-mails pay the same bcrypt cost as known ones.
const DUMMY_HASH = '$2a$10$iI2no8Je79S5NILfJMF5F.LNv6jsQNf9GcepDtbn7ltNGbIRo72Ri'

export const SIGN_IN_SQL = `
with input as (select lower(trim($1::text)) as email, $2::text as password),
recent as (
  select count(*) >= ${MAX_FAILURES} as locked from auth.sign_in_attempts a, input i
  where a.email = i.email and a.attempted_at > now() - interval '${LOCK_MINUTES} minutes'
),
candidate as (
  select u.id, u.email, r.locked, coalesce(u.banned_until > now(), false) as banned,
    case when r.locked then false
      else coalesce(extensions.crypt(i.password, coalesce(u.encrypted_password, $3::text)) = u.encrypted_password, false)
    end as ok
  from input i cross join recent r left join auth.users u on lower(u.email) = i.email
),
failed as (
  insert into auth.sign_in_attempts (email) select i.email from input i, candidate c where not c.ok and not c.locked
),
created as (
  insert into auth.sessions (token_hash, user_id, expires_at)
  select $4::text, c.id, now() + interval '${SESSION_DAYS} days' from candidate c where c.ok and not c.banned
  returning user_id
),
forgotten as (
  delete from auth.sign_in_attempts a using input i
  where a.email = i.email and (exists (select from created) or a.attempted_at <= now() - interval '${LOCK_MINUTES} minutes')
),
expired as (delete from auth.sessions x using created s where x.user_id = s.user_id and x.expires_at <= now()),
touched as (update auth.users u set last_sign_in_at = now() from created s where u.id = s.user_id)
select c.id, c.email, c.ok, c.banned, exists (select from created) as signed_in from candidate c`

export const TOKEN_SQL = `
update auth.sessions s set expires_at = now() + interval '${SESSION_DAYS} days', last_seen_at = now()
from auth.users u
where s.token_hash = $1 and s.expires_at > now() and u.id = s.user_id and coalesce(u.banned_until <= now(), true)
returning u.id, u.email`

export const SIGN_OUT_SQL = 'delete from auth.sessions where token_hash = $1'

export const PASSWORD_SQL = `
with current_session as (
  select s.user_id from auth.sessions s join auth.users u on u.id = s.user_id
  where s.token_hash = $1 and s.expires_at > now() and coalesce(u.banned_until <= now(), true)
),
changed as (
  update auth.users u set encrypted_password = extensions.crypt($3, extensions.gen_salt('bf', 10)), updated_at = now()
  from current_session s
  where u.id = s.user_id and extensions.crypt($2, u.encrypted_password) = u.encrypted_password
  returning u.id
),
ended as (delete from auth.sessions x using changed c where x.user_id = c.id and x.token_hash <> $1)
select exists (select from current_session) as has_session, exists (select from changed) as changed`

type SignInRow = { id: string | null; email: string | null; ok: boolean; banned: boolean; signed_in: boolean }

const issuer = (env: Env, request: Request) => env.AUTH_ISSUER ?? new URL(request.url).origin

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json()
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const invalidRequest = () => json({ error: 'invalid_request' }, 400)
const noSession = (request: Request) => json({ error: 'no_session' }, 401, { 'Set-Cookie': clearedCookie(request) })

async function tokenResponse(env: ConfiguredEnv, request: Request, user: TokenUser, cookie: string) {
  const token = await userToken(env.AUTH_JWK, issuer(env, request), user)
  return json({ ...token, user: { id: user.id, email: user.email } }, 200, { 'Set-Cookie': cookie })
}

async function signIn(request: Request, env: ConfiguredEnv, sql: Sql): Promise<Response> {
  const body = await readBody(request)
  const { email, password } = body ?? {}
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) return invalidRequest()
  const token = newSessionToken()
  const [row] = await sql.query<SignInRow>(SIGN_IN_SQL, [email, password, DUMMY_HASH, await hashToken(token)])
  if (row?.signed_in && row.id && row.email) return tokenResponse(env, request, { id: row.id, email: row.email }, sessionCookie(token, request))
  if (row?.ok && row.banned) return json({ error: 'banned' }, 403)
  return json({ error: 'invalid_credentials' }, 401)
}

async function token(request: Request, env: ConfiguredEnv, sql: Sql): Promise<Response> {
  const sid = readSessionToken(request)
  if (!sid) return noSession(request)
  const [user] = await sql.query<TokenUser>(TOKEN_SQL, [await hashToken(sid)])
  if (!user) return noSession(request)
  return tokenResponse(env, request, user, sessionCookie(sid, request))
}

async function signOut(request: Request, sql: Sql): Promise<Response> {
  const sid = readSessionToken(request)
  if (sid) await sql.query(SIGN_OUT_SQL, [await hashToken(sid)])
  return json({ ok: true }, 200, { 'Set-Cookie': clearedCookie(request) })
}

async function changePassword(request: Request, sql: Sql): Promise<Response> {
  const sid = readSessionToken(request)
  if (!sid) return noSession(request)
  const body = await readBody(request)
  const { current_password: current, new_password: next } = body ?? {}
  if (typeof current !== 'string' || typeof next !== 'string') return invalidRequest()
  if (next.length < MIN_PASSWORD_LENGTH) return json({ error: 'weak_password' }, 400)
  const [row] = await sql.query<{ has_session: boolean; changed: boolean }>(PASSWORD_SQL, [await hashToken(sid), current, next])
  if (!row?.has_session) return noSession(request)
  if (!row.changed) return json({ error: 'wrong_password' }, 400)
  return json({ ok: true })
}

const ROUTES: Record<string, string> = { 'sign-in': 'POST', token: 'GET', 'sign-out': 'POST', password: 'POST', jwks: 'GET', 'reset-request': 'POST', reset: 'POST' }

export async function authRoute(request: Request, env: Env, openSql: OpenSql, fetchImpl: typeof fetch, waitUntil?: WaitUntil): Promise<Response> {
  const name = new URL(request.url).pathname.slice('/api/auth/'.length)
  const method = Object.hasOwn(ROUTES, name) ? ROUTES[name] : undefined
  if (!method) return json({ error: 'not_found' }, 404)
  if (request.method !== method) return json({ error: 'method_not_allowed' }, 405, { Allow: method })
  if (name === 'jwks') {
    if (!env.AUTH_JWK) return notConfigured()
    return Response.json(jwks(env.AUTH_JWK), { headers: { 'Cache-Control': 'public, max-age=300' } })
  }
  if (!configured(env)) return notConfigured()
  const sql = openSql(env.DATABASE_URL)
  if (name === 'sign-in') return signIn(request, env, sql)
  if (name === 'token') return token(request, env, sql)
  if (name === 'sign-out') return signOut(request, sql)
  if (name === 'reset-request') return requestReset(request, await readBody(request), env, sql, fetchImpl, waitUntil)
  if (name === 'reset') return resetPassword(await readBody(request), sql)
  return changePassword(request, sql)
}
