// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { Env } from '../../worker/env'
import { createScheduled } from '../../worker/index'
import { BREVO_KEEPALIVE_URL, keepMailKeyAlive } from '../../worker/mail'
import type { Sql } from '../../worker/sql'

const API_KEY = 'xkeysib-secret-key'
const mailEnv = { BREVO_API_KEY: API_KEY, MAIL_FROM: 'hasla@firma.pl' }
const ok = () => vi.fn<typeof fetch>(async () => Response.json({ requests: 0 }))

describe('keepMailKeyAlive', () => {
  it('makes one read-only Brevo call with the key so it never counts as unused', async () => {
    const fetchImpl = ok()
    await keepMailKeyAlive(mailEnv, fetchImpl)
    expect(BREVO_KEEPALIVE_URL).toBe('https://api.brevo.com/v3/smtp/statistics/aggregatedReport?days=1')
    expect(fetchImpl).toHaveBeenCalledOnce()
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe(BREVO_KEEPALIVE_URL)
    expect(init?.method ?? 'GET').toBe('GET')
    expect(new Headers(init?.headers).get('api-key')).toBe(API_KEY)
  })

  it('does nothing when mail is not configured', async () => {
    const fetchImpl = ok()
    await keepMailKeyAlive({ MAIL_FROM: 'hasla@firma.pl' }, fetchImpl)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('throws on a non-2xx answer without echoing the key', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({ message: 'Key not found' }, { status: 401 }))
    await expect(keepMailKeyAlive(mailEnv, fetchImpl)).rejects.toThrow(/^Brevo keep-alive answered HTTP 401$/)
  })
})

describe('scheduled', () => {
  const env: Env = { DATABASE_URL: 'postgresql://worker_api@db.local/postgres', AUTH_JWK: '{}', ...mailEnv }
  const openSql = () => ({ query: vi.fn(), transaction: vi.fn() }) as unknown as Sql

  it('pings Brevo on every nightly run', async () => {
    const fetchImpl = ok()
    await createScheduled(openSql, fetchImpl)({ scheduledTime: Date.UTC(2026, 10, 17, 1) }, env)
    expect(fetchImpl.mock.calls.map(([url]) => url)).toContain(BREVO_KEEPALIVE_URL)
  })

  it('fails the run when the ping fails', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('', { status: 401 }))
    await expect(createScheduled(openSql, fetchImpl)({ scheduledTime: Date.UTC(2026, 10, 17, 1) }, env)).rejects.toThrow(/keep-alive/)
  })
})
