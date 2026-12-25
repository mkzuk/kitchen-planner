import { describe, expect, test } from 'vitest'
import { adminClient, createTestUser, signedInClient } from './helpers'

async function profileOf(id: string) {
  const { data, error } = await adminClient().from('profiles').select('*').eq('id', id).single()
  if (error) throw error
  return data
}

describe('profiles', () => {
  test('creates profile without role for new user', async () => {
    const user = await createTestUser()
    const profile = await profileOf(user.id)
    expect(profile.rola).toBeNull()
    expect(profile.email).toBe(user.email)
  })

  test('user reads only own profile', async () => {
    const a = await createTestUser()
    await createTestUser()
    const client = await signedInClient(a.email, a.password)
    const { data, error } = await client.from('profiles').select('*')
    expect(error).toBeNull()
    expect(data).toHaveLength(1)
    expect(data![0].id).toBe(a.id)
  })

  test('user cannot change own role', async () => {
    const a = await createTestUser()
    const client = await signedInClient(a.email, a.password)
    await client.from('profiles').update({ rola: 'admin' }).eq('id', a.id)
    expect((await profileOf(a.id)).rola).toBeNull()
  })

  test('user cannot insert or delete profiles', async () => {
    const a = await createTestUser()
    const client = await signedInClient(a.email, a.password)
    const insert = await client.from('profiles').insert({ id: crypto.randomUUID(), email: 'x@example.com', rola: 'admin' })
    expect(insert.error).not.toBeNull()
    await client.from('profiles').delete().eq('id', a.id)
    expect(await profileOf(a.id)).toMatchObject({ id: a.id })
  })
})
