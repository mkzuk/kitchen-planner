import { describe, expect, test } from 'vitest'
import { buildCabinetModel, cutList, longestSlide, SLIDE_LENGTHS, type CabinetSpec, type Part } from '../../src/admin/cabinets/model/cabinetModel'
import { edgeKeyOf, edgesFor } from '../../src/admin/cabinets/model/edgeBanding'

const low = { kind: 'drawer', back_height_mm: 84 } as const
const high = { kind: 'drawer', back_height_mm: 199 } as const
const shelves = (count: number) => ({ kind: 'shelf', count }) as const
const door = (shelf_count: number, leaf_count: 1 | 2 = 1) =>
  ({ kind: 'door', leaf_count, items: shelf_count ? [shelves(shelf_count)] : [] }) as const

const named = (parts: Part[], name: string) => parts.filter((p) => p.name === name)
const sizes = (parts: Part[], name: string) => named(parts, name).map((p) => p.size)
const placed = (parts: Part[], name: string) => named(parts, name).map((p) => [p.size, p.origin])

describe('buildCabinetModel', () => {
  test('drawer bottom follows the longest slide that fits the clear depth', () => {
    const bottomDepth = (extra: Partial<CabinetSpec>) => {
      const model = buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [high], ...extra }, 720)
      return { depth: sizes(model.parts, 'Dno szuflady')[0][2], sides: sizes(model.parts, 'Bok szuflady').map((s) => s[2]), warnings: model.warnings }
    }
    expect(bottomDepth({})).toEqual({ depth: 476, sides: [476, 476], warnings: [] })
    expect(bottomDepth({ back: 'inset' }).depth).toBe(426)
    expect(bottomDepth({ depth_mm: 460 }).depth).toBe(426)
    expect(bottomDepth({ depth_mm: 459 }).depth).toBe(376)
    expect(bottomDepth({ depth_mm: 350 }).depth).toBe(276)
    expect(bottomDepth({ depth_mm: 559 }).depth).toBe(476)
    expect(bottomDepth({ depth_mm: 560 })).toEqual({ depth: 526, sides: [526, 526], warnings: [] })
    expect(bottomDepth({ depth_mm: 610 }).depth).toBe(576)
    expect(bottomDepth({ depth_mm: 800 }).depth).toBe(576)
    expect(bottomDepth({ depth_mm: 577, back: 'inset' }).depth).toBe(476)
    expect(bottomDepth({ depth_mm: 578, back: 'inset' }).depth).toBe(526)
  })

  test('the model reports the chosen slide length only for cabinets with drawers', () => {
    const slide = (extra: Partial<CabinetSpec>) => buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [high], ...extra }, 720).slide_mm
    expect(slide({})).toBe(500)
    expect(slide({ back: 'inset' })).toBe(450)
    expect(slide({ sections: [{ kind: 'door', leaf_count: 1, items: [low] }] })).toBe(500)
    expect(slide({ sections: [door(1)] })).toBeUndefined()
    expect(slide({ depth_mm: 309 })).toBeUndefined()
    expect(slide({ depth_mm: 559 })).toBe(500)
    expect(slide({ depth_mm: 560 })).toBe(550)
    expect(slide({ depth_mm: 610 })).toBe(600)
  })

  test('a slide limit picks the longest slide that fits and is no longer than the limit', () => {
    const built = (extra: Partial<CabinetSpec>) => {
      const model = buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [high], ...extra }, 720)
      const [bottom] = named(model.parts, 'Dno szuflady')
      return { slide: model.slide_mm, depth: bottom.size[2], z: bottom.origin[2], sides: sizes(model.parts, 'Bok szuflady').map((s) => s[2]), warnings: model.warnings }
    }
    expect(built({})).toEqual({ slide: 500, depth: 476, z: 34, sides: [476, 476], warnings: [] })
    expect(built({ max_slide_mm: 400 })).toEqual({ slide: 400, depth: 376, z: 134, sides: [376, 376], warnings: [] })
    expect(built({ max_slide_mm: 300 })).toMatchObject({ slide: 300, depth: 276 })
    expect(built({ max_slide_mm: 500 })).toEqual(built({}))
    expect(built({ max_slide_mm: 600 })).toEqual(built({}))
    expect(built({ back: 'inset', max_slide_mm: 400 })).toMatchObject({ slide: 400, depth: 376 })
    expect(built({ back: 'inset', max_slide_mm: 450 })).toEqual(built({ back: 'inset' }))
    expect(built({ back: 'inset', max_slide_mm: 500 })).toMatchObject({ slide: 450, depth: 426 })
    expect(built({ depth_mm: 610, max_slide_mm: 550 })).toMatchObject({ slide: 550, depth: 526 })
    const behindDoor = buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, max_slide_mm: 350, sections: [{ kind: 'door', leaf_count: 1, items: [low] }] }, 720)
    expect([behindDoor.slide_mm, sizes(behindDoor.parts, 'Dno szuflady')[0][2]]).toEqual([350, 326])
    expect(buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, max_slide_mm: 400, sections: [door(1)] }, 720)).toEqual(buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [door(1)] }, 720))
  })

  test('the longest slide that fits ignores the limit, so it can be offered as the automatic length', () => {
    const spec = (extra: Partial<CabinetSpec> = {}): CabinetSpec => ({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [high], ...extra })
    expect(SLIDE_LENGTHS).toEqual([600, 550, 500, 450, 400, 350, 300])
    expect(longestSlide(spec())).toBe(500)
    expect(longestSlide(spec({ max_slide_mm: 350 }))).toBe(500)
    expect(longestSlide(spec({ back: 'inset', max_slide_mm: 300 }))).toBe(450)
    expect(longestSlide(spec({ depth_mm: 800 }))).toBe(600)
    expect(longestSlide(spec({ depth_mm: 309, max_slide_mm: 400 }))).toBeUndefined()
  })

  test('a cabinet too shallow for the shortest slide warns, also for a drawer behind a door', () => {
    const shallow = (sections: CabinetSpec['sections']) => buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 309, sections }, 720)
    expect(shallow([high]).warnings).toEqual(['too_shallow_for_drawers'])
    expect(sizes(shallow([high]).parts, 'Dno szuflady')[0][2]).toBe(276)
    expect(shallow([{ kind: 'door', leaf_count: 1, items: [low] }]).warnings).toEqual(['too_shallow_for_drawers'])
    expect(shallow([door(1)]).warnings).toEqual([])
  })

  test('lower cabinet with three drawers fills the height with scaled fronts', () => {
    const spec: CabinetSpec = { cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [low, high, high] }
    const { parts, zones, warnings } = buildCabinetModel(spec, 720)
    expect(zones.map((z) => [z.y0, z.height])).toEqual([[576, 144], [288, 288], [0, 288]])
    expect(warnings).toEqual([])
    expect(sizes(parts, 'Bok')).toEqual([[18, 720, 510], [18, 720, 510]])
    expect(sizes(parts, 'Wieniec dolny')).toEqual([[564, 18, 510]])
    expect(sizes(parts, 'Szpros')).toEqual([[564, 18, 100], [564, 18, 100]])
    expect(sizes(parts, 'Wieniec górny')).toEqual([])
    expect(sizes(parts, 'Plecy')).toEqual([[595, 715, 3]])
    expect(sizes(parts, 'Dno szuflady')).toEqual([[489, 16, 476], [489, 16, 476], [489, 16, 476]])
    expect(sizes(parts, 'Plecy szuflady')).toEqual([[477, 84, 16], [477, 199, 16], [477, 199, 16]])
    expect(sizes(parts, 'Front szuflady')).toEqual([[596, 140, 18], [596, 284, 18], [596, 284, 18]])
    expect(named(parts, 'Półka')).toEqual([])
  })

  test('drawer above a two-leaf door with an evenly placed shelf', () => {
    const spec: CabinetSpec = { cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [low, door(1, 2)] }
    const { parts, zones } = buildCabinetModel(spec, 720)
    expect(zones.map((z) => [z.kind, z.y0, z.height])).toEqual([['drawer', 580, 140], ['door', 0, 580]])
    const shelves = named(parts, 'Półka')
    expect(shelves.map((p) => [p.size, p.origin])).toEqual([[[564, 18, 500], [18, 290, 0]]])
    expect(sizes(parts, 'Drzwi')).toEqual([[296, 576, 18], [296, 576, 18]])
    expect(named(parts, 'Drzwi').map((p) => p.origin[0])).toEqual([2, 302])
  })

  test('upper cabinet uses its own shelf, ceiling and back sizes', () => {
    const spec: CabinetSpec = { cabinet_type: 'upper', width_mm: 600, depth_mm: 350, sections: [door(2)] }
    const { parts } = buildCabinetModel(spec)
    expect(sizes(parts, 'Bok')).toEqual([[18, 720, 350], [18, 720, 350]])
    expect(sizes(parts, 'Półka')).toEqual([[564, 18, 325], [564, 18, 325]])
    expect(sizes(parts, 'Wieniec górny')).toEqual([[564, 18, 335]])
    expect(sizes(parts, 'Plecy')).toEqual([[582, 708, 3]])
    expect(sizes(parts, 'Drzwi')).toEqual([[596, 716, 18]])
  })

  test('tall cabinet splits the rest between doors around a drawer block', () => {
    const spec: CabinetSpec = { cabinet_type: 'tall', width_mm: 600, depth_mm: 560, sections: [door(2), high, high, door(1)] }
    const { parts, zones } = buildCabinetModel(spec)
    expect(zones.map((z) => z.height)).toEqual([770, 280, 280, 770])
    expect(zones[0].y0 + zones[0].height).toBe(2100)
    expect(sizes(parts, 'Wieniec górny')).toEqual([[564, 18, 560]])
    expect(sizes(parts, 'Szpros')).toEqual([])
    expect(named(parts, 'Półka')).toHaveLength(3)
    expect(sizes(parts, 'Dno szuflady')).toEqual([[489, 16, 526], [489, 16, 526]])
  })

  test('a topper has a 100 mm top strip instead of a top panel and lower-cabinet shelves, previewed at 360 mm', () => {
    const spec: CabinetSpec = { cabinet_type: 'topper', width_mm: 600, depth_mm: 400, sections: [door(1)] }
    expect(buildCabinetModel(spec).height_mm).toBe(360)
    const { parts } = buildCabinetModel(spec, 500)
    expect(sizes(parts, 'Bok')).toEqual([[18, 500, 400], [18, 500, 400]])
    expect(sizes(parts, 'Wieniec dolny')).toEqual([[564, 18, 400]])
    expect(sizes(parts, 'Szpros')).toEqual([[564, 18, 100]])
    expect(sizes(parts, 'Wieniec górny')).toEqual([])
    expect(sizes(parts, 'Półka')).toEqual([[564, 18, 390]])
    const plate = cutList(parts).filter((r) => r.thickness >= 16).reduce((sum, r) => sum + (r.a * r.b * r.quantity) / 1e6, 0)
    expect(plate).toBeCloseTo(0.90196, 5)
  })

  test('tall cabinets are built at the height they are given, 2100 mm for previews', () => {
    const spec: CabinetSpec = { cabinet_type: 'tall', width_mm: 600, depth_mm: 560, sections: [door(4)] }
    expect(buildCabinetModel(spec).height_mm).toBe(2100)
    const model = buildCabinetModel(spec, 2400)
    expect(model.height_mm).toBe(2400)
    expect(sizes(model.parts, 'Bok')[0]).toEqual([18, 2400, 560])
  })

  test('a drawer behind the door sits between shelves and has no front of its own', () => {
    const spec: CabinetSpec = {
      cabinet_type: 'lower',
      width_mm: 600,
      depth_mm: 510,
      sections: [{ kind: 'door', leaf_count: 1, items: [shelves(1), { kind: 'drawer', back_height_mm: 84 }, shelves(1)] }],
    }
    const { parts, warnings } = buildCabinetModel(spec, 720)
    expect(named(parts, 'Półka').map((p) => p.origin[1])).toEqual([553, 149])
    expect(named(parts, 'Dno szuflady').map((p) => p.origin[1])).toEqual([313])
    expect(sizes(parts, 'Plecy szuflady')).toEqual([[477, 84, 16]])
    expect(named(parts, 'Front szuflady')).toEqual([])
    expect(sizes(parts, 'Drzwi')).toEqual([[596, 716, 18]])
    expect(warnings).toEqual([])
  })

  test('a door interior that does not fit is flagged and squeezed without negative sizes', () => {
    const spec: CabinetSpec = {
      cabinet_type: 'lower',
      width_mm: 600,
      depth_mm: 510,
      sections: [high, { kind: 'door', leaf_count: 1, items: [{ kind: 'drawer', back_height_mm: 199 }, { kind: 'drawer', back_height_mm: 199 }, shelves(3)] }],
    }
    const { parts, warnings } = buildCabinetModel(spec, 720)
    expect(warnings).toContain('interior_too_full')
    expect(parts.every((p) => p.size.every((v) => v >= 0))).toBe(true)
    expect(sizes(parts, 'Plecy szuflady').filter((s) => s[1] < 199).length).toBeGreaterThan(0)
    expect(cutList(parts).find((r) => r.name === 'Plecy szuflady')).toMatchObject({ b: 199, quantity: 3 })
  })

  test('shallow cabinet shortens the drawer bottom', () => {
    const spec: CabinetSpec = { cabinet_type: 'lower', width_mm: 400, depth_mm: 400, sections: [low, door(0)] }
    expect(sizes(buildCabinetModel(spec, 720).parts, 'Dno szuflady')).toEqual([[289, 16, 326]])
  })

  test('drawers leaving too little room for doors are scaled and flagged', () => {
    const spec: CabinetSpec = { cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [high, high, door(1)] }
    const { zones, warnings } = buildCabinetModel(spec, 720)
    expect(zones.map((z) => z.height)).toEqual([260, 260, 200])
    expect(warnings).toEqual(['doors_too_small'])
  })

  test('drawers keep room for their box when many doors share a low cabinet', () => {
    const spec: CabinetSpec = { cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [high, door(0), door(0), door(0), door(0)] }
    const { parts, zones, warnings } = buildCabinetModel(spec, 720)
    expect(zones[0].height).toBe(239)
    expect(zones.slice(1).every((z) => z.height > 100)).toBe(true)
    expect(warnings).toEqual(['doors_too_small'])
    expect(parts.every((p) => p.size.every((v) => v >= 0))).toBe(true)
    const back = named(parts, 'Plecy szuflady')[0]
    expect(back.origin[1] + back.size[1]).toBeLessThanOrEqual(720)
  })

  test('too many drawers for the height are flagged and never get negative sizes', () => {
    const spec: CabinetSpec = { cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: Array(6).fill(high) }
    const { parts, warnings } = buildCabinetModel(spec, 720)
    expect(warnings).toEqual(['drawers_too_small'])
    expect(parts.every((p) => p.size.every((v) => v >= 0))).toBe(true)
    const crowded = buildCabinetModel({ ...spec, sections: [...Array(6).fill(high), door(1)] }, 720)
    expect(crowded.warnings).toEqual(['doors_too_small', 'drawers_too_small', 'interior_too_full'])
    expect(crowded.parts.every((p) => p.size.every((v) => v >= 0))).toBe(true)
  })
})

