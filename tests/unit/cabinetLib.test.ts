import { describe, expect, test } from 'vitest'
import { accessoryBreakdown, cabinetAccessoriesCost, cabinetSpec, effectiveCabinet, layoutSummary, withDrawerAccessories, woodenOf, type Cabinet } from '../../src/admin/cabinets/cabinetLib'
import type { CabinetSection } from '../../src/admin/cabinets/cabinetLib'

const runner = { accessory_id: 'r', name: 'Prowadnica', price: 140.1, quantity: 1 }
const drawer = (back_height_mm: number): CabinetSection => ({
  kind: 'drawer',
  drawer_id: `d${back_height_mm}`,
  drawer_name: back_height_mm < 100 ? 'Niska Blum' : 'Wysoka Blum',
  back_height_mm,
  accessories: [runner],
})

describe('cabinetAccessoriesCost', () => {
  test('adds own accessories and the accessories of every drawer, in grosze', () => {
    const cost = cabinetAccessoriesCost({
      accessories: [{ accessory_id: 'h', name: 'Zawias', price: 12.05, quantity: 4 }],
      sections: [drawer(84), { kind: 'door', leaf_count: 2, items: [{ kind: 'shelf', shelf_count: 1 }, { ...drawer(84), kind: 'drawer' }] }],
    })
    expect(cost).toBe(328.4)
  })
})

describe('layoutSummary', () => {
  test('describes sections from the top and groups consecutive identical drawers', () => {
    expect(
      layoutSummary([
        drawer(84),
        drawer(199),
        drawer(199),
        { kind: 'door', leaf_count: 2, items: [{ kind: 'shelf', shelf_count: 1 }] },
        { kind: 'door', leaf_count: 1, items: [] },
      ]),
    ).toBe('Niska Blum, 2× Wysoka Blum, drzwi 2-skrz. (1 półka), drzwi (bez półek)')
    expect(layoutSummary([{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 3 }] }])).toBe('drzwi (3 półki)')
    expect(
      layoutSummary([{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 5 }, { ...drawer(84), kind: 'drawer' }, { kind: 'shelf', shelf_count: 1 }] }]),
    ).toBe('drzwi (5 półek, Niska Blum za drzwiami, 1 półka)')
  })
})

describe('drawer front height', () => {
  const withFront = (back_height_mm: number, front_height_mm: number): CabinetSection => ({ ...drawer(back_height_mm), front_height_mm } as CabinetSection)

  test('the summary names a set front height and groups only drawers that share it', () => {
    expect(layoutSummary([withFront(199, 300), { kind: 'door', leaf_count: 1, items: [] }])).toBe('Wysoka Blum (front 300), drzwi (bez półek)')
    expect(layoutSummary([withFront(199, 284), withFront(199, 284), withFront(199, 140), drawer(199), drawer(199)])).toBe('2× Wysoka Blum (front 284), Wysoka Blum (front 140), 2× Wysoka Blum')
  })

  test('the model spec carries the front height of a drawer section', () => {
    const spec = cabinetSpec({ id: 'c', name: 'S', cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sink: false, is_active: true, listed: true, accessories: [], sections: [withFront(199, 300), drawer(84)] })
    expect(spec.sections).toEqual([{ kind: 'drawer', back_height_mm: 199, front_height_mm: 300 }, { kind: 'drawer', back_height_mm: 84 }])
  })
})

describe('slide limit', () => {
  const cabinet: Cabinet = { id: 'c', name: 'S', cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sink: false, is_active: true, listed: true, accessories: [], sections: [drawer(199)] }

  test('an item slide limit becomes the limit of its cabinet, and the model spec carries it', () => {
    expect(effectiveCabinet(cabinet, { slide_mm: 400 })).toEqual({ ...cabinet, max_slide_mm: 400 })
    expect(effectiveCabinet(cabinet, { slide_mm: null })).toEqual(cabinet)
    expect(effectiveCabinet(cabinet, {})).toEqual(cabinet)
    expect(cabinetSpec(effectiveCabinet(cabinet, { depth_mm: 450, slide_mm: 350 }))).toMatchObject({ depth_mm: 450, max_slide_mm: 350 })
    expect(cabinetSpec(cabinet)).not.toHaveProperty('max_slide_mm')
  })
})

