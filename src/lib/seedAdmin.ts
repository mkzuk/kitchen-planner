import type { SupabaseClient } from '@supabase/supabase-js'

const PAGE_SIZE = 1000

export type DataClient = Pick<SupabaseClient, 'from' | 'rpc'>

export interface AccountAdmin {
  findIdByEmail(email: string): Promise<string | null>
  create(email: string, password: string): Promise<string>
  unban(id: string): Promise<void>
}

export type SeedTarget = { db: DataClient; accounts: AccountAdmin }

export type SqlClient = { query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> }

export function supabaseAccounts(client: SupabaseClient): AccountAdmin {
  return {
    async findIdByEmail(email) {
      const wanted = email.toLowerCase()
      for (let page = 1; ; page++) {
        const { data, error } = await client.auth.admin.listUsers({ page, perPage: PAGE_SIZE })
        if (error) throw error
        const match = data.users.find((u) => u.email?.toLowerCase() === wanted)
        if (match) return match.id
        if (data.users.length < PAGE_SIZE) return null
      }
    },
    async create(email, password) {
      const { data, error } = await client.auth.admin.createUser({ email, password, email_confirm: true })
      if (error) throw error
      return data.user.id
    },
    async unban(id) {
      const { error } = await client.auth.admin.updateUserById(id, { ban_duration: 'none' })
      if (error) throw error
    },
  }
}

// Neon and plain Postgres: auth.users is our own table; the on_auth_user_created trigger inserts the profile.
export function sqlAccounts(sql: SqlClient): AccountAdmin {
  return {
    async findIdByEmail(email) {
      const { rows } = await sql.query('select id from auth.users where lower(email) = lower(trim($1))', [email])
      return (rows[0]?.id as string | undefined) ?? null
    },
    async create(email, password) {
      const { rows } = await sql.query(
        "insert into auth.users (email, encrypted_password, email_confirmed_at) values (lower(trim($1)), extensions.crypt($2, extensions.gen_salt('bf', 10)), now()) returning id",
        [email, password],
      )
      return rows[0].id as string
    },
    async unban(id) {
      await sql.query('update auth.users set banned_until = null, updated_at = now() where id = $1 and banned_until is not null', [id])
    },
  }
}

export async function seedAdmin(
  target: SupabaseClient | SeedTarget,
  email: string,
  password: string,
): Promise<{ userId: string; created: boolean }> {
  const { db, accounts } = 'accounts' in target ? target : { db: target, accounts: supabaseAccounts(target) }
  let userId = await accounts.findIdByEmail(email)
  const created = userId === null
  if (userId === null) userId = await accounts.create(email, password)
  else await accounts.unban(userId)
  const { error } = await db
    .from('profiles')
    .upsert(
      { id: userId, email: email.trim().toLowerCase(), rola: 'admin', is_active: true, deleted_at: null, deleted_by: null },
      { onConflict: 'id' },
    )
  if (error) throw error
  return { userId, created }
}
