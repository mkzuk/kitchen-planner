import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import { initDatabase } from '../../src/lib/initDatabase'
import { adminClient } from './helpers'

const service = () => adminClient()
const STARTER_ACCESSORIES = ['Zawias CLIP TOP standard', 'Zawias CLIP TOP Blumotion', 'Uchwyt wiercony']
const STARTER_PLATES = ['Płyta 18 mm (45 zł/m²)', 'Płyta 18 mm droższa (90 zł/m²)']
const STARTER_WORKTOPS = ['Blat 600 × 38 mm', 'Blat 920 × 38 mm']
const STARTER_DRAWERS = ['Szuflada niska Blum', 'Szuflada wysoka Blum']
const STARTER_CABINETS = ['D60 – 1 front, 1 półka', 'D60 – 3 szuflady wysokie', 'G50 – 1 front, 2 półki', 'S60 – 2 fronty, półki']

async function wipe() {
  await service().from('cabinets').delete().in('name', STARTER_CABINETS)
  await service().from('drawers').delete().in('name', STARTER_DRAWERS)
  await service().from('init_markers').delete().neq('key', '')
  await service().from('furniture_settings').delete().eq('id', true)
  await service().from('role_permissions').delete().neq('permission', '')
  await service().from('accessories').delete().in('name', STARTER_ACCESSORIES)
  await service().from('plate_categories').delete().in('name', STARTER_PLATES)
  await service().from('worktop_categories').delete().in('name', STARTER_WORKTOPS)
}

beforeEach(wipe)
afterAll(async () => {
  await wipe()
  await initDatabase(service())
})

