import { describe, expect, it, vi } from 'vitest'
import { dataProxyRoute } from '../../worker/dataProxy'

describe('Worker data proxy', () => {
  it('forwards path, query, method, body and the relevant headers to the Data API', async () => {
    const fetchImpl = vi.fn(async () => new Response('[{"id":1}]', { status: 206, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/1', 'Set-Cookie': 'x=1' } }))
    const request = new Request('https://co.example/api/data/quotes?select=id', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer t', Prefer: 'return=representation', 'Content-Type': 'application/json', Cookie: 'sid=secret', Origin: 'https://co.example' },
      body: '{"name":"x"}',
    })
    const response = await dataProxyRoute(request, { DATA_API_URL: 'https://data.test/rest/v1/' }, fetchImpl)
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://data.test/rest/v1/quotes?select=id')
    expect(init.method).toBe('PATCH')
    const sent = new Headers(init.headers)
    expect(sent.get('authorization')).toBe('Bearer t')
    expect(sent.get('prefer')).toBe('return=representation')
    expect(sent.get('cookie')).toBeNull()
    expect(await new Response(init.body).text()).toBe('{"name":"x"}')
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('0-0/1')
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(await response.text()).toBe('[{"id":1}]')
  })

  it('answers 503 without a Data API URL', async () => {
    const response = await dataProxyRoute(new Request('https://co.example/api/data/quotes'), {})
    expect(response.status).toBe(503)
  })
})
