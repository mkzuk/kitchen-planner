import { json, type ConfiguredEnv } from '../env.ts'
import { mailConfigured, resetMail, sendMail } from '../mail.ts'
import type { Sql } from '../sql.ts'
import { MIN_PASSWORD_LENGTH } from './routes.ts'
import { hashToken, newSessionToken } from './session.ts'

export const RESET_MINUTES = 60
export const MAX_RESET_REQUESTS = 3

export type WaitUntil = (promise: Promise<unknown>) => void

export const RESET_REQUEST_SQL = `
with input as (select lower(trim($1::text)) as email),
purged as (delete from auth.password_resets where created_at <= now() - interval '${RESET_MINUTES} minutes'),
account as (
  select u.id, u.email from input i
  join auth.users u on lower(u.email) = i.email
  join public.profiles p on p.id = u.id
  where coalesce(u.banned_until <= now(), true) and p.is_active and p.deleted_at is null
),
recent as (
  select count(*) as n from auth.password_resets r join account a on r.user_id = a.id
  where r.created_at > now() - interval '${RESET_MINUTES} minutes'
),
created as (
  insert into auth.password_resets (token_hash, user_id, expires_at)
  select $2::text, a.id, now() + interval '${RESET_MINUTES} minutes' from account a, recent r where r.n < ${MAX_RESET_REQUESTS}
  returning user_id
)
select (select a.email from account a where exists (select from created)) as email,
  (select nullif(trim(company_name), '') from public.company_profile limit 1) as company_name`

export const RESET_SQL = `
with claimed as (
  update auth.password_resets r set used_at = now()
  from auth.users u
  where r.token_hash = $1 and r.used_at is null and r.expires_at > now() and u.id = r.user_id and coalesce(u.banned_until <= now(), true)
  returning r.user_id
),
changed as (
  update auth.users u set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 10)), updated_at = now()
  from claimed c where u.id = c.user_id
  returning u.id, lower(u.email) as email
),
ended as (delete from auth.sessions s using changed c where s.user_id = c.id),
unlocked as (delete from auth.sign_in_attempts a using changed c where a.email = c.email),
others as (
  update auth.password_resets r set used_at = now() from changed c
  where r.user_id = c.id and r.used_at is null and r.token_hash <> $1 and r.created_at > now() - interval '${RESET_MINUTES} minutes'
),
purged as (delete from auth.password_resets where created_at <= now() - interval '${RESET_MINUTES} minutes')
select exists (select from changed) as changed`

const ok = () => json({ ok: true })

export async function requestReset(
  request: Request,
  body: Record<string, unknown> | null,
  env: ConfiguredEnv,
  sql: Sql,
  fetchImpl: typeof fetch,
  waitUntil?: WaitUntil,
): Promise<Response> {
  if (!mailConfigured(env)) return json({ error: 'not_configured' }, 503)
  const email = body?.email
  if (typeof email !== 'string' || !email.trim()) return json({ error: 'invalid_request' }, 400)
  const token = newSessionToken()
  const [row] = await sql.query<{ email: string | null; company_name: string | null }>(RESET_REQUEST_SQL, [email, await hashToken(token)])
  if (!row?.email) return ok()

  const link = `${new URL(request.url).origin}/haslo/nowe?token=${token}`
  const sending = sendMail(env, resetMail(row.email, link, row.company_name), fetchImpl).catch((error: unknown) => {
    console.error('password reset mail failed:', error instanceof Error ? error.message : 'unknown error')
  })
  // Answering before the mail goes out keeps known and unknown e-mails equally fast.
  if (waitUntil) waitUntil(sending)
  else await sending
  return ok()
}

export async function resetPassword(body: Record<string, unknown> | null, sql: Sql): Promise<Response> {
  const { token, new_password: next } = body ?? {}
  if (typeof token !== 'string' || !token) return json({ error: 'invalid_token' }, 400)
  if (typeof next !== 'string' || next.length < MIN_PASSWORD_LENGTH) return json({ error: 'weak_password' }, 400)
  const [row] = await sql.query<{ changed: boolean }>(RESET_SQL, [await hashToken(token), next])
  return row?.changed ? ok() : json({ error: 'invalid_token' }, 400)
}