describe('accessoryBreakdown', () => {
  test('separates the cabinet accessories from drawer accessories and sums the same accessory across drawers', () => {
    const breakdown = accessoryBreakdown({
      accessories: [{ accessory_id: 'h', name: 'Zawias', price: 12.05, quantity: 4 }],
      sections: [drawer(84), { kind: 'door', leaf_count: 1, items: [{ ...drawer(84), kind: 'drawer' }, { kind: 'shelf', shelf_count: 2 }] }, drawer(199)],
    })
    expect(breakdown).toEqual({
      own: [{ accessory_id: 'h', name: 'Zawias', price: 12.05, quantity: 4, total: 48.2 }],
      drawers: [{ accessory_id: 'r', name: 'Prowadnica', price: 140.1, quantity: 3, total: 420.3 }],
      ownTotal: 48.2,
      drawersTotal: 420.3,
    })
  })
})

describe('withDrawerAccessories', () => {
  test('withDrawerAccessories puts the whole list on the first drawer and empties the others', () => {
    const soft = { accessory_id: 's', name: 'Cichy domyk', price: 20, quantity: 3 }
    const niche: CabinetSection = { kind: 'niche', appliance: 'oven', niche_height_mm: 595, has_front: false }
    const door: CabinetSection = { kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }, { ...drawer(199), kind: 'drawer' }] }
    expect(withDrawerAccessories([niche, drawer(84), door], [soft])).toEqual([
      niche,
      { ...drawer(84), accessories: [soft] },
      { kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }, { ...drawer(199), kind: 'drawer', accessories: [] }] },
    ])
    expect(withDrawerAccessories([door], [soft])).toEqual([{ ...door, items: [{ kind: 'shelf', shelf_count: 1 }, { ...drawer(199), kind: 'drawer', accessories: [soft] }] }])
    const drawerless: CabinetSection[] = [niche, { kind: 'door', leaf_count: 2, items: [{ kind: 'shelf', shelf_count: 2 }] }]
    expect(withDrawerAccessories(drawerless, [soft])).toEqual(drawerless)
  })
})

describe('wooden drawers of a cabinet', () => {
  test('only a wooden dictionary drawer with a slide is built as a wooden box', () => {
    expect(woodenOf({ kind: 'wooden', slide: 'movento' })).toEqual({ wooden: 'movento' })
    expect(woodenOf({ kind: 'box', slide: null })).toEqual({})
    expect(woodenOf({})).toEqual({})
  })

  test('the spec carries the slide of a wooden drawer, with a front of its own or behind a door', () => {
    const wooden = { drawer_id: 'w', drawer_name: 'Skrzynkowa', back_height_mm: 199, wooden: 'ball' as const, accessories: [] }
    const box = { drawer_id: 'b', drawer_name: 'Blum', back_height_mm: 84, accessories: [] }
    const cabinet = {
      cabinet_type: 'lower',
      width_mm: 600,
      depth_mm: 510,
      sink: false,
      sections: [{ kind: 'drawer', ...wooden }, { kind: 'drawer', ...box }, { kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', ...wooden }, { kind: 'drawer', ...box }] }],
    } as Cabinet
    expect(cabinetSpec(cabinet).sections).toEqual([
      { kind: 'drawer', back_height_mm: 199, wooden: 'ball' },
      { kind: 'drawer', back_height_mm: 84 },
      { kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', back_height_mm: 199, wooden: 'ball' }, { kind: 'drawer', back_height_mm: 84 }] },
    ])
  })
})
