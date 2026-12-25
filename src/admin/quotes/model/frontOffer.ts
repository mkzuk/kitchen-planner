import type { CabinetType } from '../../cabinets/model/cabinetModel'
import { groupOf, type CabinetGroup } from './groups'
import { cabinetModelFor } from './panelOverrides'
import { cabinetHeight, type Heights, type QuoteCabinet } from './quoteTotals'

export type GroupAreas = Record<CabinetGroup, number>
export type OfferFront = { name: string; price: number; vat_rate: number }
export type OfferLine = { label: string; m2: number | null; price: number | null; net: number; gross: number; quantity?: string }
export type FrontOffer = { lines: OfferLine[]; missing: CabinetGroup[]; net: number; discount_net: number; net_after_discount: number; gross: number }

const GROUPS: CabinetGroup[] = ['lower', 'upper', 'tall', 'topper', 'overhead']
const money = (v: number) => Math.round(v * 100) / 100
const withVat = (net: number, vat: number) => money(net * (1 + vat / 100))

export function frontAreas(cabinets: QuoteCabinet[], heights: Heights): GroupAreas {
  const areas: GroupAreas = { lower: 0, upper: 0, tall: 0, topper: 0, overhead: 0 }
  for (const c of cabinets) {
    const model = cabinetModelFor(c, cabinetHeight(c, heights))
    for (const p of model.parts) if (p.role === 'front') areas[groupOf(c.cabinet_type)] += (p.size[0] * p.size[1]) / 1_000_000
  }
  return areas
}

export function frontOffer(input: {
  areas: GroupAreas
  projectFront: string | null
  groupFronts: Partial<Record<CabinetType, string>>
  fronts: Record<string, OfferFront>
  coefficient: number
  others: { label: string; net: number; vat_rate: number; quantity?: string }[]
  discountPct: number
}): FrontOffer {
  const byFront = new Map<string, number>()
  const missing: CabinetGroup[] = []
  for (const group of GROUPS) {
    if (!(input.areas[group] > 0)) continue
    const id = input.groupFronts[group] ?? input.projectFront
    if (!id || !input.fronts[id]) missing.push(group)
    else byFront.set(id, (byFront.get(id) ?? 0) + input.areas[group])
  }
  const lines: OfferLine[] = [
    ...[...byFront].map(([id, area]) => {
      const f = input.fronts[id]
      const m2 = money(area)
      const net = money(m2 * f.price)
      return { label: `Kuchnia z frontami ${f.name}`, m2, price: f.price, net, gross: withVat(net, f.vat_rate) }
    }),
    ...input.others.filter((o) => o.net > 0).map((o) => {
      const net = money(o.net * input.coefficient)
      return { label: o.label, m2: null, price: null, net, gross: withVat(net, o.vat_rate), ...(o.quantity ? { quantity: o.quantity } : {}) }
    }),
  ]
  const net = money(lines.reduce((s, l) => s + l.net, 0))
  const discount_net = money((net * input.discountPct) / 100)
  const gross = money(lines.reduce((s, l) => s + l.gross, 0) * (1 - input.discountPct / 100))
  return { lines, missing, net, discount_net, net_after_discount: money(net - discount_net), gross }
}