describe('initDatabase', () => {
  test('first run creates settings, permissions and catalogue', async () => {
    expect(await initDatabase(service())).toEqual({ settingsCreated: true, permissionsAdded: 16, catalogueSeeded: true, worktopsSeeded: true, drawersSeeded: true, cabinetsSeeded: true })
    const { data } = await service().from('accessories').select('price, vat_rate').eq('name', 'Zawias CLIP TOP standard').single()
    expect(Number(data!.price)).toBe(6)
    expect(Number(data!.vat_rate)).toBe(23)
    const settings = await service().from('furniture_settings').select('quote_coefficient').single()
    expect(Number(settings.data!.quote_coefficient)).toBe(2.5)
    const plates = await service().from('plate_categories').select('name, price').in('name', STARTER_PLATES)
    expect(plates.data).toHaveLength(2)
    const worktops = await service().from('worktop_categories').select('name, price').in('name', STARTER_WORKTOPS)
    expect(worktops.data).toHaveLength(2)
  })

  test('starter accessories carry their types, including handles; legs and hangers come from the price list', async () => {
    await initDatabase(service())
    const { data } = await service().from('accessories').select('name, price, accessory_types(name)').in('name', STARTER_ACCESSORIES).order('name')
    expect(data!.map((a) => [a.name, Number(a.price), (a.accessory_types as unknown as { name: string }).name])).toEqual([
      ['Uchwyt wiercony', 14, 'Uchwyt'],
      ['Zawias CLIP TOP Blumotion', 20, 'Zawias'],
      ['Zawias CLIP TOP standard', 6, 'Zawias'],
    ])
  })

  test('second run changes nothing', async () => {
    await initDatabase(service())
    expect(await initDatabase(service())).toEqual({ settingsCreated: false, permissionsAdded: 0, catalogueSeeded: false, worktopsSeeded: false, drawersSeeded: false, cabinetsSeeded: false })
  })

  test('does not restore a deleted starter item or overwrite edited values', async () => {
    await initDatabase(service())
    await service().from('plate_categories').delete().eq('name', 'Płyta 18 mm droższa (90 zł/m²)')
    await service().from('furniture_settings').update({ vat_plates: 8 }).eq('id', true)
    await service().from('role_permissions').update({ enabled: false }).eq('permission', 'quotes.own')
    await initDatabase(service())
    expect((await service().from('plate_categories').select('id').eq('name', 'Płyta 18 mm droższa (90 zł/m²)')).data).toHaveLength(0)
    const settings = await service().from('furniture_settings').select('vat_plates').single()
    expect(Number(settings.data!.vat_plates)).toBe(8)
    const perm = await service().from('role_permissions').select('enabled').eq('permission', 'quotes.own').single()
    expect(perm.data!.enabled).toBe(false)
  })

  test('restores a missing permission default', async () => {
    await initDatabase(service())
    await service().from('role_permissions').delete().eq('permission', 'settings.view')
    const result = await initDatabase(service())
    expect(result.permissionsAdded).toBe(1)
    const perm = await service().from('role_permissions').select('enabled').eq('permission', 'settings.view').single()
    expect(perm.data!.enabled).toBe(true)
  })
  test('worktops are seeded once even when the starter catalogue was already applied', async () => {
    await initDatabase(service())
    await service().from('init_markers').delete().eq('key', 'starter_worktops_v1')
    await service().from('worktop_categories').delete().in('name', STARTER_WORKTOPS)
    const result = await initDatabase(service())
    expect(result).toMatchObject({ catalogueSeeded: false, worktopsSeeded: true })
    expect((await service().from('worktop_categories').select('id').in('name', STARTER_WORKTOPS)).data).toHaveLength(2)
  })
  test('starter drawers come with their runners', async () => {
    await initDatabase(service())
    const { data } = await service()
      .from('drawers')
      .select('name, back_height_mm, drawer_accessories(quantity, accessories(name))')
      .in('name', STARTER_DRAWERS)
      .order('name')
    expect(data).toEqual([
      { name: 'Szuflada niska Blum', back_height_mm: 84, drawer_accessories: [{ quantity: 1, accessories: { name: 'Blum Tandem 250–600 Blumotion' } }] },
      { name: 'Szuflada wysoka Blum', back_height_mm: 199, drawer_accessories: [{ quantity: 1, accessories: { name: 'Blum Tandem 250–600 Blumotion' } }] },
    ])
  })

  test('starter cabinets are basic cabinets from the price list, with its drawers, hinges, legs and hangers', async () => {
    await initDatabase(service())
    const { data } = await service()
      .from('cabinets')
      .select(
        'name, cabinet_type, width_mm, depth_mm, cabinet_sections(position, kind, leaf_count, drawers!cabinet_sections_drawer_id_fkey(name), cabinet_door_items(position, kind, shelf_count, drawers(name))), cabinet_accessories(quantity, accessories(name))',
      )
      .in('name', STARTER_CABINETS)
      .eq('listed', true)
      .order('name')
      .order('position', { referencedTable: 'cabinet_sections' })
      .order('position', { referencedTable: 'cabinet_sections.cabinet_door_items' })
    expect(data?.map((c) => c.name)).toEqual([...STARTER_CABINETS].sort((a, b) => a.localeCompare(b)))
    const tall = data!.find((c) => c.name === 'S60 – 2 fronty, półki')!
    expect(tall).toMatchObject({ cabinet_type: 'tall', width_mm: 600, depth_mm: 560 })
    expect(tall.cabinet_sections).toEqual([
      { position: 1, kind: 'door', leaf_count: 1, drawers: null, cabinet_door_items: [{ position: 1, kind: 'shelf', shelf_count: 3, drawers: null }] },
      { position: 2, kind: 'door', leaf_count: 1, drawers: null, cabinet_door_items: [{ position: 1, kind: 'shelf', shelf_count: 2, drawers: null }] },
    ])
    expect(tall.cabinet_accessories).toEqual(
      expect.arrayContaining([
        { quantity: 6, accessories: { name: 'Zawias CLIP TOP Blumotion' } },
        { quantity: 4, accessories: { name: 'Nóżki AXILO (60–200 mm)' } },
      ]),
    )
    const drawers = data!.find((c) => c.name === 'D60 – 3 szuflady wysokie')!
    expect(drawers.cabinet_sections.map((s) => (s.drawers as unknown as { name: string } | null)?.name)).toEqual(['Szuflada wysoka Blum', 'Szuflada wysoka Blum', 'Szuflada wysoka Blum'])
    const upper = data!.find((c) => c.name === 'G50 – 1 front, 2 półki')!
    expect(upper.cabinet_accessories).toEqual(
      expect.arrayContaining([
        { quantity: 2, accessories: { name: 'Zawias CLIP TOP Blumotion' } },
        { quantity: 1, accessories: { name: 'Zawieszki Camar 806 (2 szt. + zaślepki)' } },
      ]),
    )
    for (const lower of data!.filter((c) => c.cabinet_type === 'lower')) {
      expect(lower.cabinet_accessories).toContainEqual({ quantity: 4, accessories: { name: 'Nóżki AXILO (60–200 mm)' } })
    }
  })

  test('a starter cabinet that cannot be created leaves no partial rows', async () => {
    await initDatabase(service())
    await service().from('cabinets').delete().in('name', STARTER_CABINETS)
    await service().from('init_markers').delete().eq('key', 'starter_cabinets_v1')
    await service().from('drawers').update({ is_active: false }).eq('name', 'Szuflada wysoka Blum')
    expect((await initDatabase(service())).cabinetsSeeded).toBe(true)
    await service().from('drawers').update({ is_active: true }).eq('name', 'Szuflada wysoka Blum')
    expect((await service().from('cabinets').select('id').eq('name', 'D60 – 3 szuflady wysokie')).data).toHaveLength(0)
    expect((await service().from('cabinets').select('id').eq('name', 'D60 – 1 front, 1 półka')).data).toHaveLength(1)
  })
})
