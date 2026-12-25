// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import {
  BAN_SQL,
  CALLER_SESSION_SQL,
  CALLER_SQL,
  CREATE_PROFILE_SQL,
  END_SESSIONS_SQL,
  HAS_QUOTES_SQL,
  OTHER_ACTIVE_ADMIN_SQL,
  OTHER_SUPERUSER_SQL,
  SET_PASSWORD_SQL,
  TARGET_SQL,
} from '../../worker/adminUsers'
import { hashToken } from '../../worker/auth/session'
import type { Env } from '../../worker/env'
import { createHandler } from '../../worker/index'
import type { Row, Sql, Statement } from '../../worker/sql'

const ORIGIN = 'https://app.example'
const env: Env = { DATABASE_URL: 'postgresql://worker_api@db.local/postgres', AUTH_JWK: '{}' }
const ME = '6f1c7a52-0000-4000-8000-000000000001'
const OTHER = '6f1c7a52-0000-4000-8000-000000000002'

type Caller = { rola: string; active?: boolean; is_superuser?: boolean; manages_carpenters?: boolean }
type Target = { id?: string; rola: string; is_active?: boolean; trashed?: boolean; is_superuser?: boolean }

function setup({ caller, target, another = true, quotes = false, writeError }: { caller?: Caller; target?: Target; another?: boolean; quotes?: boolean; writeError?: unknown }) {
  const transaction = vi.fn(async (statements: Statement[]): Promise<Row[][]> => {
    if (statements[0].text === CALLER_SESSION_SQL) {
      if (!caller) return [[], []]
      return [[{ id: ME }], [{ active: true, is_superuser: false, manages_carpenters: caller.rola === 'admin', ...caller }]]
    }
    if (writeError) throw writeError
    return statements.map((s) => (s.text === CREATE_PROFILE_SQL ? [{ id: OTHER }] : []))
  })
  const query = vi.fn(async (text: string): Promise<Row[]> => {
    if (text === TARGET_SQL) return target ? [{ id: OTHER, is_active: true, trashed: false, is_superuser: false, ...target }] : []
    if (text === OTHER_ACTIVE_ADMIN_SQL || text === OTHER_SUPERUSER_SQL) return [{ found: another }]
    if (text === HAS_QUOTES_SQL) return [{ found: quotes }]
    if (writeError) throw writeError
    return []
  })
  const sql = { query, transaction } as unknown as Sql
  return { query, transaction, handle: createHandler(() => sql) }
}

function post(body: unknown, { cookie = 'sid=abc', method = 'POST' }: { cookie?: string | null; method?: string } = {}) {
  const headers = new Headers({ 'Content-Type': 'application/json', Origin: ORIGIN })
  if (cookie) headers.set('Cookie', cookie)
  return new Request(`${ORIGIN}/api/admin-users`, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body) })
}

async function send(fake: ReturnType<typeof setup>, body: unknown, init?: Parameters<typeof post>[1]) {
  const response = await fake.handle(post(body, init), env)
  return [response.status, (await response.json()).error] as const
}

const writes = (fake: ReturnType<typeof setup>) => fake.transaction.mock.calls.slice(1).map(([statements]) => statements.map((s) => s.text))

