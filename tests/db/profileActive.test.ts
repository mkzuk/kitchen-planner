import { expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, signedInClient } from './helpers'

test('deactivated admin loses every permission immediately', async () => {
  const email = `admin-${crypto.randomUUID()}@example.com`
  const { userId } = await seedAdmin(adminClient(), email, 'Haslo-123456')
  const client = await signedInClient(email, 'Haslo-123456')
  expect(((await client.rpc('my_permissions')).data as string[]).length).toBe(16)
  await adminClient().from('profiles').update({ is_active: false }).eq('id', userId)
  expect((await client.rpc('my_permissions')).data).toEqual([])
  expect((await client.rpc('has_permission', { p: 'settings.view' })).data).toBe(false)
  expect((await client.from('accessories').select('id')).data).toEqual([])
  await adminClient().from('profiles').update({ is_active: true }).eq('id', userId)
  expect((await client.rpc('has_permission', { p: 'settings.view' })).data).toBe(true)
})

test('deactivated carpenter cannot read accessory names either', async () => {
  const email = `stolarz-${crypto.randomUUID()}@example.com`
  const { data: user } = await adminClient().auth.admin.createUser({ email, password: 'Haslo-123456', email_confirm: true })
  await adminClient().from('profiles').update({ rola: 'stolarz' }).eq('id', user.user!.id)
  const client = await signedInClient(email, 'Haslo-123456')
  expect(((await client.from('accessory_names').select('id')).data ?? []).length).toBeGreaterThan(0)
  await adminClient().from('profiles').update({ is_active: false }).eq('id', user.user!.id)
  expect((await client.from('accessory_names').select('id')).data).toEqual([])
})
