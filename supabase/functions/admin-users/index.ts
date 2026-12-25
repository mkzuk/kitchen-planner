import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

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

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const MIN_PASSWORD = 8
const BAN_FOREVER = '876000h'
const ROLES: Role[] = ['admin', 'stolarz']
// PostgREST caps a response at max_rows.
const PAGE = 1000

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const fail = (error: ErrorCode, status: number) => json({ error }, status)

class Refusal extends Error {
  constructor(readonly code: ErrorCode, readonly status: number) {
    super(code)
  }
}

const isRole = (value: unknown): value is Role => ROLES.includes(value as Role)

async function canManage(caller: SupabaseClient, callerRole: string | null, callerActive: boolean, role: Role) {
  if (!callerActive) return false
  if (role === 'admin') return callerRole === 'admin'
  const { data } = await caller.rpc('has_permission', { p: 'carpenters.manage' })
  return data === true
}

type Target = { id: string; rola: Role; is_active: boolean; deleted_at: string | null; is_superuser: boolean }

async function targetProfile(service: SupabaseClient, userId: unknown, callerSuperuser: boolean) {
  if (typeof userId !== 'string') throw new Refusal('invalid', 400)
  const { data } = await service
    .from('profiles')
    .select('id, rola, is_active, deleted_at, is_superuser')
    .eq('id', userId)
    .maybeSingle()
  if (!data || !isRole(data.rola) || (data.is_superuser && !callerSuperuser)) throw new Refusal('not_found', 404)
  return data as Target
}

async function ensureAnotherSuperuser(service: SupabaseClient, target: Target) {
  const { count } = await service
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('is_superuser', true)
    .eq('is_active', true)
    .is('deleted_at', null)
    .neq('id', target.id)
  if (!count) throw new Refusal('last_superuser', 409)
}

async function ensureAnotherActiveAdmin(service: SupabaseClient, target: Target) {
  if (target.rola !== 'admin' || !target.is_active) return
  const { count } = await service
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('rola', 'admin')
    .eq('is_active', true)
    .is('deleted_at', null)
    .neq('id', target.id)
  if (!count) throw new Refusal('last_admin', 409)
}

