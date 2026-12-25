export const AUDIENCE = 'furniture-data'
export const USER_TOKEN_SECONDS = 15 * 60
export const SERVICE_TOKEN_SECONDS = 2 * 60

type PrivateJwk = { kty?: string; crv?: string; x?: string; y?: string; d?: string; kid?: string }
type SigningKey = { kid: string; key: Awaited<ReturnType<typeof crypto.subtle.importKey>> }

const encoder = new TextEncoder()

export const base64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

const keys = new Map<string, Promise<SigningKey>>()

function signingKey(jwkJson: string): Promise<SigningKey> {
  let key = keys.get(jwkJson)
  if (!key) {
    const jwk = JSON.parse(jwkJson) as PrivateJwk
    if (!jwk.kid) throw new Error('AUTH_JWK has no kid')
    const kid = jwk.kid
    key = crypto.subtle
      .importKey('jwk', { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
      .then((key) => ({ kid, key }))
    keys.set(jwkJson, key)
  }
  return key
}

export async function signJwt(jwkJson: string, claims: Record<string, unknown>): Promise<string> {
  const { kid, key } = await signingKey(jwkJson)
  const head = base64url(encoder.encode(JSON.stringify({ alg: 'ES256', kid, typ: 'JWT' })))
  const body = base64url(encoder.encode(JSON.stringify(claims)))
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(`${head}.${body}`))
  return `${head}.${body}.${base64url(signature)}`
}

export type TokenUser = { id: string; email: string }

export async function userToken(jwkJson: string, issuer: string, user: TokenUser, now = Math.floor(Date.now() / 1000)) {
  const exp = now + USER_TOKEN_SECONDS
  const jwt = await signJwt(jwkJson, { sub: user.id, email: user.email, role: 'authenticated', aud: AUDIENCE, iss: issuer, iat: now, exp })
  return { jwt, expires_at: exp }
}

// In-process only; no route may return one. No `sub`: auth.uid() casts it to uuid.
export function serviceToken(jwkJson: string, issuer: string, now = Math.floor(Date.now() / 1000)): Promise<string> {
  return signJwt(jwkJson, { role: 'service_role', aud: AUDIENCE, iss: issuer, iat: now, exp: now + SERVICE_TOKEN_SECONDS })
}

export function jwks(jwkJson: string) {
  const { kty, crv, x, y, kid } = JSON.parse(jwkJson) as PrivateJwk
  return { keys: [{ kty, crv, x, y, kid, alg: 'ES256', use: 'sig' }] }
}
