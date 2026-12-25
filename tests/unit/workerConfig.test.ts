// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createHandler } from '../../worker/index'

const handle = createHandler(() => {
  throw new Error('the config route must not open a database connection')
})
const get = (method = 'GET') => new Request('https://app.example/api/config', { method, headers: { Origin: 'https://app.example' } })

describe('worker config route', () => {
  it('returns the Data API URL from the Worker environment with a short public cache', async () => {
    const response = await handle(get(), { DATA_API_URL: 'https://ep-x.apirest.neon.tech/neondb/rest/v1' })
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=300')
    expect(await response.json()).toEqual({ dataApiUrl: 'https://ep-x.apirest.neon.tech/neondb/rest/v1', passwordReset: false })
  })

  it('offers the e-mail password reset only with both the Brevo key and the sender', async () => {
    const env = { DATA_API_URL: 'https://data.example' }
    const flag = async (extra: Record<string, string>) => (await (await handle(get(), { ...env, ...extra })).json()).passwordReset
    expect(await flag({ BREVO_API_KEY: 'xkeysib-1', MAIL_FROM: 'hasla@firma.pl' })).toBe(true)
    expect(await flag({ BREVO_API_KEY: 'xkeysib-1' })).toBe(false)
    expect(await flag({ MAIL_FROM: 'hasla@firma.pl' })).toBe(false)
    const body = await (await handle(get(), { ...env, BREVO_API_KEY: 'xkeysib-1', MAIL_FROM: 'hasla@firma.pl' })).text()
    expect(body).not.toContain('xkeysib')
  })

  it('answers 503 not_configured without DATA_API_URL, uncached', async () => {
    const response = await handle(get(), {})
    expect(response.status).toBe(503)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ error: 'not_configured' })
  })

  it('accepts only GET', async () => {
    const response = await handle(get('POST'), { DATA_API_URL: 'https://data.example' })
    expect(response.status).toBe(405)
    expect(response.headers.get('Allow')).toBe('GET')
  })
})
