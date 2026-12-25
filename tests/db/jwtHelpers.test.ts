import { describe, expect, test } from 'vitest'
import { adminClient, createTestUser, signedInClient, testDb } from './helpers'

const unique = (label: string) => `${label} ${crypto.randomUUID()}`

async function helpersWith(settings: Record<string, string>): Promise<{ role: string | null; email: string | null }> {
  const client = await testDb().connect()
  try {
    await client.query('begin')
    for (const [name, value] of Object.entries(settings)) await client.query('select set_config($1, $2, true)', [name, value])
    const { rows } = await client.query('select public.jwt_role() as role, public.jwt_email() as email')
    await client.query('commit')
    return rows[0]
  } finally {
    client.release()
  }
}

const createCabinet = (client: ReturnType<typeof adminClient>) =>
  client.rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: 'topper',
    p_width_mm: 600,
    p_depth_mm: 510,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
    p_accessories: [],
  })

describe('own JWT helpers', () => {
  test('read role and email from the request claims', async () => {
    expect(await helpersWith({ 'request.jwt.claims': JSON.stringify({ role: 'authenticated', email: 'a@example.com' }) })).toEqual({
      role: 'authenticated',
      email: 'a@example.com',
    })
  })

  test('return null when the claims are missing or empty', async () => {
    expect(await helpersWith({})).toEqual({ role: null, email: null })
    expect(await helpersWith({ 'request.jwt.claims': '' })).toEqual({ role: null, email: null })
    expect(await helpersWith({ 'request.jwt.claims': '{}' })).toEqual({ role: null, email: null })
  })

  test('prefer the legacy single-claim settings, like auth.role() and auth.email()', async () => {
    const settings = {
      'request.jwt.claim.role': 'service_role',
      'request.jwt.claim.email': 'legacy@example.com',
      'request.jwt.claims': JSON.stringify({ role: 'authenticated', email: 'a@example.com' }),
    }
    expect(await helpersWith(settings)).toEqual({ role: 'service_role', email: 'legacy@example.com' })
  })

  test('see the claims PostgREST sets for the service key and for a signed-in user', async () => {
    expect((await adminClient().rpc('jwt_role')).data).toBe('service_role')
    const user = await createTestUser()
    const client = await signedInClient(user.email, user.password)
    expect((await client.rpc('jwt_role')).data).toBe('authenticated')
    expect((await client.rpc('jwt_email')).data).toBe(user.email)
  })

  test('a service-role-guarded RPC still lets the service role in and keeps others out', async () => {
    expect((await createCabinet(adminClient())).error).toBeNull()
    const user = await createTestUser()
    expect((await createCabinet(await signedInClient(user.email, user.password))).error?.code).toBe('42501')
  })

  test('no public function or policy calls auth.role() or auth.email()', async () => {
    const { rows } = await testDb().query(
      `select coalesce(json_agg(name order by name), '[]') as names from (
        select p.oid::regprocedure::text as name from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'auth\\.(role|email)\\s*\\('
        union all
        select format('policy %s on %I.%I', policyname, schemaname, tablename) from pg_policies
        where concat(qual, ' ', with_check) ~ 'auth\\.(role|email)\\s*\\('
      ) refs`,
    )
    expect(rows[0].names).toEqual([])
  })
})
