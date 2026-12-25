// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { jwks, serviceToken, signJwt, userToken } from '../../worker/auth/jwt'
import { testJwk, verifyWithJwks } from './workerKey'

describe('worker JWT', () => {
  it('signs user tokens that verify against the public JWKS', async () => {
    const jwk = await testJwk('k1')
    const now = 1_800_000_000
    const { jwt, expires_at } = await userToken(jwk, 'https://app.example', { id: 'user-1', email: 'a@b.pl' }, now)

    const verified = await verifyWithJwks(jwt, jwks(jwk))
    expect(verified?.header).toEqual({ alg: 'ES256', kid: 'k1', typ: 'JWT' })
    expect(verified?.claims).toEqual({ sub: 'user-1', email: 'a@b.pl', role: 'authenticated', aud: 'furniture-data', iss: 'https://app.example', iat: now, exp: now + 900 })
    expect(expires_at).toBe(now + 900)
  })

  it('publishes only the public half of the key, with its kid', async () => {
    const jwk = await testJwk('k2')
    const { keys } = jwks(jwk)
    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatchObject({ kty: 'EC', crv: 'P-256', kid: 'k2', alg: 'ES256', use: 'sig' })
    expect(keys[0]).not.toHaveProperty('d')
  })

  it('rejects a token signed by another key or altered after signing', async () => {
    const jwk = await testJwk('k1')
    const other = await testJwk('k1')
    const { jwt } = await userToken(jwk, 'iss', { id: 'u', email: 'e' })
    expect(await verifyWithJwks(jwt, jwks(other))).toBeNull()
    const [head, , signature] = jwt.split('.')
    const forged = `${head}.${Buffer.from(JSON.stringify({ sub: 'other', role: 'service_role' })).toString('base64url')}.${signature}`
    expect(await verifyWithJwks(forged, jwks(jwk))).toBeNull()
  })

  it('mints short service tokens without a subject', async () => {
    const jwk = await testJwk()
    const now = 1_800_000_000
    const verified = await verifyWithJwks(await serviceToken(jwk, 'iss', now), jwks(jwk))
    expect(verified?.claims).toEqual({ role: 'service_role', aud: 'furniture-data', iss: 'iss', iat: now, exp: now + 120 })
  })

  it('refuses a key without a kid', async () => {
    const { kid: _kid, ...withoutKid } = JSON.parse(await testJwk())
    await expect(signJwt(JSON.stringify(withoutKid), {})).rejects.toThrow('kid')
  })
})
