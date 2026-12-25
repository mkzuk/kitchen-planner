import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, mountingFor, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient

const create = async (labels?: unknown) =>
  admin.rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: 'lower',
    p_width_mm: 600,
    p_depth_mm: 510,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
    p_accessories: await mountingFor('lower'),
    ...(labels === undefined ? {} : { p_labels: labels }),
  })
const labelsOf = async (id: string) => (await admin.from('cabinets').select('labels').eq('id', id).single()).data!.labels

beforeAll(async () => {
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('cabinet labels', () => {
  test('a cabinet keeps its functional labels, which can be changed later; unknown labels are refused', async () => {
    const { data: plain } = await create()
    expect(await labelsOf(plain)).toEqual([])
    const { data: id, error } = await create(['Zlew', 'Szuflady'])
    expect(error).toBeNull()
    expect(await labelsOf(id)).toEqual(['Zlew', 'Szuflady'])
    expect((await admin.from('cabinets').update({ labels: ['Narożna'] }).eq('id', id)).error).toBeNull()
    expect(await labelsOf(id)).toEqual(['Narożna'])
    expect((await create(['Pralka'])).error).not.toBeNull()
    expect((await admin.from('cabinets').update({ labels: ['Pralka'] }).eq('id', id)).error).not.toBeNull()
  })

  test('only cabinets.edit changes labels', async () => {
    const { data: id } = await create(['Zlew'])
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    await service().from('user_permissions').insert({ user_id: user.id, permission: 'cabinets.edit', enabled: false })
    const carpenter = await signedInClient(user.email, user.password)
    await carpenter.from('cabinets').update({ labels: ['AGD'] }).eq('id', id)
    expect(await labelsOf(id)).toEqual(['Zlew'])
  })
})
