import { createPrivateKey, createPublicKey, randomUUID, sign, verify, type JsonWebKey } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { createHandler } from '../../worker/index.ts'

export const LOCAL_PLAIN_REST_URL = 'http://127.0.0.1:55433'
export const LOCAL_PLAIN_DB_URL = 'postgresql://postgres:postgres@127.0.0.1:55432/postgres'
export const PLAIN_REST_URL = process.env.PLAIN_REST_URL ?? LOCAL_PLAIN_REST_URL
export const PLAIN_DB_URL = process.env.PLAIN_DB_URL ?? LOCAL_PLAIN_DB_URL
export const PLAIN_WORKER_DB_URL = process.env.PLAIN_WORKER_DB_URL ?? 'postgresql://worker_api:worker_api@127.0.0.1:55432/postgres'
// The public half of db/local/dev-jwk.json is PGRST_JWT_SECRET in docker-compose.yml.
export const PLAIN_JWK = process.env.PLAIN_JWK ?? readFileSync(new URL('../../db/local/dev-jwk.json', import.meta.url), 'utf8')
const jwk = JSON.parse(PLAIN_JWK) as JsonWebKey
const privateKey = createPrivateKey({ key: jwk, format: 'jwk' })
const publicKey = createPublicKey(privateKey)
const KEY_SECONDS = 86400
const AUDIENCE = 'furniture-data'

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

function signJwt(claims: Record<string, unknown>): string {
  const body = `${encode({ alg: 'ES256', typ: 'JWT', kid: jwk.kid })}.${encode({ exp: Math.floor(Date.now() / 1000) + KEY_SECONDS, ...claims, aud: AUDIENCE })}`
  return `${body}.${sign('sha256', Buffer.from(body), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
}

function verifyJwt(token: string): Record<string, unknown> | null {
  const [header, payload, sig] = token.split('.')
  if (!header || !payload || !sig) return null
  const valid = verify('sha256', Buffer.from(`${header}.${payload}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))
  return valid ? JSON.parse(Buffer.from(payload, 'base64url').toString()) : null
}

export const plainKeys = { anon: signJwt({ role: 'anon' }), service: signJwt({ role: 'service_role' }) }

let pool: pg.Pool | undefined
const sql = <R extends pg.QueryResultRow>(text: string, values: unknown[] = []) => {
  pool ??= new pg.Pool({ connectionString: PLAIN_DB_URL, max: 2, idleTimeoutMillis: 1000, allowExitOnIdle: true })
  return pool.query<R>(text, values)
}

type UserRow = {
  id: string
  email: string | null
  email_confirmed_at: Date | null
  banned_until: Date | null
  last_sign_in_at: Date | null
  raw_app_meta_data: object
  raw_user_meta_data: object
  created_at: Date
  updated_at: Date
}

const USER_COLUMNS = 'id, email, email_confirmed_at, banned_until, last_sign_in_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at'

const toUser = (row: UserRow) => ({
  id: row.id,
  aud: 'authenticated',
  role: 'authenticated',
  email: row.email,
  email_confirmed_at: row.email_confirmed_at,
  banned_until: row.banned_until,
  last_sign_in_at: row.last_sign_in_at,
  app_metadata: row.raw_app_meta_data,
  user_metadata: row.raw_user_meta_data,
  identities: [],
  created_at: row.created_at,
  updated_at: row.updated_at,
})

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

const authError = (status: number, error_code: string, msg: string) => json({ code: status, error_code, msg }, status)

const DURATION_UNITS: Record<string, number> = { h: 3600, m: 60, s: 1, ms: 0.001 }

function banUntil(duration: string): Date | null {
  if (duration === 'none') return null
  let seconds = 0
  for (const [, amount, unit] of duration.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) seconds += Number(amount) * DURATION_UNITS[unit]
  return new Date(Date.now() + seconds * 1000)
}

async function findUser(id: string) {
  const { rows } = await sql<UserRow>(`select ${USER_COLUMNS} from auth.users where id = $1`, [id])
  return rows[0]
}

const notFound = () => authError(404, 'user_not_found', 'User not found')

type AdminUserBody = { email?: string; password?: string; email_confirm?: boolean; user_metadata?: object; ban_duration?: string }

async function adminUsers(request: Request, id: string | undefined): Promise<Response> {
  const body = (request.method === 'POST' || request.method === 'PUT' ? await request.json() : {}) as AdminUserBody
  if (!id && request.method === 'POST') {
    try {
      const { rows } = await sql<UserRow>(
        `insert into auth.users (email, encrypted_password, email_confirmed_at, raw_user_meta_data)
         values (lower($1), extensions.crypt($2, extensions.gen_salt('bf', 4)), case when $3 then now() end, $4)
         returning ${USER_COLUMNS}`,
        [body.email, body.password ?? null, body.email_confirm === true, body.user_metadata ?? {}],
      )
      return json(toUser(rows[0]))
    } catch (error) {
      if ((error as { code?: string }).code === '23505') return authError(422, 'email_exists', 'A user with this email address has already been registered')
      throw error
    }
  }
  if (!id && request.method === 'GET') {
    const params = new URL(request.url).searchParams
    const perPage = Number(params.get('per_page') || 50)
    const page = Number(params.get('page') || 1)
    const { rows } = await sql<UserRow>(`select ${USER_COLUMNS} from auth.users order by created_at, id limit $1 offset $2`, [perPage, (page - 1) * perPage])
    const total = await sql<{ count: string }>('select count(*) from auth.users')
    return json({ users: rows.map(toUser), aud: 'authenticated' }, 200, { 'x-total-count': total.rows[0].count })
  }
  if (id && request.method === 'GET') {
    const user = await findUser(id)
    return user ? json(toUser(user)) : notFound()
  }
  if (id && request.method === 'PUT') {
    if (!(await findUser(id))) return notFound()
    if (body.password !== undefined) await sql(`update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 4)), updated_at = now() where id = $1`, [id, body.password])
    if (body.ban_duration !== undefined) await sql('update auth.users set banned_until = $2, updated_at = now() where id = $1', [id, banUntil(body.ban_duration)])
    if (body.email !== undefined) await sql('update auth.users set email = lower($2), updated_at = now() where id = $1', [id, body.email])
    if (body.user_metadata !== undefined) await sql('update auth.users set raw_user_meta_data = $2, updated_at = now() where id = $1', [id, body.user_metadata])
    return json(toUser((await findUser(id))!))
  }
  if (id && request.method === 'DELETE') {
    const { rows } = await sql<UserRow>(`delete from auth.users where id = $1 returning ${USER_COLUMNS}`, [id])
    return rows[0] ? json(toUser(rows[0])) : notFound()
  }
  return authError(405, 'method_not_allowed', `${request.method} not supported by the plain auth stub`)
}

