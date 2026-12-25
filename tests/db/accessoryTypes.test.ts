import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { accessoryTypeId, adminClient, createTestUser, ensureSharedDefaults, newAccessory, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
const door = [{ kind: 'door', leaf_count: 1, items: [] }]

let admin: SupabaseClient

const createCabinet = (type: string, accessories: { accessory_id: string; quantity: number }[]) =>
  admin.rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: type,
    p_width_mm: 600,
    p_depth_mm: 350,
    p_sections: door,
    p_accessories: accessories,
  })

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('accessory types', () => {
  test('only legs and hangers carry a code and cannot be renamed or deleted; other types can be added and removed while unused', async () => {
    const { data: coded } = await admin.from('accessory_types').select('code, name').not('code', 'is', null).order('name')
    expect(coded).toEqual([
      { code: 'legs', name: 'Nogi' },
      { code: 'hanger', name: 'Zawieszka' },
    ])
    const { data: plain } = await admin.from('accessory_types').select('name').is('code', null).in('name', ['Zawias', 'Uchwyt', 'Prowadnica'])
    expect(plain).toHaveLength(3)
    const legs = await accessoryTypeId('legs')
    expect((await admin.from('accessory_types').update({ name: 'Nóżki' }).eq('id', legs)).error).not.toBeNull()
    await admin.from('accessory_types').delete().eq('id', legs)
    expect((await admin.from('accessory_types').select('id').eq('id', legs)).data).toHaveLength(1)
    expect((await admin.from('accessory_types').insert({ name: 'Nogi' })).error?.code).toBe('23505')
    expect((await admin.from('accessory_types').insert({ name: 'Hack', code: 'legs' })).error).not.toBeNull()

    const { data: own, error } = await admin.from('accessory_types').insert({ name: unique('Listwa') }).select('id').single()
    expect(error).toBeNull()
    await newAccessory('legs', { type_id: own!.id })
    expect((await admin.from('accessory_types').delete().eq('id', own!.id)).error?.code).toBe('23503')
    const { data: spare } = await admin.from('accessory_types').insert({ name: unique('Oświetlenie') }).select('id').single()
    expect((await admin.from('accessory_types').delete().eq('id', spare!.id)).error).toBeNull()
    expect((await admin.from('accessory_types').select('id').eq('id', spare!.id)).data).toEqual([])
  })

  test('carpenters read the types but add them only with the accessories permission', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const carpenter = await signedInClient(user.email, user.password)
    expect((await carpenter.from('accessory_types').select('id').not('code', 'is', null)).data).toHaveLength(2)
    expect((await carpenter.from('accessory_types').insert({ name: unique('Hack') })).error).not.toBeNull()
  })

  test('every accessory has a type, which can change only while no cabinet uses the accessory', async () => {
    expect((await admin.from('accessories').insert({ name: unique('Bez typu'), price: 1 })).error?.code).toBe('23502')
    const legs = await newAccessory('legs')
    expect((await admin.from('accessories').update({ type_id: await accessoryTypeId('handle') }).eq('id', legs)).error).toBeNull()
    expect((await admin.from('accessories').update({ type_id: await accessoryTypeId('legs') }).eq('id', legs)).error).toBeNull()
    expect((await createCabinet('lower', [{ accessory_id: legs, quantity: 4 }])).error).toBeNull()
    expect((await admin.from('accessories').update({ type_id: await accessoryTypeId('handle') }).eq('id', legs)).error?.code).toBe('23514')
  })

  test('no accessory is left without a type and starter legs, hangers and handles exist', async () => {
    expect((await service().from('accessories').select('id').is('type_id', null)).data).toEqual([])
    for (const code of ['legs', 'hanger', 'handle'] as const) {
      const { data } = await service().from('accessories').select('id').eq('type_id', await accessoryTypeId(code))
      expect(data!.length).toBeGreaterThan(0)
    }
  })
})

describe('legs and hangers by cabinet type', () => {
  test('lower and tall cabinets need 2 or 4 legs and no hangers', async () => {
    const legs = await newAccessory('legs')
    const hanger = await newAccessory('hanger')
    for (const type of ['lower', 'tall']) {
      expect((await createCabinet(type, [])).error?.code).toBe('23514')
      expect((await createCabinet(type, [{ accessory_id: legs, quantity: 3 }])).error?.code).toBe('23514')
      expect((await createCabinet(type, [{ accessory_id: legs, quantity: 4 }, { accessory_id: hanger, quantity: 2 }])).error?.code).toBe('23514')
      expect((await createCabinet(type, [{ accessory_id: legs, quantity: 2 }])).error).toBeNull()
      expect((await createCabinet(type, [{ accessory_id: legs, quantity: 4 }])).error).toBeNull()
    }
    const otherLegs = await newAccessory('legs')
    expect((await createCabinet('lower', [{ accessory_id: legs, quantity: 2 }, { accessory_id: otherLegs, quantity: 2 }])).error?.code).toBe('23514')
  })

  test('upper cabinets need one set of hangers and no legs; toppers have neither', async () => {
    const legs = await newAccessory('legs')
    const hanger = await newAccessory('hanger')
    const hinge = await newAccessory('hinge')
    expect((await createCabinet('upper', [{ accessory_id: hinge, quantity: 2 }])).error?.code).toBe('23514')
    expect((await createCabinet('upper', [{ accessory_id: hanger, quantity: 4 }])).error?.code).toBe('23514')
    expect((await createCabinet('upper', [{ accessory_id: hanger, quantity: 2 }])).error?.code).toBe('23514')
    expect((await createCabinet('upper', [{ accessory_id: hanger, quantity: 1 }, { accessory_id: legs, quantity: 4 }])).error?.code).toBe('23514')
    expect((await createCabinet('upper', [{ accessory_id: hanger, quantity: 1 }, { accessory_id: hinge, quantity: 2 }])).error).toBeNull()
    expect((await createCabinet('topper', [{ accessory_id: legs, quantity: 4 }])).error?.code).toBe('23514')
    expect((await createCabinet('topper', [{ accessory_id: hanger, quantity: 1 }])).error?.code).toBe('23514')
    expect((await createCabinet('topper', [{ accessory_id: hinge, quantity: 2 }])).error).toBeNull()
  })

  test('every stored cabinet already has the legs or hangers its type needs', async () => {
    const { data } = await service().from('cabinets').select('cabinet_type, cabinet_accessories(accessories(accessory_types(code)))')
    const missing = data!.filter((c) => {
      const codes = c.cabinet_accessories.map((ca) => (ca.accessories as unknown as { accessory_types: { code: string | null } }).accessory_types.code)
      return c.cabinet_type === 'upper' || c.cabinet_type === 'overhead' ? !codes.includes('hanger') : !['topper', 'dishwasher'].includes(c.cabinet_type) && !codes.includes('legs')
    })
    expect(missing).toEqual([])
  })
})