describe('worker admin-users route', () => {
  it('identifies the caller by session cookie and runs has_permission under its claims in one transaction', async () => {
    const fake = setup({ caller: { rola: 'admin' } })
    expect(await send(fake, { action: 'list', role: 'stolarz' })).toEqual([200, undefined])
    const [statements] = fake.transaction.mock.calls[0]
    expect(statements.map((s) => s.text)).toEqual([CALLER_SESSION_SQL, CALLER_SQL])
    expect(statements[0].params).toEqual([await hashToken('abc')])
    expect(CALLER_SQL).toContain("has_permission('carpenters.manage')")
  })

  it('refuses a missing or unknown session, a wrong method and a missing configuration', async () => {
    expect(await send(setup({}), { action: 'list', role: 'stolarz' }, { cookie: null })).toEqual([401, 'not_authenticated'])
    expect(await send(setup({}), { action: 'list', role: 'stolarz' })).toEqual([401, 'not_authenticated'])
    expect(await send(setup({ caller: { rola: 'admin' } }), 'not json')).toEqual([400, 'invalid'])
    expect((await setup({}).handle(post(null, { method: 'GET' }), env)).status).toBe(405)
    expect((await setup({}).handle(post({}), {})).status).toBe(503)
  })

  it('hides superusers before any other guard', async () => {
    const fake = setup({ caller: { rola: 'admin' }, target: { id: ME, rola: 'admin', is_superuser: true } })
    expect(await send(fake, { action: 'set_active', user_id: ME, active: false })).toEqual([404, 'not_found'])
  })

  it('checks self, then permission, then the trash, then the password length', async () => {
    const carpenter = { rola: 'stolarz' }
    expect(await send(setup({ caller: carpenter, target: { id: ME, rola: 'stolarz' } }), { action: 'delete', user_id: ME })).toEqual([409, 'self'])
    expect(await send(setup({ caller: carpenter, target: { rola: 'stolarz', trashed: true } }), { action: 'delete', user_id: OTHER })).toEqual([403, 'forbidden'])
    const admin = { rola: 'admin' }
    expect(await send(setup({ caller: admin, target: { rola: 'stolarz', trashed: true } }), { action: 'set_password', user_id: OTHER, password: 'x' })).toEqual([404, 'not_found'])
    expect(await send(setup({ caller: admin, target: { rola: 'stolarz' } }), { action: 'set_password', user_id: OTHER, password: '1234567' })).toEqual([400, 'weak_password'])
  })

  it('keeps the last active admin and the last superuser, the latter ahead of the self check', async () => {
    const lastAdmin = setup({ caller: { rola: 'admin' }, target: { rola: 'admin' }, another: false })
    expect(await send(lastAdmin, { action: 'set_active', user_id: OTHER, active: false })).toEqual([409, 'last_admin'])
    expect(writes(lastAdmin)).toEqual([])
    const lastSuperuser = setup({ caller: { rola: 'admin', is_superuser: true }, target: { id: ME, rola: 'admin', is_superuser: true }, another: false })
    expect(await send(lastSuperuser, { action: 'set_superuser', user_id: ME, superuser: false })).toEqual([409, 'last_superuser'])
  })

  it('ends the sessions of a deactivated, trashed or re-passworded account', async () => {
    const admin = { rola: 'admin' }
    const deactivated = setup({ caller: admin, target: { rola: 'stolarz' } })
    expect(await send(deactivated, { action: 'set_active', user_id: OTHER, active: false })).toEqual([200, undefined])
    expect(writes(deactivated)[0]).toEqual(expect.arrayContaining([BAN_SQL, END_SESSIONS_SQL]))
    const trashed = setup({ caller: admin, target: { rola: 'stolarz' } })
    expect(await send(trashed, { action: 'delete', user_id: OTHER })).toEqual([200, undefined])
    expect(writes(trashed)[0]).toEqual(expect.arrayContaining([BAN_SQL, END_SESSIONS_SQL]))
    const reset = setup({ caller: admin, target: { rola: 'stolarz' } })
    expect(await send(reset, { action: 'set_password', user_id: OTHER, password: 'Nowe-haslo-987' })).toEqual([200, undefined])
    expect(writes(reset)[0]).toEqual([SET_PASSWORD_SQL, END_SESSIONS_SQL])
  })

  it('maps unique and foreign key violations to email_exists and has_data', async () => {
    const duplicate = setup({ caller: { rola: 'admin' }, writeError: Object.assign(new Error('dup'), { code: '23505' }) })
    expect(await send(duplicate, { action: 'create', role: 'stolarz', email: 'a@b.pl', password: 'Haslo-123' })).toEqual([409, 'email_exists'])
    const referenced = setup({ caller: { rola: 'admin' }, target: { rola: 'stolarz', trashed: true }, writeError: Object.assign(new Error('fk'), { code: '23503' }) })
    expect(await send(referenced, { action: 'purge', user_id: OTHER })).toEqual([409, 'has_data'])
    expect(await send(setup({ caller: { rola: 'admin' }, target: { rola: 'stolarz' }, quotes: true }), { action: 'delete', user_id: OTHER })).toEqual([409, 'has_data'])
  })
})
