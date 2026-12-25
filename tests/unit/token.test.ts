import { beforeEach, describe, expect, test, vi } from 'vitest'

const fetchMock = vi.fn<typeof fetch>()
vi.stubGlobal('fetch', fetchMock)

let token: typeof import('../../src/lib/token')

const nowSeconds = () => Math.floor(Date.now() / 1000)
const tokenBody = (jwt: string, expiresIn = 900) => ({ jwt, expires_at: nowSeconds() + expiresIn, user: { id: 'u1', email: 'a@x.pl' } })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const url = (call: unknown[]) => String(call[0])
const bearer = (call: unknown[]) => new Headers((call[1] as RequestInit | undefined)?.headers).get('Authorization')

beforeEach(async () => {
  fetchMock.mockReset()
  vi.resetModules()
  token = await import('../../src/lib/token')
})

describe('accessToken', () => {
  test('a fresh token is used without asking the server', async () => {
    token.acceptToken(tokenBody('jwt-1'))
    expect(await token.accessToken()).toBe('jwt-1')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('parallel callers share one refresh when the token is about to expire', async () => {
    token.acceptToken(tokenBody('old', 30))
    let release: (r: Response) => void = () => {}
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (release = resolve)))
    const calls = Promise.all([token.accessToken(), token.accessToken(), token.accessToken()])
    release(json(tokenBody('new')))
    expect(await calls).toEqual(['new', 'new', 'new'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(url(fetchMock.mock.calls[0])).toBe('/api/auth/token')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'include' })
  })

  test('a failed refresh ends the session', async () => {
    const seen: unknown[] = []
    token.onSessionChange((s) => seen.push(s))
    token.acceptToken(tokenBody('old', 30))
    fetchMock.mockResolvedValueOnce(json({ error: 'no_session' }, 401))
    expect(await token.accessToken()).toBeNull()
    expect(token.currentSession()).toBeNull()
    expect(seen).toEqual([{ userId: 'u1', email: 'a@x.pl' }, null])
  })

  test('a network error during refresh ends the session too', async () => {
    token.acceptToken(tokenBody('old', 30))
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await token.accessToken()).toBeNull()
    expect(token.currentSession()).toBeNull()
  })

  test('a sign-out during a refresh is not undone by its result', async () => {
    token.acceptToken(tokenBody('old', 30))
    let release: (r: Response) => void = () => {}
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (release = resolve)))
    const pending = token.refreshToken()
    token.clearToken()
    release(json(tokenBody('new')))
    expect(await pending).toBeNull()
    expect(token.currentSession()).toBeNull()
  })
})

describe('withToken', () => {
  test('sends the bearer token and keeps the caller headers', async () => {
    token.acceptToken(tokenBody('jwt-1'))
    fetchMock.mockResolvedValueOnce(json([]))
    await token.withToken('http://data.test/quotes', { headers: { Accept: 'application/json' } })
    expect(bearer(fetchMock.mock.calls[0])).toBe('Bearer jwt-1')
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('Accept')).toBe('application/json')
  })

  test('a 401 refreshes once and retries with the new token', async () => {
    token.acceptToken(tokenBody('stale'))
    fetchMock
      .mockResolvedValueOnce(json({ code: 'PGRST303' }, 401))
      .mockResolvedValueOnce(json(tokenBody('fresh')))
      .mockResolvedValueOnce(json([{ id: 1 }]))
    const response = await token.withToken('http://data.test/quotes', { method: 'POST', body: '{}' })
    expect(response.status).toBe(200)
    expect(fetchMock.mock.calls.map(url)).toEqual(['http://data.test/quotes', '/api/auth/token', 'http://data.test/quotes'])
    expect(bearer(fetchMock.mock.calls[2])).toBe('Bearer fresh')
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: 'POST', body: '{}' })
  })

  test('a second 401 is returned instead of looping', async () => {
    token.acceptToken(tokenBody('stale'))
    fetchMock
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json(tokenBody('fresh')))
      .mockResolvedValueOnce(json({}, 401))
    expect((await token.withToken('http://data.test/quotes')).status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  test('a 401 whose refresh fails returns the 401 and ends the session', async () => {
    token.acceptToken(tokenBody('stale'))
    fetchMock.mockResolvedValueOnce(json({}, 401)).mockResolvedValueOnce(json({ error: 'no_session' }, 401))
    expect((await token.withToken('http://data.test/quotes')).status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(token.currentSession()).toBeNull()
  })

  test('without a session the request goes out anonymously and is not retried', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 401))
    expect((await token.withToken('http://data.test/quotes')).status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(bearer(fetchMock.mock.calls[0])).toBeNull()
  })
})