// The storage service of docker-compose.yml unless PLAIN_STORAGE_* point elsewhere.
export const PLAIN_STORAGE = {
  STORAGE_ENDPOINT: process.env.PLAIN_STORAGE_ENDPOINT ?? 'http://127.0.0.1:55439',
  STORAGE_BUCKET: process.env.PLAIN_STORAGE_BUCKET ?? 'backups',
  STORAGE_KEY_ID: process.env.PLAIN_STORAGE_KEY_ID ?? 'furniture-local',
  STORAGE_SECRET: process.env.PLAIN_STORAGE_SECRET ?? 'furniture-local-secret',
}

export const WORKER_ORIGIN = 'http://worker.local'
export const workerEnv = { DATABASE_URL: PLAIN_WORKER_DB_URL, AUTH_JWK: PLAIN_JWK, DATA_API_URL: PLAIN_REST_URL, ...PLAIN_STORAGE }
const worker = createHandler()

export function callWorker(path: string, { method = 'GET', body, cookie }: { method?: string; body?: unknown; cookie?: string } = {}): Promise<Response> {
  const headers = new Headers({ 'content-type': 'application/json', origin: WORKER_ORIGIN })
  if (cookie) headers.set('cookie', cookie)
  return worker(new Request(`${WORKER_ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), workerEnv)
}

// The Worker's session cookie, by GoTrue access and refresh token.
const cookies = new Map<string, string>()
const sessionCookie = (response: Response) => response.headers.get('set-cookie')?.split(';')[0] ?? ''
export const workerCookie = (accessToken: string | undefined) => (accessToken ? cookies.get(accessToken) : undefined)

async function workerSession(response: Response, cookie: string): Promise<Response> {
  const { jwt, expires_at, user } = (await response.json()) as { jwt: string; expires_at: number; user: { id: string } }
  const refresh_token = randomUUID()
  cookies.set(jwt, cookie)
  cookies.set(refresh_token, cookie)
  const expires_in = expires_at - Math.floor(Date.now() / 1000)
  return json({ access_token: jwt, token_type: 'bearer', expires_in, expires_at, refresh_token, user: toUser((await findUser(user.id))!) })
}

async function signInWithPassword(request: Request): Promise<Response> {
  const response = await callWorker('/api/auth/sign-in', { method: 'POST', body: await request.json() })
  if (response.status === 403) return authError(400, 'user_banned', 'User is banned')
  if (response.status !== 200) return authError(400, 'invalid_credentials', 'Invalid login credentials')
  return workerSession(response, sessionCookie(response))
}

async function refresh(request: Request): Promise<Response> {
  const { refresh_token } = (await request.json()) as { refresh_token: string }
  const cookie = cookies.get(refresh_token)
  const response = cookie ? await callWorker('/api/auth/token', { cookie }) : undefined
  if (!cookie || response?.status !== 200) return authError(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found')
  return workerSession(response, cookie)
}

async function logout(token: string): Promise<Response> {
  const cookie = cookies.get(token)
  if (cookie) await callWorker('/api/auth/sign-out', { method: 'POST', cookie })
  return new Response(null, { status: 204 })
}

async function auth(request: Request, path: string): Promise<Response> {
  const claims = verifyJwt(request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '')
  const admin = path.match(/^\/admin\/users(?:\/([^/]+))?$/)
  if (admin) return claims?.role === 'service_role' ? adminUsers(request, admin[1]) : authError(403, 'not_admin', 'User not allowed')
  const grant = new URL(request.url).searchParams.get('grant_type')
  if (path === '/token' && grant === 'password') return signInWithPassword(request)
  if (path === '/token' && grant === 'refresh_token') return refresh(request)
  if (path === '/user' && request.method === 'GET') {
    const user = typeof claims?.sub === 'string' ? await findUser(claims.sub) : undefined
    return user ? json(toUser(user)) : authError(403, 'bad_jwt', 'invalid JWT')
  }
  if (path === '/logout') return logout(request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '')
  return authError(404, 'not_found', `${request.method} /auth/v1${path} is not supported by the plain auth stub`)
}

// Stands in for the Supabase gateway: /rest/v1 goes to PostgREST, /auth/v1 to a GoTrue subset (sign-in via the Worker, admin API in SQL).
export const plainFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  const [, service, rest] = url.pathname.match(/^\/(rest|auth)\/v1(\/.*)?$/) ?? []
  if (service === 'auth') return auth(request, rest ?? '/')
  if (service !== 'rest') return fetch(request)
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer()
  return fetch(`${PLAIN_REST_URL}${rest ?? '/'}${url.search}`, { method: request.method, headers: request.headers, body, signal: request.signal })
}
