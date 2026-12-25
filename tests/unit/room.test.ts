import { describe, expect, test } from 'vitest'
import { layerOf } from '../../src/admin/quotes/quoteRefs'
import { autoPlace, footprint, footprintAt, narrowestPassage, narrowPassages, snapToNeighbours, overlapping, sceneToRoom, snapToWall, type Placed } from '../../src/admin/quotes/model/room'

const room = { width_mm: 3600, length_mm: 3000 }
const box = { width_mm: 600, depth_mm: 510 }

describe('snapToNeighbours', () => {
  const lower = { width_mm: 600, depth_mm: 510 }
  const upper = { width_mm: 600, depth_mm: 350 }
  const at = (wall: 'north' | 'east' | 'south' | 'west', offset_mm: number, b = lower, layer: 'floor' | 'upper' | 'tall' = 'floor') => ({
    rect: footprint({ wall, offset_mm }, b, room),
    layer,
  })

  test('a cabinet close to a neighbour on the same wall sticks to its side', () => {
    const others = [at('north', 1000)]
    expect(snapToNeighbours({ wall: 'north', offset_mm: 1650 }, lower, 'floor', others, room)).toEqual({ wall: 'north', offset_mm: 1600 })
    expect(snapToNeighbours({ wall: 'north', offset_mm: 330 }, lower, 'floor', others, room)).toEqual({ wall: 'north', offset_mm: 400 })
    expect(snapToNeighbours({ wall: 'south', offset_mm: 1680 }, lower, 'floor', [at('south', 1000)], room)).toEqual({ wall: 'south', offset_mm: 1600 })
  })

  test('far from any neighbour the cabinet stays where it was dropped', () => {
    expect(snapToNeighbours({ wall: 'north', offset_mm: 1800 }, lower, 'floor', [at('north', 1000)], room)).toEqual({ wall: 'north', offset_mm: 1800 })
  })

  test('in a corner it sticks to the cabinet standing on the other wall', () => {
    expect(snapToNeighbours({ wall: 'north', offset_mm: 450 }, lower, 'floor', [at('west', 2400)], room)).toEqual({ wall: 'north', offset_mm: 510 })
    expect(snapToNeighbours({ wall: 'east', offset_mm: 560 }, lower, 'floor', [at('north', 3000)], room)).toEqual({ wall: 'east', offset_mm: 510 })
  })

  test('upper cabinets stick to uppers and tall cabinets, lower ones to lowers and tall ones', () => {
    expect(snapToNeighbours({ wall: 'north', offset_mm: 1650 }, upper, 'upper', [at('north', 1000)], room)).toEqual({ wall: 'north', offset_mm: 1650 })
    expect(snapToNeighbours({ wall: 'north', offset_mm: 1650 }, upper, 'upper', [at('north', 1000, upper, 'upper')], room)).toEqual({ wall: 'north', offset_mm: 1600 })
    expect(snapToNeighbours({ wall: 'north', offset_mm: 1650 }, upper, 'upper', [at('north', 1000, lower, 'tall')], room)).toEqual({ wall: 'north', offset_mm: 1600 })
    expect(snapToNeighbours({ wall: 'north', offset_mm: 1650 }, lower, 'floor', [at('north', 1000, upper, 'upper')], room)).toEqual({ wall: 'north', offset_mm: 1650 })
  })

  test('a snap never pushes the cabinet past the end of the wall', () => {
    expect(snapToNeighbours({ wall: 'north', offset_mm: 2950 }, lower, 'floor', [at('north', 2400)], room)).toEqual({ wall: 'north', offset_mm: 3000 })
  })
})

describe('footprintAt', () => {
  test('rebuilds a footprint from its anchor and rotation, so a box can stand on another one', () => {
    for (const wall of ['north', 'east', 'south', 'west'] as const) {
      const f = footprint({ wall, offset_mm: 300 }, box, room)
      expect(footprintAt(f.anchor, f.rotation, box)).toEqual(f)
    }
    expect(footprintAt([100, 0], 0, { width_mm: 400, depth_mm: 300 })).toEqual({ x: 100, y: 0, w: 400, h: 300, rotation: 0, anchor: [100, 0] })
  })
})