function checkPassword(password: unknown): string {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) throw new Refusal('weak_password', 400)
  return password
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  const url = Deno.env.get('SUPABASE_URL')!
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  })
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  const { data: auth } = await caller.auth.getUser()
  if (!auth.user) return fail('not_authenticated', 401)
  const { data: me } = await service
    .from('profiles')
    .select('rola, is_active, deleted_at, is_superuser')
    .eq('id', auth.user.id)
    .maybeSingle()
  const myRole = me?.rola ?? null
  const myActive = me?.is_active === true && me.deleted_at === null
  const iAmSuperuser = myActive && myRole === 'admin' && me?.is_superuser === true

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return fail('invalid', 400)
  }

  try {
    switch (body.action) {
      case 'list': {
        if (!isRole(body.role)) return fail('invalid', 400)
        if (!(await canManage(caller, myRole, myActive, body.role))) return fail('forbidden', 403)
        const role = body.role
        const users = []
        for (let from = 0; ; from += PAGE) {
          let query = service
            .from('profiles')
            .select('id, email, is_active, created_at, is_superuser')
            .eq('rola', role)
            .is('deleted_at', null)
          if (!iAmSuperuser) query = query.eq('is_superuser', false)
          const { data, error } = await query.order('email').order('id').range(from, from + PAGE - 1)
          if (error) throw error
          users.push(...data)
          if (data.length < PAGE) break
        }
        return json({ users })
      }

      case 'create': {
        if (!isRole(body.role) || typeof body.email !== 'string' || !body.email.includes('@')) return fail('invalid', 400)
        if (!(await canManage(caller, myRole, myActive, body.role))) return fail('forbidden', 403)
        const password = checkPassword(body.password)
        const email = body.email.trim().toLowerCase()
        const created = await service.auth.admin.createUser({ email, password, email_confirm: true })
        if (created.error) {
          if (created.error.status === 422 || /already/i.test(created.error.message)) return fail('email_exists', 409)
          throw created.error
        }
        const userId = created.data.user.id
        const { error } = await service.from('profiles').update({ rola: body.role, is_active: true }).eq('id', userId)
        if (error) {
          await service.auth.admin.deleteUser(userId)
          throw error
        }
        return json({ user: { id: userId, email } })
      }

      case 'restore':
      case 'purge': {
        const target = await targetProfile(service, body.user_id, iAmSuperuser)
        if (myRole !== 'admin' || !myActive) return fail('forbidden', 403)
        if (target.deleted_at === null) return fail('not_in_trash', 404)

        if (body.action === 'restore') {
          if (target.is_active) {
            const unbanned = await service.auth.admin.updateUserById(target.id, { ban_duration: 'none' })
            if (unbanned.error) throw unbanned.error
          }
          const { error } = await service.from('profiles').update({ deleted_at: null, deleted_by: null }).eq('id', target.id)
          if (error) throw error
          return json({ ok: true })
        }

        const removed = await service.auth.admin.deleteUser(target.id)
        if (removed.error) {
          if (/foreign key|violates|database error/i.test(removed.error.message)) return fail('has_data', 409)
          throw removed.error
        }
        return json({ ok: true })
      }

      case 'set_active':
      case 'set_password':
      case 'delete': {
        const target = await targetProfile(service, body.user_id, iAmSuperuser)
        if (target.id === auth.user.id) return fail('self', 409)
        if (!(await canManage(caller, myRole, myActive, target.rola))) return fail('forbidden', 403)
        if (target.deleted_at !== null) return fail('not_found', 404)

        if (body.action === 'set_password') {
          const { error } = await service.auth.admin.updateUserById(target.id, { password: checkPassword(body.password) })
          if (error) throw error
          return json({ ok: true })
        }

        if (body.action === 'set_active') {
          if (typeof body.active !== 'boolean') return fail('invalid', 400)
          if (!body.active) await ensureAnotherActiveAdmin(service, target)
          const banned = await service.auth.admin.updateUserById(target.id, { ban_duration: body.active ? 'none' : BAN_FOREVER })
          if (banned.error) throw banned.error
          const { error } = await service.from('profiles').update({ is_active: body.active }).eq('id', target.id)
          if (error) throw error
          return json({ ok: true })
        }

        await ensureAnotherActiveAdmin(service, target)
        const { count, error: quotesError } = await service
          .from('quotes')
          .select('id', { count: 'exact', head: true })
          .eq('created_by', target.id)
        if (quotesError) throw quotesError
        if (count) return fail('has_data', 409)
        const banned = await service.auth.admin.updateUserById(target.id, { ban_duration: BAN_FOREVER })
        if (banned.error) throw banned.error
        const { error } = await service
          .from('profiles')
          .update({ deleted_at: new Date().toISOString(), deleted_by: auth.user.id })
          .eq('id', target.id)
        if (error) throw error
        return json({ ok: true })
      }

      case 'set_superuser': {
        if (!iAmSuperuser) return fail('forbidden', 403)
        if (typeof body.superuser !== 'boolean') return fail('invalid', 400)
        const target = await targetProfile(service, body.user_id, iAmSuperuser)
        if (target.rola !== 'admin' || target.deleted_at !== null) return fail('invalid', 400)
        // Ahead of the self check so the sole superuser is told why.
        if (!body.superuser) await ensureAnotherSuperuser(service, target)
        if (target.id === auth.user.id) return fail('self', 409)
        const { error } = await service.from('profiles').update({ is_superuser: body.superuser }).eq('id', target.id)
        if (error) throw error
        return json({ ok: true })
      }

      default:
        return fail('invalid', 400)
    }
  } catch (error) {
    if (error instanceof Refusal) return fail(error.code, error.status)
    console.error(error)
    return json({ error: 'internal' }, 500)
  }
})
