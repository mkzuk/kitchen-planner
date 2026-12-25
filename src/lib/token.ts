import type { AuthSession } from '../auth/backend'

export const REFRESH_MARGIN_MS = 60_000

export type TokenResponse = { jwt: string; expires_at: number; user: { id: string; email: string } }

type Current = { jwt: string; expiresAt: number; session: AuthSession }

let current: Current | null = null
let refreshing: Promise<string | null> | null = null
let generation = 0
const listeners = new Set<(session: AuthSession | null) => void>()

function publish(next: Current | null) {
  const changed = current?.session.userId !== next?.session.userId || current?.session.email !== next?.session.email
  current = next
  if (changed) listeners.forEach((listener) => listener(next?.session ?? null))
}

const toCurrent = (body: TokenResponse): Current => ({
  jwt: body.jwt,
  expiresAt: body.expires_at * 1000,
  session: { userId: body.user.id, email: body.user.email },
})

export function currentSession(): AuthSession | null {
  return current?.session ?? null
}

export function onSessionChange(listener: (session: AuthSession | null) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function acceptToken(body: TokenResponse): void {
  generation++
  publish(toCurrent(body))
}

export function clearToken(): void {
  generation++
  publish(null)
}

async function requestToken(): Promise<Current | null> {
  try {
    const response = await fetch('/api/auth/token', { credentials: 'include' })
    return response.ok ? toCurrent(await response.json()) : null
  } catch {
    return null
  }
}

export function refreshToken(): Promise<string | null> {
  if (refreshing) return refreshing
  const started = generation
  refreshing = requestToken()
    .then((next) => {
      // A sign-in or sign-out during the request wins over its result.
      if (started !== generation) return current?.jwt ?? null
      publish(next)
      return next?.jwt ?? null
    })
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

export async function accessToken(): Promise<string | null> {
  if (refreshing) await refreshing
  if (!current) return null
  if (current.expiresAt - REFRESH_MARGIN_MS > Date.now()) return current.jwt
  return refreshToken()
}

function authorized(init: RequestInit | undefined, jwt: string | null): RequestInit | undefined {
  if (!jwt) return init
  const headers = new Headers(init?.headers)
  headers.set('Authorization', `Bearer ${jwt}`)
  return { ...init, headers }
}

export const withToken: typeof fetch = async (input, init) => {
  const jwt = await accessToken()
  const response = await fetch(input, authorized(init, jwt))
  if (response.status !== 401 || !jwt) return response
  const fresh = current && current.jwt !== jwt ? current.jwt : await refreshToken()
  return fresh ? fetch(input, authorized(init, fresh)) : response
}
