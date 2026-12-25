import { PostgrestClient } from '@supabase/postgrest-js'
import { createClient } from '@supabase/supabase-js'
import pg from 'pg'
import { sqlAccounts, supabaseAccounts, type SeedTarget } from '../../src/lib/seedAdmin.ts'
import { serviceToken } from '../../worker/auth/jwt.ts'

export const NEON_ENV = ['DATA_API_URL', 'DATABASE_URL', 'AUTH_JWK'] as const
export const SUPABASE_ENV = ['VITE_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'] as const

type Env = Record<string, string | undefined>

export type Target = SeedTarget & { kind: 'neon' | 'supabase'; label: string; close(): Promise<void> }

export const targetKind = (env: Env = process.env) => (env.DATA_API_URL ? 'neon' : 'supabase')

export function missingEnv(env: Env = process.env, extra: readonly string[] = []): string[] {
  return [...(targetKind(env) === 'neon' ? NEON_ENV : SUPABASE_ENV), ...extra].filter((name) => !env[name])
}

// A fresh service token per request: they live two minutes.
export function dataApiClient(url: string, jwk: string, issuer = 'furniture-scripts'): PostgrestClient {
  const withToken: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers)
    headers.set('Authorization', `Bearer ${await serviceToken(jwk, issuer)}`)
    return fetch(input, { ...init, headers })
  }
  return new PostgrestClient(url, { fetch: withToken })
}

export function openTarget(env: Env = process.env): Target {
  if (targetKind(env) === 'neon') {
    const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 2 })
    return {
      kind: 'neon',
      label: `Neon ${new URL(env.DATA_API_URL!).hostname}`,
      db: dataApiClient(env.DATA_API_URL!, env.AUTH_JWK!, env.AUTH_ISSUER),
      accounts: sqlAccounts(pool),
      close: () => pool.end(),
    }
  }
  const client = createClient(env.VITE_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
  return { kind: 'supabase', label: `Supabase ${new URL(env.VITE_SUPABASE_URL!).hostname}`, db: client, accounts: supabaseAccounts(client), close: async () => {} }
}