describe('drawer front heights', () => {
  const lower = (sections: CabinetSpec['sections'], height = 720) => buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections }, height)
  const frontHeights = (parts: Part[]) => parts.filter((p) => p.role === 'front').map((p) => p.size[1])
  const withFront = (front_height_mm: number, drawer: typeof low | typeof high = high) => ({ ...drawer, front_height_mm })

  test('fronts set on every drawer of a cabinet they fill are built exactly as given, whatever the drawer class', () => {
    const top = lower([withFront(140, low), withFront(284, low), withFront(284)])
    expect(top.zones.map((z) => [z.y0, z.height])).toEqual([[576, 144], [288, 288], [0, 288]])
    expect(frontHeights(top.parts)).toEqual([140, 284, 284])
    expect(top.warnings).toEqual([])
    expect(frontHeights(lower([withFront(284, low), withFront(284, low), withFront(140, low)]).parts)).toEqual([284, 284, 140])
  })

  test('a set front shares the height with drawers left on their class and scales with them', () => {
    const { zones, parts } = lower([withFront(356), low, low])
    expect(zones.map((z) => z.height)).toEqual([405, 157.5, 157.5])
    expect(frontHeights(parts)).toEqual([401, 153.5, 153.5])
  })

  test('a door below a set drawer front takes the rest of the height', () => {
    const { zones, parts, warnings } = lower([withFront(196, low), door(1)])
    expect(zones.map((z) => [z.kind, z.y0, z.height])).toEqual([['drawer', 520, 200], ['door', 0, 520]])
    expect(frontHeights(parts)).toEqual([196, 516])
    expect(warnings).toEqual([])
  })

  test('set fronts scale in proportion when the cabinet is built at another height', () => {
    const { zones, parts } = lower([withFront(140, low), withFront(284), withFront(284)], 760)
    expect(zones.map((z) => z.height)).toEqual([152, 304, 304])
    expect(frontHeights(parts)).toEqual([148, 300, 300])
  })

  test('a front set lower than the drawer box needs is flagged', () => {
    const tooLow = lower([withFront(100), door(1)])
    expect(tooLow.warnings).toEqual(['drawers_too_small'])
    expect(frontHeights(tooLow.parts)).toEqual([100, 612])
    expect(lower([withFront(235), door(1)]).warnings).toEqual([])
    expect(lower([withFront(234), door(1)]).warnings).toEqual(['drawers_too_small'])
  })
})

