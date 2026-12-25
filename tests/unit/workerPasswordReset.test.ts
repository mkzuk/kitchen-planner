// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RESET_REQUEST_SQL, RESET_SQL } from '../../worker/auth/reset'
import { hashToken } from '../../worker/auth/session'
import type { Env } from '../../worker/env'
import { createHandler } from '../../worker/index'
import { BREVO_URL, resetMail, sendMail } from '../../worker/mail'
import type { Row, Sql } from '../../worker/sql'

const ORIGIN = 'https://app.example'
const API_KEY = 'xkeysib-secret-key'
const env: Env = { DATABASE_URL: 'postgresql://worker_api@db.local/postgres', AUTH_JWK: '{}', BREVO_API_KEY: API_KEY, MAIL_FROM: 'hasla@firma.pl' }

function setup(rows: Row[] = [], mailResponse: () => Promise<Response> = async () => Response.json({ messageId: '<m1@brevo>' }, { status: 201 })) {
  const query = vi.fn(async (_text: string, _params?: unknown[]) => rows)
  const mail = vi.fn<typeof fetch>(mailResponse)
  const sql = { query, transaction: vi.fn() } as unknown as Sql
  return { query, mail, handle: createHandler(() => sql, mail) }
}

const post = (path: string, body: unknown) =>
  new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify(body) })
const requestReset = (email: unknown = 'Jan@Firma.pl') => post('/api/auth/reset-request', { email })
const reset = (body: unknown) => post('/api/auth/reset', body)
const mailBody = (mail: ReturnType<typeof setup>['mail']) => JSON.parse(String(mail.mock.calls[0][1]?.body))

afterEach(() => vi.restoreAllMocks())

describe('worker reset request', () => {
  it('mails a 60-minute link with a token whose hash only is stored', async () => {
    const { query, mail, handle } = setup([{ email: 'jan@firma.pl', company_name: 'Stolarnia Jan' }])
    const response = await handle(requestReset(), env)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    const [text, params] = query.mock.calls[0]
    expect(text).toBe(RESET_REQUEST_SQL)
    expect(params?.[0]).toBe('Jan@Firma.pl')

    const sent = mailBody(mail)
    const token = /\/haslo\/nowe\?token=([\w-]{43})/.exec(sent.textContent)![1]
    expect(params?.[1]).toBe(await hashToken(token))
    expect(params).not.toContain(token)
    expect(sent.to).toEqual([{ email: 'jan@firma.pl' }])
    expect(sent.textContent).toContain(`${ORIGIN}/haslo/nowe?token=${token}`)
    expect(sent.textContent).toContain('Stolarnia Jan')
    expect(sent.htmlContent).toContain(`href="${ORIGIN}/haslo/nowe?token=${token}"`)
  })

  it('answers the same 200 without a mail for unknown, inactive or rate-limited accounts', async () => {
    const { mail, handle } = setup([{ email: null, company_name: null }])
    const response = await handle(requestReset('nikt@firma.pl'), env)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('{"ok":true}')
    expect(mail).not.toHaveBeenCalled()
  })

  it('creates a link only for an active, unbanned, untrashed account, at most 3 per hour', () => {
    expect(RESET_REQUEST_SQL).toContain('coalesce(u.banned_until <= now(), true) and p.is_active and p.deleted_at is null')
    expect(RESET_REQUEST_SQL).toContain('where r.n < 3')
    expect(RESET_REQUEST_SQL).toContain("now() + interval '60 minutes'")
    expect(RESET_REQUEST_SQL).toMatch(/delete from auth\.password_resets where created_at <= now\(\) - interval '60 minutes'/)
  })

  it('still answers 200 when the mail fails, logging no secret, token or address', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const failure of [async () => Response.json({ message: 'unauthorized' }, { status: 401 }), async () => Promise.reject(new TypeError('network down'))]) {
      const { mail, handle } = setup([{ email: 'jan@firma.pl', company_name: null }], failure)
      const response = await handle(requestReset(), env)
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ ok: true })
      expect(mail).toHaveBeenCalledTimes(1)
    }
    expect(errors).toHaveBeenCalledTimes(2)
    const logged = JSON.stringify(errors.mock.calls)
    expect(logged).toContain('HTTP 401')
    expect(logged).not.toMatch(/xkeysib|token=|jan@firma/)
  })

  it('hands the mail to waitUntil so the answer does not wait for Brevo', async () => {
    let release!: (response: Response) => void
    const { mail, handle } = setup([{ email: 'jan@firma.pl', company_name: null }], () => new Promise((resolve) => (release = resolve)))
    const pending: Promise<unknown>[] = []
    const response = await handle(requestReset(), env, { waitUntil: (p) => pending.push(p) })
    expect(response.status).toBe(200)
    expect(mail).toHaveBeenCalledTimes(1)
    expect(pending).toHaveLength(1)
    release(Response.json({ messageId: 'x' }, { status: 201 }))
    await pending[0]
  })

  it('answers 503 without mail secrets and 400 for a malformed body, without touching the database', async () => {
    const { query, handle } = setup()
    for (const missing of [{ BREVO_API_KEY: undefined }, { MAIL_FROM: undefined }]) {
      const response = await handle(requestReset(), { ...env, ...missing })
      expect(response.status).toBe(503)
      expect(await response.json()).toEqual({ error: 'not_configured' })
    }
    for (const email of [null, 3, '  ']) expect((await handle(requestReset(email), env)).status).toBe(400)
    expect(query).not.toHaveBeenCalled()
  })

  it('refuses GET and a foreign Origin', async () => {
    const { query, handle } = setup()
    expect((await handle(new Request(`${ORIGIN}/api/auth/reset-request`), env)).status).toBe(405)
    const foreign = new Request(`${ORIGIN}/api/auth/reset-request`, { method: 'POST', headers: { Origin: 'https://evil.example' }, body: '{"email":"a@b.pl"}' })
    expect((await handle(foreign, env)).status).toBe(403)
    expect(query).not.toHaveBeenCalled()
  })
})

