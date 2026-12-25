import { expect, test } from 'vitest'
import type { Cabinet } from '../../src/admin/cabinets/cabinetLib'
import { frontAreas, frontOffer } from '../../src/admin/quotes/model/frontOffer'

const cabinet = (cabinet_type: Cabinet['cabinet_type'], sections: Cabinet['sections']): Cabinet => ({
  id: cabinet_type,
  name: cabinet_type,
  cabinet_type,
  width_mm: 600,
  depth_mm: cabinet_type === 'upper' ? 350 : 510,
  is_active: true,
  listed: true,
  sections,
  accessories: [],
})
const door = { kind: 'door' as const, leaf_count: 1 as const, items: [] }
const heights = { lower_height_mm: 720, upper_height_mm: 700 }

test('front areas are summed per cabinet group from the fronts of the model; open niches add nothing; a dishwasher front counts as lower', () => {
  const areas = frontAreas(
    [cabinet('lower', [door]), cabinet('lower', [door]), cabinet('dishwasher', []), cabinet('upper', [door]), cabinet('tall', [{ kind: 'niche', appliance: 'oven', niche_height_mm: 595, has_front: false }, door])],
    heights,
  )
  expect(areas.lower).toBeCloseTo(3 * 0.596 * 0.716, 6)
  expect(areas.upper).toBeCloseTo(0.596 * 0.696, 6)
  expect(areas.tall).toBeCloseTo(0.596 * (2100 - 631 - 4) / 1000, 6)
  expect(areas.topper).toBe(0)
})

test('the offer prices each front type per m², keeps worktop and custom cabinets at cost × coefficient, then applies the discount', () => {
  const offer = frontOffer({
    areas: { lower: 6.9, upper: 2.7, tall: 0, topper: 0 },
    projectFront: 'acryl',
    groupFronts: { upper: 'egger' },
    fronts: { acryl: { name: 'Akryl mat', price: 2400, vat_rate: 23 }, egger: { name: 'Laminat EGGER', price: 1800, vat_rate: 23 } },
    coefficient: 2,
    others: [{ label: 'Blat', net: 500, vat_rate: 23 }],
    discountPct: 10,
  })
  expect(offer.lines).toEqual([
    { label: 'Kuchnia z frontami Akryl mat', m2: 6.9, price: 2400, net: 16560, gross: 20368.8 },
    { label: 'Kuchnia z frontami Laminat EGGER', m2: 2.7, price: 1800, net: 4860, gross: 5977.8 },
    { label: 'Blat', m2: null, price: null, net: 1000, gross: 1230 },
  ])
  expect(offer.missing).toEqual([])
  expect(offer).toMatchObject({ net: 22420, discount_net: 2242, net_after_discount: 20178, gross: 24818.94 })
})

test('groups with fronts but no front type are reported and left out', () => {
  const offer = frontOffer({
    areas: { lower: 2, upper: 1, tall: 0, topper: 0 },
    projectFront: null,
    groupFronts: { lower: 'acryl' },
    fronts: { acryl: { name: 'Akryl mat', price: 2400, vat_rate: 23 } },
    coefficient: 2,
    others: [],
    discountPct: 0,
  })
  expect(offer.lines.map((l) => l.label)).toEqual(['Kuchnia z frontami Akryl mat'])
  expect(offer.missing).toEqual(['upper'])
})
