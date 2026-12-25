import type { MailConfig } from './mail.ts'

export interface Env extends MailConfig {
  DATABASE_URL?: string
  AUTH_JWK?: string
  AUTH_ISSUER?: string
  DATA_API_URL?: string
  STORAGE_ENDPOINT?: string
  STORAGE_BUCKET?: string
  STORAGE_KEY_ID?: string
  STORAGE_SECRET?: string
  NEON_API_KEY?: string
  NEON_PROJECT_ID?: string
}

export type ConfiguredEnv = Env & { DATABASE_URL: string; AUTH_JWK: string }

export const configured = (env: Env): env is ConfiguredEnv => Boolean(env.DATABASE_URL && env.AUTH_JWK)

export const noStore = { 'Cache-Control': 'no-store' }

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...noStore, ...headers } })

export const notConfigured = () => json({ error: 'not_configured' }, 503)
