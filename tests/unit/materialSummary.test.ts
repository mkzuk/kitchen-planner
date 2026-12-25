import { describe, expect, test } from 'vitest'
import { buildCabinetModel } from '../../src/admin/cabinets/model/cabinetModel'
import { materialSummary } from '../../src/admin/cabinets/model/materialSummary'

const lower = buildCabinetModel({ cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', count: 1 }] }] }, 720)

describe('materialSummary', () => {
  test('a cabinet needs this much carcass board, back and front, in so many cut panels and metres of banding', () => {
    expect(materialSummary(lower)).toEqual({ carcass_m2: 1.42, back_m2: 0.43, front_m2: 0.43, cut_count: 7, banding_m: 4.72 })
  })

  test('the banding follows the cabinet overrides', () => {
    expect(materialSummary(lower, { bok: [2, 2] }).banding_m).toBe(Math.round((4.716 + 2 * (0.72 + 0.51)) * 100) / 100)
  })
})
