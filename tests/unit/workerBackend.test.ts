import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { AuthSession } from '../../src/auth/backend'

const fetchMock = vi.fn<typeof fetch>()
vi.stubGlobal('fetch', fetchMock)

let backend: typeof import('../../src/auth/workerBackend').workerAuthBackend
let token: typeof import('../../src/lib/token')
const channels: BroadcastChannel[] = []

const tokenBody = { jwt: 'jwt-1', expires_at: Math.floor(Date.now() / 1000) + 900, user: { id: 'u1', email: 'a@x.pl' } }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const body = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body))

function otherTab() {
  const channel = new BroadcastChannel('auth')
  channels.push(channel)
  return channel
}

beforeEach(async () => {
  fetchMock.mockReset()
  vi.resetModules()
  token = await import('../../src/lib/token')
  backend = (await import('../../src/auth/workerBackend')).workerAuthBackend
})

afterEach(() => channels.splice(0).forEach((c) => c.close()))

describe('e-mail password reset', () => {
  test.each([
    [{ dataApiUrl: 'https://data.example', passwordReset: true }, true],
    [{ dataApiUrl: 'https://data.example', passwordReset: false }, false],
    [{ dataApiUrl: 'https://data.example' }, false],
  ])('is offered when /api/config says so: %j', async (config, expected) => {
    fetchMock.mockResolvedValueOnce(json(config))
    expect(await backend.supportsReset()).toBe(expected)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/config')
    expect(backend.resetLink).toBe('token')
  })

  test('is not offered when /api/config fails', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'not_configured' }, 503))
    expect(await backend.supportsReset()).toBe(false)
  })

  test('requests the link for the e-mail and ignores failures', async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: true }))
    await backend.requestReset('a@x.pl', 'https://app.test/haslo/nowe')
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/reset-request')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST' })
    expect(body(fetchMock.mock.calls[0])).toEqual({ email: 'a@x.pl' })
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(backend.requestReset('a@x.pl', '')).resolves.toBeUndefined()
  })

  test('sets the new password with the link token', async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: true }))
    expect(await backend.setNewPassword('new-pass-1', 'tok')).toBeNull()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/reset')
    expect(body(fetchMock.mock.calls[0])).toEqual({ token: 'tok', new_password: 'new-pass-1' })
  })

  test.each([
    [400, 'invalid_token', 'invalid_link'],
    [400, 'weak_password', 'failed'],
    [500, 'internal', 'failed'],
  ])('maps %i %s to %s', async (status, error, expected) => {
    fetchMock.mockResolvedValueOnce(json({ error }, status))
    expect(await backend.setNewPassword('new-pass-1', 'tok')).toBe(expected)
  })

  test('without a token the link is invalid and nothing is sent', async () => {
    expect(await backend.setNewPassword('new-pass-1')).toBe('invalid_link')
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await backend.setNewPassword('new-pass-1', 'tok')).toBe('failed')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('onSession', () => {
  test('asks the token endpoint once on load and reports the session', async () => {
    fetchMock.mockResolvedValueOnce(json(tokenBody))
    const first: (AuthSession | null)[] = []
    const second: (AuthSession | null)[] = []
    backend.onSession((s) => first.push(s))
    backend.onSession((s) => second.push(s))
    await vi.waitFor(() => expect(second).toContainEqual({ userId: 'u1', email: 'a@x.pl' }))
    expect(first).toContainEqual({ userId: 'u1', email: 'a@x.pl' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/auth/token')
    expect(await backend.currentUserId()).toBe('u1')
  })

  test('reports null without a session cookie', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'no_session' }, 401))
    const seen: (AuthSession | null)[] = []
    backend.onSession((s) => seen.push(s))
    await vi.waitFor(() => expect(seen).toEqual([null]))
    expect(await backend.currentUserId()).toBeNull()
  })

  test('stops reporting after unsubscribe', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'no_session' }, 401))
    const seen: unknown[] = []
    backend.onSession((s) => seen.push(s))()
    await backend.currentUserId()
    token.acceptToken(tokenBody)
    expect(seen).toEqual([])
  })
})

describe('signIn', () => {
  test('posts the credentials and publishes the session', async () => {
    fetchMock.mockResolvedValueOnce(json(tokenBody))
    const seen: unknown[] = []
    token.onSessionChange((s) => seen.push(s))
    expect(await backend.signIn('a@x.pl', 'pw')).toBeNull()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/auth/sign-in')
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' })
    expect(body(fetchMock.mock.calls[0])).toEqual({ email: 'a@x.pl', password: 'pw' })
    expect(seen).toEqual([{ userId: 'u1', email: 'a@x.pl' }])
    expect(await token.accessToken()).toBe('jwt-1')
  })

  test.each([
    [403, 'banned', 'banned'],
    [401, 'invalid_credentials', 'invalid_credentials'],
    [400, 'invalid_request', 'invalid_credentials'],
    [403, 'forbidden_origin', 'failed'],
    [503, 'not_configured', 'failed'],
    [500, 'internal', 'failed'],
  ])('maps %i %s to %s', async (status, error, expected) => {
    fetchMock.mockResolvedValueOnce(json({ error }, status))
    expect(await backend.signIn('a@x.pl', 'pw')).toBe(expected)
    expect(token.currentSession()).toBeNull()
  })

  test('a fetch failure is a network failure', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await backend.signIn('a@x.pl', 'pw')).toBe('network')
  })
})

describe('signOut', () => {
  test('ends the session here and in other tabs', async () => {
    token.acceptToken(tokenBody)
    const received = new Promise((resolve) => otherTab().addEventListener('message', (e) => resolve(e.data)))
    fetchMock.mockResolvedValueOnce(json({ ok: true }))
    await backend.signOut()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/sign-out')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', credentials: 'include' })
    expect(token.currentSession()).toBeNull()
    expect(await received).toBe('signed-out')
  })

  test('still clears the local session when the request fails', async () => {
    token.acceptToken(tokenBody)
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await backend.signOut()
    expect(token.currentSession()).toBeNull()
  })

  test('a sign-out in another tab ends the session here', async () => {
    token.acceptToken(tokenBody)
    otherTab().postMessage('signed-out')
    await vi.waitFor(() => expect(token.currentSession()).toBeNull())
  })
})

describe('changePassword', () => {
  test('sends current and new password', async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: true }))
    expect(await backend.changePassword('a@x.pl', 'old', 'new-pass')).toBeNull()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/password')
    expect(body(fetchMock.mock.calls[0])).toEqual({ current_password: 'old', new_password: 'new-pass' })
  })

  test.each([
    [400, 'wrong_password', 'wrong_current'],
    [400, 'weak_password', 'failed'],
    [400, 'invalid_request', 'failed'],
    [401, 'no_session', 'failed'],
  ])('maps %i %s to %s', async (status, error, expected) => {
    fetchMock.mockResolvedValueOnce(json({ error }, status))
    expect(await backend.changePassword('a@x.pl', 'old', 'new-pass')).toBe(expected)
  })

  test('a fetch failure fails', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await backend.changePassword('a@x.pl', 'old', 'new-pass')).toBe('failed')
  })
})
