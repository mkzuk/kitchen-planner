import { expect, test } from 'vitest'
import { cabinetAccessoryList, drawerAccessoryList, drawerDictionary, extrasLabel, replaceAccessory, splitAccessories, splitDrawerAccessories } from '../../src/admin/quotes/model/extras'
import type { Cabinet, CabinetSection } from '../../src/admin/cabinets/cabinetLib'

test('the extra accessories label counts pieces with the Polish plural', () => {
  const of = (...quantities: number[]) => extrasLabel(quantities.map((quantity, i) => ({ accessory_id: `a${i}`, quantity })))
  expect(of()).toBeNull()
  expect(of(1)).toBe('+1 akcesorium')
  expect(of(1, 2)).toBe('+3 akcesoria')
  expect(of(5)).toBe('+5 akcesoriów')
  expect(of(12)).toBe('+12 akcesoriów')
  expect(of(22)).toBe('+22 akcesoria')
})

const line = (accessory_id: string, quantity: number) => ({ accessory_id, quantity })
const dictionary = [line('hinge', 2), line('legs', 4)]

test('accessories chosen for a project cabinet are stored as extras while nothing from the dictionary is lowered', () => {
  expect(splitAccessories(dictionary, dictionary)).toEqual({})
  expect(splitAccessories([line('hinge', 3), line('legs', 4), line('handle', 1)], dictionary)).toEqual({ extra_accessories: [line('hinge', 1), line('handle', 1)] })
  expect(splitAccessories([line('legs', 4), line('soft', 2)], dictionary)).toEqual({ own_accessories: true, extra_accessories: [line('legs', 4), line('soft', 2)] })
  expect(splitAccessories([line('hinge', 1), line('legs', 4)], dictionary)).toEqual({ own_accessories: true, extra_accessories: [line('hinge', 1), line('legs', 4)] })
})

test('the accessory list of a project cabinet is its own list, or the dictionary with the extras added', () => {
  expect(cabinetAccessoryList(dictionary, {})).toEqual(dictionary)
  expect(cabinetAccessoryList(dictionary, { extra_accessories: [line('hinge', 1), line('handle', 1)] })).toEqual([line('hinge', 3), line('legs', 4), line('handle', 1)])
  expect(cabinetAccessoryList(dictionary, { own_accessories: true, extra_accessories: [line('soft', 2)] })).toEqual([line('soft', 2)])
})

const drawerOf = (accessories: { accessory_id: string; quantity: number }[]) => ({
  drawer_id: 'd',
  drawer_name: 'Szuflada',
  back_height_mm: 84,
  accessories: accessories.map((a) => ({ ...a, name: a.accessory_id, price: 1 })),
})

test('drawerDictionary sums drawer accessories over drawer sections and drawers behind doors', () => {
  const sections: CabinetSection[] = [
    { kind: 'drawer', ...drawerOf([line('runner', 1), line('soft', 2)]) },
    { kind: 'niche', appliance: 'oven', niche_height_mm: 595, has_front: false },
    { kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }, { kind: 'drawer', ...drawerOf([line('handle', 1), line('runner', 1)]) }] },
  ]
  expect(drawerDictionary({ sections })).toEqual([line('runner', 2), line('soft', 2), line('handle', 1)])
  expect(drawerDictionary({ sections: [] })).toEqual([])
})

const drawers = [line('runner', 2), line('soft', 2)]

test('the drawer list of a project cabinet is its own list or the dictionary', () => {
  expect(drawerAccessoryList(drawers, {})).toEqual(drawers)
  expect(drawerAccessoryList(drawers, { drawer_accessories: [line('fast', 1)] })).toEqual(drawers)
  expect(drawerAccessoryList(drawers, { own_drawer_accessories: true, drawer_accessories: [line('fast', 1)] })).toEqual([line('fast', 1)])
  expect(drawerAccessoryList(drawers, { own_drawer_accessories: true })).toEqual([])
})

test('an edited drawer list is stored only when it differs from the dictionary', () => {
  expect(splitDrawerAccessories([line('soft', 1), line('runner', 2), line('soft', 1)], drawers)).toEqual({})
  expect(splitDrawerAccessories([], drawers)).toEqual({ own_drawer_accessories: true, drawer_accessories: [] })
  expect(splitDrawerAccessories([], [])).toEqual({})
  expect(splitDrawerAccessories([line('fast', 2), line('soft', 2)], drawers)).toEqual({ own_drawer_accessories: true, drawer_accessories: [line('fast', 2), line('soft', 2)] })
  expect(splitDrawerAccessories([line('runner', 1), line('soft', 2)], drawers)).toEqual({ own_drawer_accessories: true, drawer_accessories: [line('runner', 1), line('soft', 2)] })
})

