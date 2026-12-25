import { AUDIENCE } from './auth/jwt.ts'
import { MIN_PASSWORD_LENGTH } from './auth/routes.ts'
import { hashToken, readSessionToken } from './auth/session.ts'
import { configured, json, notConfigured, type Env } from './env.ts'
import type { OpenSql, Row, Sql, Statement } from './sql.ts'

type Role = 'admin' | 'stolarz'
type ErrorCode =
  | 'not_authenticated'
  | 'forbidden'
  | 'self'
  | 'last_admin'
  | 'last_superuser'
  | 'email_exists'
  | 'weak_password'
  | 'has_data'
  | 'not_found'
  | 'not_in_trash'
  | 'invalid'

const ROLES: Role[] = ['admin', 'stolarz']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Sets the caller's claims for the rest of the transaction, so has_permission() sees them.
export const CALLER_SESSION_SQL = `
select u.id, set_config('request.jwt.claims', json_build_object('sub', u.id, 'email', u.email, 'role', 'authenticated', 'aud', '${AUDIENCE}')::text, true) as claims
from auth.sessions s join auth.users u on u.id = s.user_id
where s.token_hash = $1 and s.expires_at > now() and coalesce(u.banned_until <= now(), true)`

export const CALLER_SQL = `
select rola::text as rola, is_active and deleted_at is null as active, is_superuser,
  public.has_permission('carpenters.manage') as manages_carpenters
from public.profiles where id = auth.uid()`

export const TARGET_SQL = 'select id, rola::text as rola, is_active, deleted_at is not null as trashed, is_superuser from public.profiles where id = $1'

export const LIST_SQL = `
select coalesce(json_agg(json_build_object('id', id, 'email', email, 'is_active', is_active, 'created_at', created_at, 'is_superuser', is_superuser) order by email, id), '[]') as users
from public.profiles where rola::text = $1 and deleted_at is null and ($2 or not is_superuser)`

export const OTHER_ACTIVE_ADMIN_SQL =
  "select exists (select from public.profiles where rola = 'admin' and is_active and deleted_at is null and id <> $1) as found"
export const OTHER_SUPERUSER_SQL =
  'select exists (select from public.profiles where is_superuser and is_active and deleted_at is null and id <> $1) as found'
export const HAS_QUOTES_SQL = 'select exists (select from public.quotes where created_by = $1) as found'

export const CREATE_USER_SQL =
  "insert into auth.users (email, encrypted_password, email_confirmed_at) values ($1, extensions.crypt($2, extensions.gen_salt('bf', 10)), now())"
// The on_auth_user_created trigger has inserted the profile by now.
export const CREATE_PROFILE_SQL = 'update public.profiles p set rola = $2, is_active = true from auth.users u where u.email = $1 and p.id = u.id returning p.id'
export const SET_PASSWORD_SQL = "update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 10)), updated_at = now() where id = $1"
export const BAN_SQL = "update auth.users set banned_until = 'infinity', updated_at = now() where id = $1"
export const UNBAN_SQL = 'update auth.users set banned_until = null, updated_at = now() where id = $1'
export const END_SESSIONS_SQL = 'delete from auth.sessions where user_id = $1'
export const SET_ACTIVE_SQL = 'update public.profiles set is_active = $2 where id = $1'
export const TRASH_SQL = 'update public.profiles set deleted_at = now(), deleted_by = $2 where id = $1'
export const UNTRASH_SQL = 'update public.profiles set deleted_at = null, deleted_by = null where id = $1'
export const PURGE_SQL = 'delete from auth.users where id = $1'
export const SET_SUPERUSER_SQL = 'update public.profiles set is_superuser = $2 where id = $1'

class Refusal extends Error {
  readonly code: ErrorCode
  readonly status: number
  constructor(code: ErrorCode, status: number) {
    super(code)
    this.code = code
    this.status = status
  }
}

type Caller = { id: string; role: string | null; active: boolean; superuser: boolean; managesCarpenters: boolean }
type Target = { id: string; rola: Role; is_active: boolean; trashed: boolean; is_superuser: boolean }

const fail = (error: ErrorCode, status: number) => json({ error }, status)
const isRole = (value: unknown): value is Role => ROLES.includes(value as Role)
const pgCode = (error: unknown) => (error as { code?: unknown })?.code
const st = (text: string, ...params: unknown[]): Statement => ({ text, params })

async function caller(request: Request, sql: Sql): Promise<Caller | null> {
  const sid = readSessionToken(request)
  if (!sid) return null
  const [[session], [profile]] = await sql.transaction([st(CALLER_SESSION_SQL, await hashToken(sid)), st(CALLER_SQL)])
  if (!session) return null
  const role = typeof profile?.rola === 'string' ? profile.rola : null
  const active = profile?.active === true
  return {
    id: session.id as string,
    role,
    active,
    superuser: active && role === 'admin' && profile?.is_superuser === true,
    managesCarpenters: profile?.manages_carpenters === true,
  }
}

function canManage(me: Caller, role: Role) {
  if (!me.active) return false
  if (role === 'admin') return me.role === 'admin'
  return me.managesCarpenters
}

