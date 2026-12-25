import { describe, expect, test } from 'vitest'
import { islandLayout, nearestSide, type IslandMember } from '../../src/admin/quotes/model/island'

const box = (width_mm: number, depth_mm: number) => ({ width_mm, depth_mm })
const members: IslandMember[] = [
  { key: 1, side: 'a', box: box(600, 510) },
  { key: 2, side: 'a', box: box(600, 510) },
  { key: 3, side: 'c', box: box(800, 560) },
  { key: 4, side: 'b', box: box(600, 510) },
  { key: 5, side: 'd', box: box(600, 510) },
]
const island = { x_mm: 2500, y_mm: 2000, rotation: 0 as const }

describe('islandLayout', () => {
  test('rows A and C stand back to back, ends B and D are centred on the island depth', () => {
    const layout = islandLayout(island, members)
    expect(layout.length_mm).toBe(1200)
    expect(layout.depth_mm).toBe(1070)
    expect(layout.at.get(1)).toEqual({ x: 1900, y: 1465, w: 600, h: 510, rotation: Math.PI, anchor: [2500, 1975] })
    expect(layout.at.get(2)).toEqual({ x: 2500, y: 1465, w: 600, h: 510, rotation: Math.PI, anchor: [3100, 1975] })
    expect(layout.at.get(3)).toEqual({ x: 2100, y: 1975, w: 800, h: 560, rotation: 0, anchor: [2100, 1975] })
    expect(layout.at.get(4)).toEqual({ x: 3100, y: 1700, w: 510, h: 600, rotation: Math.PI / 2, anchor: [3100, 2300] })
    expect(layout.at.get(5)).toEqual({ x: 1390, y: 1700, w: 510, h: 600, rotation: -Math.PI / 2, anchor: [1900, 1700] })
    expect(layout.bounds).toEqual({ x: 1390, y: 1465, w: 2220, h: 1070 })
    expect(layout.warnings).toEqual([])
  })

  test('an end cabinet as wide as the whole island fits; a wider one is flagged', () => {
    expect(islandLayout(island, [...members.slice(0, 3), { key: 9, side: 'b', box: box(1070, 510) }]).warnings).toEqual([])
    expect(islandLayout(island, [...members.slice(0, 3), { key: 9, side: 'b', box: box(1200, 510) }]).warnings).toEqual(['end_wider_than_island'])
  })

  test('a quarter turn rotates every cabinet around the island centre', () => {
    const layout = islandLayout({ ...island, rotation: 90 }, members)
    expect(layout.at.get(3)).toEqual({ x: 1965, y: 1600, w: 560, h: 800, rotation: -Math.PI / 2, anchor: [2525, 1600] })
    expect(layout.bounds).toEqual({ x: 1965, y: 890, w: 1070, h: 2220 })
  })

  test('an empty island keeps a grabbable outline', () => {
    expect(islandLayout(island, []).bounds).toEqual({ x: 2200, y: 1700, w: 600, h: 600 })
  })
})

describe('nearestSide', () => {
  test('picks the end beyond the core, otherwise the row on that side of the spine', () => {
    const layout = islandLayout(island, members)
    expect(nearestSide(island, layout, [2500, 1600])).toBe('a')
    expect(nearestSide(island, layout, [2500, 2300])).toBe('c')
    expect(nearestSide(island, layout, [3300, 2000])).toBe('b')
    expect(nearestSide(island, layout, [1500, 2000])).toBe('d')
    const turned = { ...island, rotation: 90 as const }
    expect(nearestSide(turned, islandLayout(turned, members), [2900, 2000])).toBe('a')
  })

  test('an empty or end-only island still offers rows A and C near its middle', () => {
    const empty = islandLayout(island, [])
    expect(nearestSide(island, empty, [2510, 1700])).toBe('a')
    expect(nearestSide(island, empty, [2490, 2300])).toBe('c')
    const endOnly = islandLayout(island, [{ key: 1, side: 'b', box: box(600, 510) }])
    expect(endOnly.warnings).toEqual([])
    expect(nearestSide(island, endOnly, [2490, 1500])).toBe('a')
    expect(nearestSide(island, endOnly, [3000, 2000])).toBe('b')
  })
})