describe('worker reset', () => {
  it('sets the password for a valid token, looked up by its hash', async () => {
    const { query, handle } = setup([{ changed: true }])
    const response = await handle(reset({ token: 'tok-abc', new_password: 'nowe-haslo-1' }), env)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(query).toHaveBeenCalledWith(RESET_SQL, [await hashToken('tok-abc'), 'nowe-haslo-1'])
  })

  it('answers invalid_token for an unknown, expired or used token', async () => {
    const { handle } = setup([{ changed: false }])
    const response = await handle(reset({ token: 'tok-abc', new_password: 'nowe-haslo-1' }), env)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'invalid_token' })
  })

  it('accepts only unused, unexpired tokens and ends sessions, lockout and other links', () => {
    expect(RESET_SQL).toContain('r.used_at is null and r.expires_at > now()')
    expect(RESET_SQL).toContain("extensions.crypt($2, extensions.gen_salt('bf', 10))")
    expect(RESET_SQL).toContain('delete from auth.sessions s using changed c where s.user_id = c.id')
    expect(RESET_SQL).toContain('delete from auth.sign_in_attempts a using changed c where a.email = c.email')
  })

  it('rejects a missing token and a short password without touching the database', async () => {
    const { query, handle } = setup()
    for (const body of [{ new_password: 'nowe-haslo-1' }, { token: '', new_password: 'nowe-haslo-1' }, { token: 5, new_password: 'nowe-haslo-1' }]) {
      const response = await handle(reset(body), env)
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: 'invalid_token' })
    }
    for (const body of [{ token: 'tok', new_password: '1234567' }, { token: 'tok' }]) {
      const response = await handle(reset(body), env)
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: 'weak_password' })
    }
    expect(query).not.toHaveBeenCalled()
  })
})

describe('Brevo mail', () => {
  it('posts the transactional payload with the api-key header', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({ messageId: '<m1@brevo>' }, { status: 201 }))
    const result = await sendMail({ BREVO_API_KEY: API_KEY, MAIL_FROM: 'hasla@firma.pl' }, resetMail('jan@firma.pl', 'https://app.example/haslo/nowe?token=t'), fetchImpl)

    expect(result).toEqual({ status: 201, messageId: '<m1@brevo>' })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe(BREVO_URL)
    expect(url).toBe('https://api.brevo.com/v3/smtp/email')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('api-key')).toBe(API_KEY)
    const body = JSON.parse(String(init?.body))
    expect(body).toEqual({
      sender: { email: 'hasla@firma.pl', name: 'Furniture Planner' },
      to: [{ email: 'jan@firma.pl' }],
      subject: 'Ustawienie nowego hasła',
      htmlContent: expect.stringContaining('https://app.example/haslo/nowe?token=t'),
      textContent: expect.stringContaining('Link jest ważny przez 60 minut. Jeśli to nie Ty prosiłeś o zmianę hasła, zignoruj tę wiadomość.'),
    })
    expect(JSON.stringify(body)).not.toContain(API_KEY)
  })

  it('uses MAIL_FROM_NAME and escapes the company name in HTML', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({ messageId: 'x' }, { status: 201 }))
    await sendMail({ BREVO_API_KEY: API_KEY, MAIL_FROM: 'a@b.pl', MAIL_FROM_NAME: 'Stolarnia' }, resetMail('a@b.pl', 'https://x/?token=t', 'A & <B>'), fetchImpl)
    const body = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))
    expect(body.sender.name).toBe('Stolarnia')
    expect(body.htmlContent).toContain('A &amp; &lt;B&gt;')
    expect(body.textContent).toContain('A & <B>')
  })

  it('does not double the full stop after a company name ending with one', () => {
    expect(resetMail('a@b.pl', 'l', 'MRK Sp. z o.o.').text).toContain('w aplikacji firmy MRK Sp. z o.o.\n')
    expect(resetMail('a@b.pl', 'l', 'Stolarnia').text).toContain('w aplikacji firmy Stolarnia.\n')
  })

  it('throws on a non-2xx answer without echoing the key', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({ message: 'Key not found' }, { status: 401 }))
    await expect(sendMail({ BREVO_API_KEY: API_KEY, MAIL_FROM: 'a@b.pl' }, resetMail('a@b.pl', 'l'), fetchImpl)).rejects.toThrow(/^Brevo answered HTTP 401$/)
  })
})
