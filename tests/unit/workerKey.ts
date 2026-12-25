export async function testJwk(kid = 'test-key'): Promise<string> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  return JSON.stringify({ ...(await crypto.subtle.exportKey('jwk', pair.privateKey)), kid })
}

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString())

export async function verifyWithJwks(token: string, keySet: { keys: JsonWebKey[] }) {
  const [head, body, signature] = token.split('.')
  const header = decode(head)
  const jwk = keySet.keys.find((k) => (k as { kid?: string }).kid === header.kid)
  if (!jwk) return null
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  const valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(signature, 'base64url'), new TextEncoder().encode(`${head}.${body}`))
  return valid ? { header, claims: decode(body) } : null
}
