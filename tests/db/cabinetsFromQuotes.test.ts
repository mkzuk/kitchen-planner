import { beforeAll, describe, expect, test } from 'vitest'
import { initDatabase } from '../../src/lib/initDatabase'
import { adminClient } from './helpers'

// The starter catalogue is seeded by db:init, not by a migration.
beforeAll(() => initDatabase(adminClient()))

describe('cabinets from the workshop quotes', () => {
  test('the dictionary holds the basic cabinets in the widths used in the quotes, with hinges, lifts, legs and hangers', async () => {
    const { data } = await adminClient()
      .from('cabinets')
      .select('name, cabinet_type, width_mm, depth_mm, cabinet_accessories(quantity, accessories(name))')
      .in('name', ['D60 – zlewowa', 'G25 – 1 front, 2 półki', 'G70 – 2 fronty, 2 półki', 'G50 – front podnoszony, 1 półka', 'N60 – 1 front', 'S80 – 4 fronty, półki', 'D60 – 3 szuflady wysokie'])
      .order('name')
    const summary = data!.map((c) => [c.name, c.cabinet_type, c.width_mm, c.depth_mm, (c.cabinet_accessories as unknown as { quantity: number; accessories: { name: string } }[]).map((a) => `${a.accessories.name} × ${a.quantity}`).sort()])
    expect(summary).toEqual([
      ['D60 – 3 szuflady wysokie', 'lower', 600, 510, ['Nóżki AXILO (60–200 mm) × 4']],
      ['D60 – zlewowa', 'lower', 600, 510, ['Nóżki AXILO (60–200 mm) × 4', 'Zawias CLIP TOP Blumotion × 4']],
      ['G25 – 1 front, 2 półki', 'upper', 250, 350, ['Zawias CLIP TOP Blumotion × 2', 'Zawieszki Camar 806 (2 szt. + zaślepki) × 1']],
      ['G50 – front podnoszony, 1 półka', 'upper', 500, 350, ['Blum Aventos HK top × 1', 'Zawieszki Camar 806 (2 szt. + zaślepki) × 1']],
      ['G70 – 2 fronty, 2 półki', 'upper', 700, 350, ['Zawias CLIP TOP Blumotion × 4', 'Zawieszki Camar 806 (2 szt. + zaślepki) × 1']],
      ['N60 – 1 front', 'topper', 600, 400, ['Zawias CLIP TOP Blumotion × 2']],
      ['S80 – 4 fronty, półki', 'tall', 800, 560, ['Nóżki AXILO (60–200 mm) × 4', 'Zawias CLIP TOP Blumotion × 12']],
    ])
  })
})

describe('the placeholder legs', () => {
  test('are gone; cabinets that used them stand on AXILO legs', async () => {
    expect((await adminClient().from('accessories').select('id').eq('name', 'Nóżka')).data).toEqual([])
    const { data } = await adminClient().from('cabinets').select('cabinet_accessories(quantity, accessories(name))').eq('name', 'D60 – drzwi')
    for (const c of data ?? []) {
      expect((c.cabinet_accessories as unknown as { accessories: { name: string } }[]).map((a) => a.accessories.name)).not.toContain('Nóżka')
    }
  })
})

describe('the placeholder runner', () => {
  test('is gone; drawers that used it run on Blum Tandem runners', async () => {
    expect((await adminClient().from('accessories').select('id').eq('name', 'Prowadnica Blum 2')).data).toEqual([])
    const { data } = await adminClient().from('drawers').select('drawer_accessories(quantity, accessories(name))').eq('name', 'Szuflada wysoka Blum').single()
    expect(data!.drawer_accessories).toEqual([{ quantity: 1, accessories: { name: 'Blum Tandem 250–600 Blumotion' } }])
  })
})

describe('special cabinets', () => {
  test('the corner, chimney column and fridge column are in the dictionary with their sections and accessories', async () => {
    const { data } = await adminClient()
      .from('cabinets')
      .select('name, cabinet_type, width_mm, depth_mm, cabinet_sections(position, leaf_count, cabinet_door_items(shelf_count))')
      .in('name', ['D110 – narożna, 2 fronty, 1 półka', 'S45 – słupek na kominie, 6 półek', 'S60 – lodówkowy, 2 półki'])
      .order('name')
      .order('position', { referencedTable: 'cabinet_sections' })
    expect(data!.map((c) => [c.name, c.cabinet_type, c.width_mm, c.depth_mm, (c.cabinet_sections as unknown as { leaf_count: number; cabinet_door_items: { shelf_count: number }[] }[]).map((s) => [s.leaf_count, s.cabinet_door_items.map((i) => i.shelf_count)])])).toEqual([
      ['D110 – narożna, 2 fronty, 1 półka', 'lower', 1100, 510, [[2, [1]]]],
      ['S45 – słupek na kominie, 6 półek', 'tall', 450, 350, [[1, [3]], [1, [3]]]],
      ['S60 – lodówkowy, 2 półki', 'tall', 600, 510, [[1, [2]], [1, []]]],
    ])
  })
})
