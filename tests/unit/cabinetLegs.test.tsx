import { render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import type { Cabinet } from '../../src/admin/cabinets/cabinetLib'
import { buildCabinetModel } from '../../src/admin/cabinets/model/cabinetModel'
import { cabinetLegs, itemLegCount, legAccessoryIds, legCount, legHeightOf, legsOf, LEG_DIAMETER_MM, LEG_HEIGHT_MM } from '../../src/admin/cabinets/model/legs'
import CabinetPreview from '../../src/admin/cabinets/preview/CabinetPreview'
import { legMatrices } from '../../src/admin/cabinets/preview/legMatrices'
import type { QuoteItem } from '../../src/admin/quotes/api'
import { overheadBottomOf, quoteSceneItems } from '../../src/admin/quotes/room/sceneItems'
import { Vector3 } from 'three'

const box = { cabinet_type: 'lower' as const, width_mm: 600, depth_mm: 510 }

describe('cabinetLegs', () => {
  test('places four legs inset from the corners by default, as tall as asked', () => {
    expect(cabinetLegs(box)).toEqual({
      height_mm: LEG_HEIGHT_MM,
      diameter_mm: LEG_DIAMETER_MM,
      at: [[50, 460], [550, 460], [50, 50], [550, 50]],
    })
    expect(cabinetLegs(box, 4, 120)?.height_mm).toBe(120)
  })

  test('two legs stand at the front, six split into a front and a back row of three', () => {
    expect(cabinetLegs(box, 2)?.at).toEqual([[50, 460], [550, 460]])
    expect(cabinetLegs({ ...box, width_mm: 1200 }, 6)?.at).toEqual([[50, 460], [600, 460], [1150, 460], [50, 50], [600, 50], [1150, 50]])
  })

  test('narrow cabinets pull the legs in so they stay under the carcass', () => {
    const [[x0], [x1]] = cabinetLegs({ ...box, width_mm: 150, depth_mm: 200 }, 2)!.at
    expect([x0, x1]).toEqual([37.5, 112.5])
  })

  test('hung cabinets, no legs or no height draw nothing', () => {
    expect(cabinetLegs({ ...box, cabinet_type: 'upper' })).toBeNull()
    expect(cabinetLegs({ ...box, cabinet_type: 'overhead' })).toBeNull()
    expect(cabinetLegs(box, 0)).toBeNull()
    expect(cabinetLegs(box, 4, 0)).toBeNull()
  })
})

describe('leg accessories', () => {
  const legIds = legAccessoryIds([
    { id: 'n', type_code: 'legs' },
    { id: 'z', type_code: 'hanger' },
    { id: 'h', type_code: null },
  ])

  test('counts only accessories of the legs type', () => {
    expect([...legIds]).toEqual(['n'])
    expect(legCount([{ accessory_id: 'n', quantity: 4 }, { accessory_id: 'h', quantity: 2 }], legIds)).toBe(4)
  })

  test('a quote item can replace the cabinet accessories or add legs to them', () => {
    const cabinet = { accessories: [{ accessory_id: 'n', quantity: 4 }] }
    expect(itemLegCount(cabinet, {}, legIds)).toBe(4)
    expect(itemLegCount(cabinet, { own_accessories: true, extra_accessories: [{ accessory_id: 'h', quantity: 1 }] }, legIds)).toBe(0)
    expect(itemLegCount(cabinet, { extra_accessories: [{ accessory_id: 'n', quantity: 2 }] }, legIds)).toBe(6)
    expect(legsOf({ ...box, ...cabinet }, legIds)?.at).toHaveLength(4)
  })

  test('the plinth height is the leg height; without a plinth legs keep the standard height', () => {
    expect(legHeightOf(150)).toBe(150)
    expect(legHeightOf(0)).toBe(LEG_HEIGHT_MM)
    expect(legHeightOf(undefined)).toBe(LEG_HEIGHT_MM)
  })
})

test('the 3D legs hang below the carcass bottom at their positions', () => {
  const [m] = legMatrices(cabinetLegs(box, 4, 100)!, 0.001)
  const position = new Vector3().setFromMatrixPosition(m)
  expect(position.toArray().map((v) => Math.round(v * 1000))).toEqual([50, -50, 460])
  expect(new Vector3().setFromMatrixScale(m).toArray().map((v) => Math.round(v * 1000))).toEqual([40, 100, 40])
})

test('the front view draws each leg column under the carcass and grows by the leg height', () => {
  const model = buildCabinetModel({ ...box, sections: [{ kind: 'door', leaf_count: 1, items: [] }] })
  const { container, unmount } = render(<CabinetPreview model={model} label="Nogi" legs={cabinetLegs(box, 4, 100)} />)
  const legs = [...container.querySelectorAll('rect[data-leg]')]
  expect(legs.map((r) => [r.getAttribute('x'), r.getAttribute('y'), r.getAttribute('height')])).toEqual([
    ['30', '720', '100'],
    ['530', '720', '100'],
  ])
  expect(screen.getByRole('img', { name: 'Nogi — widok z przodu' }).getAttribute('viewBox')).toBe('-20 -20 640 860')
  unmount()
  const { container: plain } = render(<CabinetPreview model={model} label="Bez nóg" />)
  expect(plain.querySelectorAll('rect[data-leg]')).toHaveLength(0)
  expect(screen.getByRole('img', { name: 'Bez nóg — widok z przodu' }).getAttribute('viewBox')).toBe('-20 -20 640 760')
})

describe('room scene', () => {
  const cabinet = (id: string, cabinet_type: Cabinet['cabinet_type'], accessories: Cabinet['accessories'] = []): Cabinet => ({
    id,
    name: id,
    cabinet_type,
    width_mm: 600,
    depth_mm: cabinet_type === 'upper' ? 350 : 510,
    sink: false,
    is_active: true,
    listed: true,
    sections: [{ kind: 'door', leaf_count: 1, items: [] }],
    accessories,
  })
  const legs = { accessory_id: 'n', name: 'Nóżka', price: 2, quantity: 4 }
  const byId = new Map([
    ['lower', cabinet('lower', 'lower', [legs])],
    ['tall', cabinet('tall', 'tall', [{ ...legs, quantity: 2 }])],
    ['upper', cabinet('upper', 'upper')],
    ['topper', cabinet('topper', 'topper')],
    ['dishwasher', cabinet('dishwasher', 'dishwasher')],
  ])
  const at = (cabinet_id: string, offset_mm: number, rest: Partial<QuoteItem> = {}): QuoteItem => ({ cabinet_id, wall: 'north', offset_mm, island_side: null, height_mm: null, host_position: null, ...rest })
  const quote = (items: QuoteItem[], plinth_height_mm = 120) => ({
    lower_height_mm: 720,
    upper_height_mm: 720,
    plinth_height_mm,
    room_width_mm: 6000,
    room_length_mm: 4000,
    island_x_mm: null,
    island_y_mm: null,
    island_rotation: 0 as const,
    items,
  })
  const legIds = new Set(['n'])

  test('cabinets on legs stand at the plinth height with their legs; others stay put', () => {
    const items = quoteSceneItems(
      quote([at('lower', 0), at('tall', 600, { height_mm: 2100 }), at('upper', 1200), at('dishwasher', 1800), at('topper', 0, { host_position: 2, wall: null, offset_mm: null })]),
      byId,
      legIds,
    )
    const [lower, tall, upper, dishwasher, topper] = items
    expect([lower.bottom_mm, lower.legs?.height_mm, lower.legs?.at]).toEqual([120, 120, cabinetLegs(byId.get('lower')!, 4, 120)!.at])
    expect([tall.bottom_mm, tall.legs?.at.length]).toEqual([120, 2])
    expect([upper.bottom_mm, upper.legs]).toEqual([undefined, null])
    expect([dishwasher.bottom_mm, dishwasher.legs, dishwasher.model.height_mm]).toEqual([undefined, null, 840])
    expect(topper.bottom_mm).toBe(2220)
    expect(lower.model.height_mm).toBe(720)
  })

  test('an item that drops the legs accessory stands on the floor; without a plinth legs are the standard height', () => {
    const [own, plain] = quoteSceneItems(quote([at('lower', 0, { own_accessories: true }), at('lower', 600)], 0), byId, legIds)
    expect([own.bottom_mm, own.legs]).toEqual([undefined, null])
    expect(plain.bottom_mm).toBe(LEG_HEIGHT_MM)
  })

  test('overheads sit on top of the lifted tall cabinets', () => {
    const tall = { height_mm: 2200, cabinet: byId.get('tall')! }
    expect(overheadBottomOf([tall], { plinth_height_mm: 120 }, legIds)).toBe(2320)
    expect(overheadBottomOf([tall])).toBe(2200)
  })

  test('without leg accessory data the scene keeps every carcass on the floor', () => {
    const [lower, , , dishwasher] = quoteSceneItems(quote([at('lower', 0), at('tall', 600), at('upper', 1200), at('dishwasher', 1800)]), byId)
    expect([lower.bottom_mm, lower.legs, dishwasher.model.height_mm]).toEqual([undefined, null, 720])
  })
})
