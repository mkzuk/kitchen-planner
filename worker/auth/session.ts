import { base64url } from './jwt.ts'

export const SESSION_DAYS = 30
const COOKIE = 'sid'

export const newSessionToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)))

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export const readSessionToken = (request: Request) => new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(request.headers.get('Cookie') ?? '')?.[1]

function cookie(value: string, maxAge: number, request: Request): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return `${COOKIE}=${value}; HttpOnly${secure}; SameSite=Lax; Path=/; Max-Age=${maxAge}`
}

export const sessionCookie = (token: string, request: Request) => cookie(token, SESSION_DAYS * 86400, request)

export const clearedCookie = (request: Request) => cookie('', 0, request)