async function targetProfile(sql: Sql, userId: unknown, callerSuperuser: boolean): Promise<Target> {
  if (typeof userId !== 'string') throw new Refusal('invalid', 400)
  const [row] = UUID.test(userId) ? await sql.query(TARGET_SQL, [userId]) : []
  if (!row || !isRole(row.rola) || (row.is_superuser && !callerSuperuser)) throw new Refusal('not_found', 404)
  return row as Target
}

async function exists(sql: Sql, text: string, id: string) {
  const [row] = await sql.query<{ found: boolean }>(text, [id])
  return row?.found === true
}

async function ensureAnotherActiveAdmin(sql: Sql, target: Target) {
  if (target.rola !== 'admin' || !target.is_active) return
  if (!(await exists(sql, OTHER_ACTIVE_ADMIN_SQL, target.id))) throw new Refusal('last_admin', 409)
}

function checkPassword(password: unknown): string {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) throw new Refusal('weak_password', 400)
  return password
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json()
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

async function run(sql: Sql, me: Caller, body: Record<string, unknown>): Promise<Response> {
  switch (body.action) {
    case 'list': {
      if (!isRole(body.role)) return fail('invalid', 400)
      if (!canManage(me, body.role)) return fail('forbidden', 403)
      const [row] = await sql.query<{ users: Row[] }>(LIST_SQL, [body.role, me.superuser])
      return json({ users: row?.users ?? [] })
    }

    case 'create': {
      if (!isRole(body.role) || typeof body.email !== 'string' || !body.email.includes('@')) return fail('invalid', 400)
      if (!canManage(me, body.role)) return fail('forbidden', 403)
      const password = checkPassword(body.password)
      const email = body.email.trim().toLowerCase()
      try {
        const [, [profile]] = await sql.transaction([st(CREATE_USER_SQL, email, password), st(CREATE_PROFILE_SQL, email, body.role)])
        return json({ user: { id: profile.id, email } })
      } catch (error) {
        if (pgCode(error) === '23505') return fail('email_exists', 409)
        throw error
      }
    }

    case 'restore':
    case 'purge': {
      const target = await targetProfile(sql, body.user_id, me.superuser)
      if (me.role !== 'admin' || !me.active) return fail('forbidden', 403)
      if (!target.trashed) return fail('not_in_trash', 404)

      if (body.action === 'restore') {
        await sql.transaction([...(target.is_active ? [st(UNBAN_SQL, target.id)] : []), st(UNTRASH_SQL, target.id)])
        return json({ ok: true })
      }

      try {
        await sql.query(PURGE_SQL, [target.id])
      } catch (error) {
        if (pgCode(error) === '23503') return fail('has_data', 409)
        throw error
      }
      return json({ ok: true })
    }

    case 'set_active':
    case 'set_password':
    case 'delete': {
      const target = await targetProfile(sql, body.user_id, me.superuser)
      if (target.id === me.id) return fail('self', 409)
      if (!canManage(me, target.rola)) return fail('forbidden', 403)
      if (target.trashed) return fail('not_found', 404)

      if (body.action === 'set_password') {
        await sql.transaction([st(SET_PASSWORD_SQL, target.id, checkPassword(body.password)), st(END_SESSIONS_SQL, target.id)])
        return json({ ok: true })
      }

      if (body.action === 'set_active') {
        if (typeof body.active !== 'boolean') return fail('invalid', 400)
        if (!body.active) await ensureAnotherActiveAdmin(sql, target)
        const access = body.active ? [st(UNBAN_SQL, target.id)] : [st(BAN_SQL, target.id), st(END_SESSIONS_SQL, target.id)]
        await sql.transaction([...access, st(SET_ACTIVE_SQL, target.id, body.active)])
        return json({ ok: true })
      }

      await ensureAnotherActiveAdmin(sql, target)
      if (await exists(sql, HAS_QUOTES_SQL, target.id)) return fail('has_data', 409)
      await sql.transaction([st(BAN_SQL, target.id), st(END_SESSIONS_SQL, target.id), st(TRASH_SQL, target.id, me.id)])
      return json({ ok: true })
    }

    case 'set_superuser': {
      if (!me.superuser) return fail('forbidden', 403)
      if (typeof body.superuser !== 'boolean') return fail('invalid', 400)
      const target = await targetProfile(sql, body.user_id, me.superuser)
      if (target.rola !== 'admin' || target.trashed) return fail('invalid', 400)
      // Ahead of the self check so the sole superuser is told why.
      if (!body.superuser && !(await exists(sql, OTHER_SUPERUSER_SQL, target.id))) return fail('last_superuser', 409)
      if (target.id === me.id) return fail('self', 409)
      await sql.query(SET_SUPERUSER_SQL, [target.id, body.superuser])
      return json({ ok: true })
    }

    default:
      return fail('invalid', 400)
  }
}

export async function adminUsersRoute(request: Request, env: Env, openSql: OpenSql): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })
  if (!configured(env)) return notConfigured()
  const sql = openSql(env.DATABASE_URL)
  const me = await caller(request, sql)
  if (!me) return fail('not_authenticated', 401)
  const body = await readBody(request)
  if (!body) return fail('invalid', 400)
  try {
    return await run(sql, me, body)
  } catch (error) {
    if (error instanceof Refusal) return fail(error.code, error.status)
    throw error
  }
}
