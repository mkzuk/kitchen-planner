import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const client = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } }))
vi.mock('../../src/lib/supabase', () => ({ supabase: client }))

const { db, callFunction } = await import('../../src/lib/db')

beforeEach(() => vi.resetAllMocks())

describe('supabase db', () => {
  test('exposes only from and rpc, delegating to the client', () => {
    expect(Object.keys(db).sort()).toEqual(['from', 'rpc'])
    client.from.mockReturnValue('builder')
    client.rpc.mockReturnValue('call')
    expect(db.from('quotes')).toBe('builder')
    expect(db.rpc('my_permissions')).toBe('call')
    expect(client.from).toHaveBeenCalledWith('quotes')
    expect(client.rpc).toHaveBeenCalledWith('my_permissions')
  })
})

describe('supabase callFunction', () => {
  test('returns the function result', async () => {
    client.functions.invoke.mockResolvedValue({ data: { ok: true }, error: null })
    expect(await callFunction('backups', { action: 'list' })).toEqual({ data: { ok: true }, error: null })
    expect(client.functions.invoke).toHaveBeenCalledWith('backups', { body: { action: 'list' } })
  })

  test('surfaces the error code from the response body', async () => {
    const context = new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 })
    client.functions.invoke.mockResolvedValue({ data: null, error: { context } })
    expect(await callFunction('admin-users', {})).toEqual({ data: null, error: { code: 'forbidden' } })
  })

  test('an unreadable error body has no code', async () => {
    client.functions.invoke.mockResolvedValueOnce({ data: null, error: { context: new Response('oops', { status: 500 }) } })
    client.functions.invoke.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } })
    expect(await callFunction('backups', {})).toEqual({ data: null, error: { code: undefined } })
    expect(await callFunction('backups', {})).toEqual({ data: null, error: { code: undefined } })
  })
})

describe('worker backend', () => {
  const fetchMock = vi.fn<typeof fetch>()
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

  async function load() {
    vi.stubGlobal('fetch', fetchMock)
    vi.resetModules()
    const worker = await import('../../src/backend/worker')
    const token = await import('../../src/lib/token')
    return { ...worker, token }
  }

  const config = () => json({ dataApiUrl: 'http://data.test/' })
  const signIn = (token: typeof import('../../src/lib/token')) =>
    token.acceptToken({ jwt: 'jwt-1', expires_at: Math.floor(Date.now() / 1000) + 900, user: { id: 'u1', email: 'a@x.pl' } })
  const urls = () => fetchMock.mock.calls.map(([url]) => String(url))

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('db exposes only from and rpc and queries the configured data endpoint with the session token', async () => {
    const { db, token } = await load()
    expect(Object.keys(db).sort()).toEqual(['from', 'rpc'])
    signIn(token)
    fetchMock.mockResolvedValueOnce(config())
    fetchMock.mockResolvedValueOnce(json([{ id: 1 }]))
    const { data, error } = await db.from('quotes').select('id').eq('id', 1)
    expect(error).toBeNull()
    expect(data).toEqual([{ id: 1 }])
    const [url, init] = fetchMock.mock.calls[1]
    expect(String(url)).toBe('/api/data/quotes?select=id&id=eq.1')
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer jwt-1')

    fetchMock.mockResolvedValueOnce(json(['quotes.read']))
    expect((await db.rpc('my_permissions')).data).toEqual(['quotes.read'])
    expect(urls()).toEqual(['/api/config', '/api/data/quotes?select=id&id=eq.1', '/api/data/rpc/my_permissions'])
  })

  test('parallel first queries and backendReady share one config request', async () => {
    const { db, backendReady, token } = await load()
    signIn(token)
    fetchMock.mockImplementation(async (url) => (String(url) === '/api/config' ? config() : json([])))
    await Promise.all([backendReady(), db.from('quotes').select('id'), db.rpc('my_permissions')])
    expect(urls().filter((url) => url === '/api/config')).toHaveLength(1)
    expect(urls().filter((url) => url.startsWith('/api/data/'))).toHaveLength(2)
  })

  test('a failed config request is not cached and fails the data call without reaching the data endpoint', async () => {
    const { db, backendReady, token } = await load()
    signIn(token)
    fetchMock.mockResolvedValueOnce(json({ error: 'not_configured' }, 503))
    await expect(backendReady()).rejects.toThrow('/api/config failed: 503')
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect((await db.from('quotes').select('id').retry(false)).error).not.toBeNull()
    expect(urls()).toEqual(['/api/config', '/api/config'])

    fetchMock.mockResolvedValueOnce(config())
    fetchMock.mockResolvedValueOnce(json([{ id: 2 }]))
    expect((await db.from('quotes').select('id')).data).toEqual([{ id: 2 }])
    expect(urls().slice(2)).toEqual(['/api/config', '/api/data/quotes?select=id'])
  })

  test('callFunction posts JSON to /api/<name> and returns the result', async () => {
    const { callFunction } = await load()
    fetchMock.mockResolvedValueOnce(json({ ok: true }))
    expect(await callFunction('backups', { action: 'list' })).toEqual({ data: { ok: true }, error: null })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/backups')
    expect(init).toMatchObject({ method: 'POST', credentials: 'include', body: JSON.stringify({ action: 'list' }) })
  })

  test('callFunction surfaces the error code from the response body', async () => {
    const { callFunction } = await load()
    fetchMock.mockResolvedValueOnce(json({ error: 'forbidden' }, 403))
    expect(await callFunction('admin-users', {})).toEqual({ data: null, error: { code: 'forbidden' } })
  })

  test('callFunction without a readable error has no code', async () => {
    const { callFunction } = await load()
    fetchMock.mockResolvedValueOnce(new Response('oops', { status: 500 }))
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await callFunction('backups', {})).toEqual({ data: null, error: { code: undefined } })
    expect(await callFunction('backups', {})).toEqual({ data: null, error: { code: undefined } })
  })
})
