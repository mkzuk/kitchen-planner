import { expect, test } from 'vitest'
import { drawerAccessoriesCost } from '../../src/admin/drawers/cost'
import { DRAWER_HEIGHTS, heightLabel } from '../../src/admin/drawers/heights'

test('drawer heights are the five box back heights; other values show mm', () => {
  expect(DRAWER_HEIGHTS).toEqual([
    { label: 'N (69 mm)', back_height_mm: 69 },
    { label: 'M (84 mm)', back_height_mm: 84 },
    { label: 'K (116 mm)', back_height_mm: 116 },
    { label: 'C (167 mm)', back_height_mm: 167 },
    { label: 'D (199 mm)', back_height_mm: 199 },
  ])
  expect(heightLabel(84)).toBe('M (84 mm)')
  expect(heightLabel(199)).toBe('D (199 mm)')
  expect(heightLabel(150)).toBe('150 mm')
})

test('accessories cost sums quantity times net price in grosze', () => {
  expect(
    drawerAccessoriesCost({
      accessories: [
        { accessory_id: 'a', name: 'A', price: 140.1, quantity: 2 },
        { accessory_id: 'b', name: 'B', price: 0.1, quantity: 3 },
      ],
    }),
  ).toBe(280.5)
  expect(drawerAccessoriesCost({ accessories: [] })).toBe(0)
})