describe('footprint', () => {
  test('puts the back against the wall and measures offsets clockwise from each wall start', () => {
    expect(footprint({ wall: 'north', offset_mm: 100 }, box, room)).toEqual({ x: 100, y: 0, w: 600, h: 510, rotation: 0, anchor: [100, 0] })
    expect(footprint({ wall: 'east', offset_mm: 0 }, box, room)).toEqual({ x: 3090, y: 0, w: 510, h: 600, rotation: -Math.PI / 2, anchor: [3600, 0] })
    expect(footprint({ wall: 'south', offset_mm: 0 }, box, room)).toEqual({ x: 3000, y: 2490, w: 600, h: 510, rotation: Math.PI, anchor: [3600, 3000] })
    expect(footprint({ wall: 'west', offset_mm: 0 }, box, room)).toEqual({ x: 0, y: 2400, w: 510, h: 600, rotation: Math.PI / 2, anchor: [0, 3000] })
  })
})

describe('snapToWall', () => {
  test('picks the nearest wall, centres on the pointer and stays inside the wall', () => {
    expect(snapToWall([3500, 1500], box, room)).toEqual({ wall: 'east', offset_mm: 1200 })
    expect(snapToWall([3590, 2900], box, room)).toEqual({ wall: 'east', offset_mm: 2400 })
    expect(snapToWall([200, 50], box, room)).toEqual({ wall: 'north', offset_mm: 0 })
    expect(snapToWall([1800, 2900], box, room)).toEqual({ wall: 'south', offset_mm: 1500 })
    expect(snapToWall([20, 1000], box, room)).toEqual({ wall: 'west', offset_mm: 1700 })
  })
})

const lower = (wall: Placed['wall'], offset_mm: number, width_mm = 600): Placed => ({ wall, offset_mm, width_mm, depth_mm: 510, layer: 'floor' })

describe('autoPlace', () => {
  test('takes the first free spot along the walls, skipping corners already used', () => {
    expect(autoPlace({ ...box, layer: 'floor' }, [], room)).toEqual({ wall: 'north', offset_mm: 0 })
    expect(autoPlace({ ...box, layer: 'floor' }, [lower('north', 0)], room)).toEqual({ wall: 'north', offset_mm: 600 })
    const small = { width_mm: 1200, length_mm: 3000 }
    expect(autoPlace({ ...box, layer: 'floor' }, [lower('north', 0), lower('north', 600)], small)).toEqual({ wall: 'east', offset_mm: 510 })
  })

  test('upper cabinets ignore lower ones but not tall ones', () => {
    expect(autoPlace({ width_mm: 600, depth_mm: 350, layer: 'upper' }, [lower('north', 0)], room)).toEqual({ wall: 'north', offset_mm: 0 })
    expect(autoPlace({ width_mm: 600, depth_mm: 350, layer: 'upper' }, [{ ...lower('north', 0), layer: 'tall' }], room)).toEqual({ wall: 'north', offset_mm: 600 })
  })
})

describe('overlapping', () => {
  test('flags cabinets that collide within a layer, treating tall as both layers', () => {
    const items: (Placed | null)[] = [lower('north', 0), lower('north', 300), { ...lower('north', 2000), layer: 'upper' }, null, { ...lower('north', 2300), layer: 'tall' }, lower('north', 600)]
    expect(overlapping(items, room)).toEqual(new Set([0, 1, 2, 4, 5]))
  })

  test('a dishwasher stands on the floor with the lower cabinets and collides with them', () => {
    const layer = layerOf({ cabinet_type: 'dishwasher' })
    expect(layer).toBe('floor')
    expect(overlapping([lower('north', 0), { ...lower('north', 300), layer }, { ...lower('north', 2000), layer: 'upper' }, { ...lower('north', 2000), layer }], room)).toEqual(new Set([0, 1]))
    expect(autoPlace({ ...box, layer }, [lower('north', 0)], room)).toEqual({ wall: 'north', offset_mm: 600 })
  })
})

