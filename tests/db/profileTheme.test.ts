import { expect, test } from 'vitest'
import { adminClient, createTestUser, signedInClient } from './helpers'

test('user can change own theme only', async () => {
  const a = await createTestUser()
  const b = await createTestUser()
  const client = await signedInClient(a.email, a.password)
  expect((await client.from('profiles').update({ theme: 'dark' }).eq('id', a.id)).error).toBeNull()
  const own = await adminClient().from('profiles').select('theme, rola').eq('id', a.id).single()
  expect(own.data).toEqual({ theme: 'dark', rola: null })
  expect((await client.from('profiles').update({ rola: 'admin' }).eq('id', a.id)).error).not.toBeNull()
  const other = await client.from('profiles').update({ theme: 'dark' }).eq('id', b.id).select()
  expect(other.data ?? []).toHaveLength(0)
  expect((await adminClient().from('profiles').select('theme').eq('id', b.id).single()).data!.theme).toBe('stolarz')
  expect((await client.from('profiles').update({ theme: 'neon' }).eq('id', a.id)).error?.code).toBe('23514')
})