describe('overhead cabinets', () => {
  test('a pawlacz is built like an upper cabinet, previewed at 400 mm', () => {
    const spec: CabinetSpec = { cabinet_type: 'overhead', width_mm: 600, depth_mm: 560, sections: [door(1)] }
    const upper = buildCabinetModel({ ...spec, cabinet_type: 'upper' }, 400)
    const overhead = buildCabinetModel(spec)
    expect(overhead.height_mm).toBe(400)
    expect(overhead.parts.map((p) => [p.name, p.size])).toEqual(upper.parts.map((p) => [p.name, p.size]))
  })
})

describe('sink and dishwasher', () => {
  test('a sink cabinet has one 80 mm front rail banded on both long edges and no rear rail', () => {
    const { parts } = buildCabinetModel({ cabinet_type: 'lower', width_mm: 800, depth_mm: 510, sink: true, sections: [door(0, 2)] })
    expect(named(parts, 'Szpros pod zlew').map((p) => [p.size, p.origin])).toEqual([[[764, 18, 80], [18, 702, 430]]])
    expect(named(parts, 'Szpros')).toEqual([])
    expect(edgesFor('lower', 'szpros_zlew')).toEqual([2, 0])
    expect(edgeKeyOf({ name: 'Szpros pod zlew', role: 'carcass' })).toBe('szpros_zlew')
  })

  test('a lower cabinet without the sink option is unchanged', () => {
    const { parts } = buildCabinetModel({ cabinet_type: 'lower', width_mm: 800, depth_mm: 510, sections: [door(0, 2)] })
    expect(named(parts, 'Szpros')).toHaveLength(2)
    expect(named(parts, 'Szpros pod zlew')).toEqual([])
  })

  test('a dishwasher is a single front', () => {
    const { parts, zones, warnings } = buildCabinetModel({ cabinet_type: 'dishwasher', width_mm: 600, depth_mm: 510, sections: [] })
    expect(parts).toEqual([{ name: 'Front', role: 'front', size: [596, 716, 18], origin: [2, 2, 510], cut: false }])
    expect(zones).toEqual([{ kind: 'door', y0: 0, height: 720 }])
    expect(warnings).toEqual([])
    expect(cutList(parts)).toHaveLength(0)
  })
})