describe('island passages', () => {
  test('measures the smallest gap from the island to wall cabinets and to the room walls', () => {
    const island = { x: 1500, y: 1000, w: 600, h: 500 }
    expect(narrowestPassage(island, [{ x: 0, y: 0, w: 3600, h: 510, key: 7 }], room)).toEqual({ mm: 490, between: { kind: 'cabinet', key: 7 }, from: [1800, 1000], to: [1800, 510] })
    expect(narrowestPassage(island, [], room)?.mm).toBe(1000)
  })

  test('a side flush against a wall is no passage, a cabinet right at the island is the narrowest one, and a 300 mm gap still warns', () => {
    const island = { x: 1500, y: 1000, w: 600, h: 500 }
    const run = { x: 0, y: 0, w: 3600, h: 510, key: 7 }
    expect(narrowPassages({ ...island, x: 0 }, [], room)).toEqual([])
    expect(narrowPassages({ ...island, x: 50 }, [], room)).toEqual([])
    expect(narrowestPassage({ ...island, x: 0 }, [], room)?.between).toEqual({ kind: 'wall', wall: 'north' })
    expect(narrowPassages({ ...island, y: 510 }, [run], room)).toEqual([{ mm: 0, between: { kind: 'cabinet', key: 7 }, from: [1800, 510], to: [1800, 510] }])
    expect(narrowPassages({ ...island, y: 540 }, [run], room).map((p) => p.mm)).toEqual([30])
    expect(narrowPassages({ ...island, x: 300 }, [], room)).toEqual([{ mm: 300, between: { kind: 'wall', wall: 'west' }, from: [300, 1250], to: [0, 1250] }])
  })

  test('lists every side narrower than the minimum, narrowest first, with the wall behind a cabinet left out', () => {
    const island = { x: 2000, y: 1150, w: 600, h: 500 }
    const run = { x: 1800, y: 0, w: 1200, h: 510, key: 1 }
    const tall = { x: 3040, y: 1100, w: 560, h: 600, key: 2 }
    expect(narrowPassages(island, [run, tall], room)).toEqual([
      { mm: 440, between: { kind: 'cabinet', key: 2 }, from: [2600, 1400], to: [3040, 1400] },
      { mm: 640, between: { kind: 'cabinet', key: 1 }, from: [2300, 1150], to: [2300, 510] },
    ])
    expect(narrowPassages({ ...island, y: 600 }, [run], room).map((p) => p.between)).toEqual([{ kind: 'cabinet', key: 1 }])
  })

  test('says which wall is closest and where', () => {
    const island = { x: 1500, y: 1000, w: 600, h: 500 }
    expect(narrowestPassage(island, [], room)).toEqual({ mm: 1000, between: { kind: 'wall', wall: 'north' }, from: [1800, 1000], to: [1800, 0] })
    expect(narrowestPassage({ ...island, x: 2700 }, [], room)).toEqual({ mm: 300, between: { kind: 'wall', wall: 'east' }, from: [3300, 1250], to: [3600, 1250] })
    expect(narrowestPassage({ ...island, y: 2200 }, [], room)).toEqual({ mm: 300, between: { kind: 'wall', wall: 'south' }, from: [1800, 2700], to: [1800, 3000] })
    expect(narrowestPassage({ ...island, x: 200 }, [], room)).toEqual({ mm: 200, between: { kind: 'wall', wall: 'west' }, from: [200, 1250], to: [0, 1250] })
  })

  test('a cabinet off the island corner is measured by its larger gap, between the two nearest corners', () => {
    const big = { width_mm: 3600, length_mm: 5000 }
    const island = { x: 1200, y: 1990, w: 1200, h: 1020 }
    const tall = { x: 3040, y: 1300, w: 560, h: 605, key: 4 }
    expect(narrowestPassage(island, [tall], big)).toEqual({ mm: 640, between: { kind: 'cabinet', key: 4 }, from: [2400, 1990], to: [3040, 1905] })
  })
})

describe('sceneToRoom', () => {
  test('maps a 3D floor point (metres, room centred on the origin) to room millimetres', () => {
    expect(sceneToRoom({ x: 0, z: 0 }, room)).toEqual([1800, 1500])
    expect(sceneToRoom({ x: 1.75, z: -1.5 }, room)).toEqual([3550, 0])
  })
})
