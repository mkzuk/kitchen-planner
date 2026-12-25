import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { accessoryTypeId, adminClient, createTestUser, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let runnerId: string
let inactiveId: string

async function carpenter() {
  const user = await createTestUser()
  await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
  return signedInClient(user.email, user.password)
}

const setDefault = (permission: string, enabled: boolean) =>
  service().from('role_permissions').upsert({ permission, enabled }, { onConflict: 'permission' })

async function newAccessory(is_active = true) {
  const { data, error } = await service().from('accessories').insert({ type_id: await accessoryTypeId('runner'), name: unique('Prowadnica'), price: 100, is_active }).select('id').single()
  if (error) throw error
  return data.id as string
}

const create = (client: SupabaseClient, name: string, accessories: { accessory_id: string; quantity: number }[], back = 84) =>
  client.rpc('create_drawer', { p_name: name, p_back_height_mm: back, p_accessories: accessories })

beforeAll(async () => {
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
  runnerId = await newAccessory()
  inactiveId = await newAccessory(false)
})

beforeEach(async () => {
  await setDefault('cabinets.edit', false)
  await setDefault('settings.view', true)
})

describe('drawers', () => {
  test('admin creates a drawer with accessories atomically', async () => {
    const name = unique('Szuflada')
    const { data: id, error } = await create(admin, name, [{ accessory_id: runnerId, quantity: 2 }], 199)
    expect(error).toBeNull()
    const drawer = await admin.from('drawers').select('name, back_height_mm, is_active, drawer_accessories(accessory_id, quantity)').eq('id', id).single()
    expect(drawer.data).toEqual({ name, back_height_mm: 199, is_active: true, drawer_accessories: [{ accessory_id: runnerId, quantity: 2 }] })
  })

  test('a drawer is a BOX drawer unless it is created as a wooden box on one of the four slides', async () => {
    const read = async (id: string) => (await admin.from('drawers').select('kind, slide, back_height_mm').eq('id', id).single()).data
    const wooden = (kind: unknown, slide: unknown) => admin.rpc('create_drawer', { p_name: unique('Skrzynkowa'), p_back_height_mm: 199, p_accessories: [], p_kind: kind, p_slide: slide })
    const { data: box } = await create(admin, unique('Szuflada'), [])
    expect(await read(box)).toEqual({ kind: 'box', slide: null, back_height_mm: 84 })
    const { data: explicit, error: explicitError } = await wooden('box', null)
    expect(explicitError).toBeNull()
    expect(await read(explicit)).toEqual({ kind: 'box', slide: null, back_height_mm: 199 })
    for (const slide of ['tandem', 'movento', 'ball', 'roller']) {
      const { data: id, error } = await wooden('wooden', slide)
      expect(error, slide).toBeNull()
      expect(await read(id)).toEqual({ kind: 'wooden', slide, back_height_mm: 199 })
    }
    for (const [kind, slide] of [['wooden', null], ['box', 'tandem'], ['wooden', 'blum'], ['metal', null], ['metal', 'tandem']]) {
      expect((await wooden(kind, slide)).error?.code, `${kind}/${slide}`).toBe('23514')
    }
    const plain = await service().from('drawers').insert({ name: unique('Szuflada'), back_height_mm: 84 }).select('kind, slide').single()
    expect(plain.data).toEqual({ kind: 'box', slide: null })
    expect((await service().from('drawers').insert({ name: unique('Szuflada'), back_height_mm: 84, slide: 'ball' })).error?.code).toBe('23514')
    expect((await service().from('drawers').insert({ name: unique('Szuflada'), back_height_mm: 84, kind: 'wooden' })).error?.code).toBe('23514')
    expect((await admin.from('drawers').update({ kind: 'wooden', slide: 'ball' }).eq('id', box)).error).not.toBeNull()
  })

  test('duplicate name is rejected case-insensitively', async () => {
    const name = unique('Szuflada')
    expect((await create(admin, name, [])).error).toBeNull()
    expect((await create(admin, name.toUpperCase(), [])).error?.code).toBe('23505')
  })

  test('invalid input is rejected and nothing is saved', async () => {
    const name = unique('Szuflada')
    expect((await create(admin, name, [{ accessory_id: inactiveId, quantity: 1 }])).error).not.toBeNull()
    expect((await create(admin, name, [{ accessory_id: runnerId, quantity: 0 }])).error).not.toBeNull()
    expect((await create(admin, name, [], 20)).error?.code).toBe('23514')
    expect((await create(admin, `  ${name}`, [])).error?.code).toBe('23514')
    expect((await admin.from('drawers').select('id').eq('name', name)).data).toHaveLength(0)
  })

  test('drawers are immutable except for the active flag', async () => {
    const { data: id } = await create(admin, unique('Szuflada'), [{ accessory_id: runnerId, quantity: 1 }])
    expect((await admin.from('drawers').update({ back_height_mm: 199 }).eq('id', id)).error).not.toBeNull()
    expect((await admin.from('drawers').update({ name: unique('Inna') }).eq('id', id)).error).not.toBeNull()
    expect((await admin.from('drawer_accessories').insert({ drawer_id: id, accessory_id: inactiveId, quantity: 1 })).error).not.toBeNull()
    expect((await admin.from('drawer_accessories').update({ quantity: 5 }).eq('drawer_id', id)).error).not.toBeNull()
    expect((await admin.from('drawers').update({ is_active: false }).eq('id', id).select()).data).toHaveLength(1)
  })

  test('carpenter access follows permissions', async () => {
    const name = unique('Szuflada')
    await create(admin, name, [])
    const client = await carpenter()
    expect((await client.from('drawers').select('name').eq('name', name)).data).toHaveLength(1)
    expect((await create(client, unique('Hack'), [])).error).not.toBeNull()
    await setDefault('cabinets.edit', true)
    expect((await create(client, unique('Stolarz'), [])).error).toBeNull()
    await setDefault('settings.view', false)
    await setDefault('cabinets.edit', false)
    expect((await client.from('drawers').select('name').eq('name', name)).data).toHaveLength(0)
  })

  test('accessory used in a drawer cannot be deleted; deleting the drawer marks it and frees the accessory', async () => {
    const accessory = await newAccessory()
    const { data: id } = await create(admin, unique('Szuflada'), [{ accessory_id: accessory, quantity: 1 }])
    expect((await admin.from('accessories').delete().eq('id', accessory)).error?.code).toBe('23503')
    expect((await admin.from('drawers').delete().eq('id', id)).error).toBeNull()
    expect((await admin.from('drawers').select('id').eq('id', id)).data).toEqual([])
    expect((await service().from('drawers').select('deleted_at').eq('id', id).single()).data?.deleted_at).not.toBeNull()
    expect((await service().from('drawer_accessories').select('drawer_id').eq('drawer_id', id)).data).toHaveLength(1)
    expect((await admin.from('accessories').delete().eq('id', accessory)).error).toBeNull()
    expect((await admin.from('accessories').select('id').eq('id', accessory)).data).toEqual([])
  })
})

describe('drawers for cabinet editors without settings.view', () => {
  test('cabinets.edit alone is enough to see accessory names and prices', async () => {
    const name = unique('Szuflada')
    await create(admin, name, [{ accessory_id: runnerId, quantity: 1 }])
    await setDefault('cabinets.edit', true)
    await setDefault('settings.view', false)
    const client = await carpenter()
    const { data } = await client.from('drawers').select('name, drawer_accessories(quantity, accessories(name, price))').eq('name', name).single()
    expect(data!.drawer_accessories).toEqual([{ quantity: 1, accessories: { name: expect.any(String), price: 100 } }])
    expect((await client.from('accessories').select('id').eq('id', runnerId)).data).toHaveLength(1)
    await setDefault('cabinets.edit', false)
    await setDefault('settings.view', true)
  })
})
