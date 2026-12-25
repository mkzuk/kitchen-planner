export type SmokeInput = { origin: string; dataApiUrl: string; kid: string; email: string; password: string }

// JWKS → sign-in → the admin's own profile through the Data API → sign-out. Returns the failures.
export async function smoke({ origin, dataApiUrl, kid, email, password }: SmokeInput, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const failures: string[] = []
  const jwks = await fetchImpl(`${origin}/api/auth/jwks`)
  const kids = jwks.ok ? ((await jwks.json()) as { keys: { kid: string }[] }).keys.map((k) => k.kid) : []
  if (!kids.includes(kid)) failures.push(`JWKS does not serve ${kid} (HTTP ${jwks.status})`)

  const signIn = await fetchImpl(`${origin}/api/auth/sign-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email, password }),
  })
  if (!signIn.ok) return [...failures, `sign-in: HTTP ${signIn.status}`]
  const { jwt, user } = (await signIn.json()) as { jwt: string; user: { id: string } }
  const cookie = (signIn.headers.get('set-cookie') ?? '').split(';')[0]

  const profile = await fetchImpl(`${dataApiUrl}/profiles?select=email,rola&id=eq.${user.id}`, { headers: { Authorization: `Bearer ${jwt}`, Origin: origin } })
  const rows = profile.ok ? ((await profile.json()) as { email: string; rola: string }[]) : []
  if (rows[0]?.rola !== 'admin') failures.push(`Data API profile: HTTP ${profile.status}, ${JSON.stringify(rows)}`)

  const signOut = await fetchImpl(`${origin}/api/auth/sign-out`, { method: 'POST', headers: { Origin: origin, Cookie: cookie } })
  if (!signOut.ok) failures.push(`sign-out: HTTP ${signOut.status}`)
  return failures
}