describe('appliance niches', () => {
  const oven = { kind: 'niche', appliance: 'oven', height_mm: 595, front: false } as const
  const fridge = { kind: 'niche', appliance: 'fridge', height_mm: 1780, front: true } as const

  test('an oven niche keeps its clear height between two fixed shelves; the doors share the rest', () => {
    const spec: CabinetSpec = { cabinet_type: 'tall', width_mm: 600, depth_mm: 560, sections: [door(2), oven, door(1)] }
    const { parts, zones, warnings } = buildCabinetModel(spec, 2100)
    expect(warnings).toEqual([])
    expect(zones.map((z) => [z.kind, z.y0, z.height])).toEqual([['door', 1365.5, 734.5], ['niche', 734.5, 631], ['door', 0, 734.5]])
    const fixed = named(parts, 'Półka stała')
    expect(fixed.map((p) => [p.size, p.origin[1], p.role, p.cut])).toEqual([
      [[564, 18, 560], 734.5, 'carcass', true],
      [[564, 18, 560], 1347.5, 'carcass', true],
    ])
    expect(fixed[1].origin[1] - (fixed[0].origin[1] + 18)).toBe(595)
    expect(named(parts, 'Drzwi')).toHaveLength(2)
    expect(named(parts, 'Półka')).toHaveLength(3)
  })

  test('a fridge niche gets its own front and a fixed shelf only where another section follows', () => {
    const spec: CabinetSpec = { cabinet_type: 'tall', width_mm: 600, depth_mm: 560, sections: [door(1), fridge] }
    const { parts, zones } = buildCabinetModel(spec, 2100)
    expect(zones.map((z) => [z.kind, z.y0, z.height])).toEqual([['door', 1816, 284], ['niche', 0, 1816]])
    expect(named(parts, 'Półka stała').map((p) => p.origin[1])).toEqual([1798])
    expect(sizes(parts, 'Drzwi')).toEqual([[596, 280, 18], [596, 1812, 18]])
  })

  test('niches taller than the cabinet are flagged and never get negative sizes', () => {
    const spec: CabinetSpec = { cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [low, fridge] }
    const { parts, warnings } = buildCabinetModel(spec, 720)
    expect(warnings).toContain('niches_too_tall')
    for (const p of parts) for (const v of p.size) expect(v).toBeGreaterThanOrEqual(0)
  })
})

