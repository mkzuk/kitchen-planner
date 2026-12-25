import { beforeAll, expect, test } from 'vitest'
import { PRODUCTION_COLUMNS } from '../../src/admin/production/api'
import { QUOTE_COLUMNS } from '../../src/admin/quotes/api'
import { adminClient, createTestUser, signedInClient } from './helpers'

let admin: Awaited<ReturnType<typeof signedInClient>>

beforeAll(async () => {
  const user = await createTestUser()
  await adminClient().from('profiles').update({ rola: 'admin' }).eq('id', user.id)
  admin = await signedInClient(user.email, user.password)
})

test('the app selects on projects and realizations resolve every embed', async () => {
  expect((await admin.from('quotes').select(QUOTE_COLUMNS).limit(1)).error).toBeNull()
  expect((await admin.from('quotes').select(PRODUCTION_COLUMNS).limit(1)).error).toBeNull()
  const id = (await admin.rpc('create_quote', { p_name: `Selekt ${crypto.randomUUID()}` })).data as string
  const { data, error } = await admin.from('quotes').select(QUOTE_COLUMNS).eq('id', id).single()
  expect(error).toBeNull()
  expect(data).toMatchObject({ quote_services: [], quote_panels: [] })
})
