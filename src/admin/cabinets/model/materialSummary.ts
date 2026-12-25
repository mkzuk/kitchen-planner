import { roleOf } from '../../quotes/model/materials'
import { cutList, type CabinetModel, type Part } from './cabinetModel'
import { bandingMetres, type EdgeOverrides } from './edgeBanding'

export type MaterialSummary = { carcass_m2: number; back_m2: number; front_m2: number; cut_count: number; banding_m: number }

const round = (v: number) => Math.round(v * 100) / 100
const area = (part: Part) => {
  const [row] = cutList([{ ...part, cut: true }])
  return (row.a * row.b) / 1_000_000
}

export function materialSummary(model: Pick<CabinetModel, 'cabinet_type' | 'parts'>, overrides: EdgeOverrides = {}): MaterialSummary {
  const sum = { carcass: 0, back: 0, front: 0 }
  for (const part of model.parts) {
    const role = roleOf(part)
    if (role && (part.cut || role === 'front')) sum[role === 'drawer' ? 'carcass' : role] += area(part)
  }
  return {
    carcass_m2: round(sum.carcass),
    back_m2: round(sum.back),
    front_m2: round(sum.front),
    cut_count: model.parts.filter((p) => p.cut).length,
    banding_m: round(bandingMetres(model, overrides)),
  }
}