describe('board backs', () => {
  const lower = (back?: CabinetSpec['back'], depth_mm = 510): CabinetSpec => ({ cabinet_type: 'lower', width_mm: 600, depth_mm, ...(back && { back }), sections: [low, door(1)] })

  test('an HDF back is the default and keeps its groove size', () => {
    expect(buildCabinetModel(lower('hdf'), 720)).toEqual(buildCabinetModel(lower(), 720))
    expect(placed(buildCabinetModel(lower(), 720).parts, 'Plecy')).toEqual([[[595, 715, 3], [2.5, 2.5, -3]]])
  })

  test('an overlay back covers the whole rear and leaves the other panels as they are', () => {
    const parts = buildCabinetModel(lower('overlay'), 720).parts
    const hdf = buildCabinetModel(lower(), 720).parts
    expect(placed(parts, 'Plecy')).toEqual([[[600, 720, 18], [0, 0, -18]]])
    expect(parts.filter((p) => p.name !== 'Plecy')).toEqual(hdf.filter((p) => p.name !== 'Plecy'))
  })

  test('an inset back sits between the sides at full height and makes the rear-running panels 18 mm shallower', () => {
    const parts = buildCabinetModel(lower('inset', 400), 720).parts
    expect(placed(parts, 'Plecy')).toEqual([[[564, 720, 18], [18, 0, 0]]])
    expect(sizes(parts, 'Bok')).toEqual([[18, 720, 400], [18, 720, 400]])
    expect(placed(parts, 'Wieniec dolny')).toEqual([[[564, 18, 382], [18, 0, 18]]])
    expect(placed(parts, 'Szpros')).toEqual([[[564, 18, 100], [18, 702, 18]], [[564, 18, 100], [18, 702, 300]]])
    expect(sizes(parts, 'Półka')).toEqual([[564, 18, 372]])
    expect(sizes(parts, 'Dno szuflady')).toEqual([[489, 16, 326]])
    expect(named(parts, 'Bok szuflady').map((p) => p.size[2])).toEqual([326, 326])
  })

  test('an inset back shortens the top panel of a hung cabinet and the fixed shelves of a niche', () => {
    const upper = buildCabinetModel({ cabinet_type: 'upper', width_mm: 600, depth_mm: 320, back: 'inset', sections: [door(0)] }, 720).parts
    expect(placed(upper, 'Wieniec górny')).toEqual([[[564, 18, 302], [18, 702, 18]]])
    expect(placed(upper, 'Wieniec dolny')).toEqual([[[564, 18, 302], [18, 0, 18]]])
    const oven = { kind: 'niche', appliance: 'oven', height_mm: 595, front: false } as const
    const tall = buildCabinetModel({ cabinet_type: 'tall', width_mm: 600, depth_mm: 560, back: 'inset', sections: [door(1), oven, door(1)] }, 2100).parts
    expect(sizes(tall, 'Półka stała')).toEqual([[564, 18, 542], [564, 18, 542]])
    expect(sizes(tall, 'Wieniec górny')).toEqual([[564, 18, 542]])
  })
})