const cabinetOf = (id: string, accessories: { accessory_id: string; quantity: number }[], sections: CabinetSection[] = []) =>
  ({ id, accessories: accessories.map((a) => ({ ...a, name: a.accessory_id, price: 1 })), sections }) as unknown as Cabinet
const withDrawers = cabinetOf('drawers', [line('legs', 4)], [{ kind: 'drawer', ...drawerOf([line('runner', 1), line('soft', 2)]) }])
const cabinets = [cabinetOf('base', dictionary), withDrawers]

test('replacing a cabinet accessory rewrites every effective cabinet list and custom cabinet', () => {
  const items = [
    { cabinet_id: 'base' },
    { cabinet_id: 'base', own_accessories: true, extra_accessories: [line('hinge', 1)] },
    { cabinet_id: 'base', extra_accessories: [line('legs', 2)] },
    { cabinet_id: 'drawers' },
    { cabinet_id: 'gone', own_accessories: true, extra_accessories: [line('hinge', 1)] },
  ]
  const custom = [{ name: 'N', accessories: [line('hinge', 2), line('blum', 1)] }, { name: 'M', accessories: [line('legs', 1)] }]
  expect(replaceAccessory(items, custom, cabinets, false, 'hinge', 'blum')).toEqual({
    items: [
      { cabinet_id: 'base', own_accessories: true, extra_accessories: [line('blum', 2), line('legs', 4)] },
      { cabinet_id: 'base', own_accessories: true, extra_accessories: [line('blum', 1)] },
      { cabinet_id: 'base', own_accessories: true, extra_accessories: [line('blum', 2), line('legs', 6)] },
      { cabinet_id: 'drawers' },
      { cabinet_id: 'gone', own_accessories: true, extra_accessories: [line('hinge', 1)] },
    ],
    custom: [{ name: 'N', accessories: [line('blum', 3)] }, { name: 'M', accessories: [line('legs', 1)] }],
  })
})

test('replacing back to the dictionary accessory drops the override', () => {
  const items = [{ cabinet_id: 'base', own_accessories: true, extra_accessories: [line('blum', 2), line('legs', 4)] }]
  expect(replaceAccessory(items, [], cabinets, false, 'blum', 'hinge')?.items).toEqual([{ cabinet_id: 'base' }])
})

test('replacing a drawer accessory rewrites effective drawer lists only', () => {
  const items = [
    { cabinet_id: 'drawers' },
    { cabinet_id: 'drawers', own_drawer_accessories: true, drawer_accessories: [line('soft', 1), line('fast', 1)] },
    { cabinet_id: 'base', extra_accessories: [line('soft', 1)] },
  ]
  const custom = [{ name: 'N', accessories: [line('soft', 1)] }]
  expect(replaceAccessory(items, custom, cabinets, true, 'soft', 'fast')).toEqual({
    items: [
      { cabinet_id: 'drawers', own_drawer_accessories: true, drawer_accessories: [line('runner', 1), line('fast', 2)] },
      { cabinet_id: 'drawers', own_drawer_accessories: true, drawer_accessories: [line('fast', 2)] },
      { cabinet_id: 'base', extra_accessories: [line('soft', 1)] },
    ],
    custom,
  })
  const own = [{ cabinet_id: 'drawers', own_drawer_accessories: true, drawer_accessories: [line('runner', 1), line('fast', 2)] }]
  expect(replaceAccessory(own, [], cabinets, true, 'fast', 'soft')?.items).toEqual([{ cabinet_id: 'drawers' }])
})

test('a replacement that would push a quantity past 999 is refused', () => {
  const items = [{ cabinet_id: 'base', own_accessories: true, extra_accessories: [line('hinge', 500), line('blum', 500)] }]
  expect(replaceAccessory(items, [], cabinets, false, 'hinge', 'blum')).toBeNull()
  expect(replaceAccessory([], [{ name: 'N', accessories: [line('hinge', 999), line('blum', 1)] }], cabinets, false, 'hinge', 'blum')).toBeNull()
  expect(replaceAccessory(items, [], cabinets, false, 'hinge', 'other')).not.toBeNull()
})
