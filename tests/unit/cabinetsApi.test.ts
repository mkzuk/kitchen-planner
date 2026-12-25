import { describe, expect, test, vi } from 'vitest'

const range = vi.hoisted(() => vi.fn())
const select = vi.hoisted(() => vi.fn(() => ({ order: () => ({ order: () => ({ range }) }) })))
vi.mock('../../src/lib/db', () => ({ db: { from: () => ({ select }) } }))

const { listCabinets } = await import('../../src/admin/cabinets/api')

const drawer = { id: 'd2', name: 'Wysoka Blum', kind: 'box', slide: null, back_height_mm: 199, drawer_accessories: [] }
const section = (position: number, front_height_mm: number | null) => ({ position, kind: 'drawer', leaf_count: null, appliance: null, niche_height_mm: null, has_front: null, front_height_mm, drawers: drawer, cabinet_door_items: [] })

describe('listCabinets', () => {
  test('a drawer section keeps a set front height and has none otherwise', async () => {
    range.mockResolvedValue({
      data: [{ id: 'c1', name: 'Szuflady', cabinet_type: 'lower', width_mm: 600, depth_mm: 510, is_active: true, listed: true, cabinet_accessories: [], cabinet_sections: [section(2, null), section(1, 300)] }],
      error: null,
    })
    const [cabinet] = await listCabinets()
    expect(select).toHaveBeenCalledWith(expect.stringContaining('has_front, front_height_mm, drawers!'))
    const plain = { kind: 'drawer', drawer_id: 'd2', drawer_name: 'Wysoka Blum', back_height_mm: 199, accessories: [] }
    expect(cabinet.sections).toEqual([{ ...plain, front_height_mm: 300 }, plain])
  })
})