describe('cutList', () => {
  test('groups identical cut parts with quantities and skips fronts and metal sides', () => {
    const spec: CabinetSpec = { cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [low, high, high] }
    const list = cutList(buildCabinetModel(spec, 720).parts)
    expect(list).toContainEqual({ name: 'Bok', a: 720, b: 510, thickness: 18, quantity: 2 })
    expect(list).toContainEqual({ name: 'Plecy szuflady', a: 477, b: 199, thickness: 16, quantity: 2 })
    expect(list).toContainEqual({ name: 'Dno szuflady', a: 489, b: 476, thickness: 16, quantity: 3 })
    expect(list).toContainEqual({ name: 'Plecy', a: 715, b: 595, thickness: 3, quantity: 1 })
    expect(list.some((r) => r.name.startsWith('Front') || r.name === 'Bok szuflady')).toBe(false)
  })

  test('both panels of a hung cabinet are set back from the rear by the hanger setback, 15 mm by default', () => {
    const hung = (extra: Partial<CabinetSpec> = {}, cabinet_type: CabinetSpec['cabinet_type'] = 'upper'): Part[] =>
      buildCabinetModel({ cabinet_type, width_mm: 600, depth_mm: 350, sections: [door(0)], ...extra }, 720).parts
    expect(placed(hung(), 'Wieniec górny')).toEqual([[[564, 18, 335], [18, 702, 15]]])
    expect(placed(hung(), 'Wieniec dolny')).toEqual([[[564, 18, 335], [18, 0, 15]]])
    expect(placed(hung({ hanger_setback_mm: 25 }), 'Wieniec górny')).toEqual([[[564, 18, 325], [18, 702, 25]]])
    expect(placed(hung({ hanger_setback_mm: 25 }), 'Wieniec dolny')).toEqual([[[564, 18, 325], [18, 0, 25]]])
    expect(placed(hung({ hanger_setback_mm: 20 }, 'overhead'), 'Wieniec dolny')).toEqual([[[564, 18, 330], [18, 0, 20]]])
    expect(placed(hung({ hanger_setback_mm: 15, back: 'inset' }), 'Wieniec górny')).toEqual([[[564, 18, 332], [18, 702, 18]]])
    expect(placed(hung({ hanger_setback_mm: 15, back: 'inset' }), 'Wieniec dolny')).toEqual([[[564, 18, 332], [18, 0, 18]]])
    expect(placed(hung({ hanger_setback_mm: 0 }), 'Wieniec dolny')).toEqual([[[564, 18, 350], [18, 0, 0]]])
  })

  test('the hanger setback does not affect a lower cabinet', () => {
    const parts = buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, hanger_setback_mm: 25, sections: [door(0)] }, 720).parts
    expect(placed(parts, 'Wieniec dolny')).toEqual([[[564, 18, 510], [18, 0, 0]]])
  })
})
