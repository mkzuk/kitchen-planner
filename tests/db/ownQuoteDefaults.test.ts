import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { adminClient, createTestUser, ensureSharedDefaults, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let carpenter: SupabaseClient
let carpenterId: string
let other: SupabaseClient

const grant = (userId: string, permission: string, enabled: boolean) =>
  service().from('user_permissions').upsert({ user_id: userId, permission, enabled }, { onConflict: 'user_id,permission' })

async function newCarpenter() {
  const user = await createTestUser()
  await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  await grant(user.id, 'quotes.own', true)
  return { id: user.id, client: await signedInClient(user.email, user.password) }
}

const newQuoteValues = async (client: SupabaseClient) => {
  const { data: id, error } = await client.rpc('create_quote', { p_name: unique('Kuchnia') })
  if (error) throw error
  return (await service().from('quotes').select('coefficient, lower_height_mm, panel_cutting_price, installation_pct').eq('id', id).single()).data
}

beforeAll(async () => {
  await ensureSharedDefaults()
  await service().from('furniture_settings').update({ quote_coefficient: 2.5, lower_height_mm: 720, panel_cutting_price: 4, installation_pct: 12 }).eq('id', true)
  const a = await newCarpenter()
  carpenter = a.client
  carpenterId = a.id
  other = (await newCarpenter()).client
})

describe('own quote defaults', () => {
  test('a carpenter with settings.own starts new projects from their own defaults, falling back to the shared ones', async () => {
    await grant(carpenterId, 'settings.own', true)
    expect((await carpenter.from('user_quote_defaults').upsert({ user_id: carpenterId, quote_coefficient: 3.1, panel_cutting_price: 6.5 })).error).toBeNull()
    expect(await newQuoteValues(carpenter)).toEqual({ coefficient: 3.1, lower_height_mm: 720, panel_cutting_price: 6.5, installation_pct: 12 })
    expect(await newQuoteValues(other)).toEqual({ coefficient: 2.5, lower_height_mm: 720, panel_cutting_price: 4, installation_pct: 12 })
    expect((await carpenter.from('furniture_settings').select('quote_coefficient').eq('id', true).single()).data).toEqual({ quote_coefficient: 2.5 })
  })

  test('without settings.own the own defaults are neither used nor editable', async () => {
    await grant(carpenterId, 'settings.own', true)
    await carpenter.from('user_quote_defaults').upsert({ user_id: carpenterId, quote_coefficient: 3.1 })
    await grant(carpenterId, 'settings.own', false)
    expect((await newQuoteValues(carpenter))!.coefficient).toBe(2.5)
    expect((await carpenter.from('user_quote_defaults').select('quote_coefficient')).data).toEqual([])
    expect((await carpenter.from('user_quote_defaults').upsert({ user_id: carpenterId, quote_coefficient: 4 })).error).not.toBeNull()
  })

  test('each user sees and changes only their own defaults, within the shared limits', async () => {
    await grant(carpenterId, 'settings.own', true)
    expect((await carpenter.from('user_quote_defaults').upsert({ user_id: carpenterId, lower_height_mm: 50 })).error).not.toBeNull()
    expect((await carpenter.from('user_quote_defaults').upsert({ user_id: carpenterId, installation_pct: 101 })).error).not.toBeNull()
    const stranger = await createTestUser()
    expect((await carpenter.from('user_quote_defaults').insert({ user_id: stranger.id, quote_coefficient: 2 })).error).not.toBeNull()
    expect((await other.from('user_quote_defaults').select('user_id')).data).toEqual([])
    expect((await carpenter.from('user_quote_defaults').delete().eq('user_id', carpenterId)).error).toBeNull()
    expect((await newQuoteValues(carpenter))!.coefficient).toBe(2.5)
  })
})
