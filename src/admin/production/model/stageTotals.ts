import { cabinetDrawers } from '../../cabinets/cabinetLib'
import type { Quote } from '../../quotes/api'
import { accessoriesFor, totalsFor, type QuoteRefs } from '../../quotes/quoteRefs'

export type StageTotals = {
  cutting: number
  drilling: number
  banding_m: number
  lacquer: number
  assembly: number
  assembly_minutes: number
  accessories: number
  movento_sides: number
}

const DEFAULT_ASSEMBLY_MINUTES = 15

export function stageTotals(quote: Quote, refs: QuoteRefs, customAssemblyMinutes: number): StageTotals {
  const custom = quote.custom_cabinets ?? []
  const totals = totalsFor(quote, quote.items, refs, quote.frozen_prices, custom, quote.services ?? [], quote.panels ?? [])
  const lacquered = new Set(refs.plates.filter((p) => p.needs_lacquer).map((p) => p.id))
  const minutes = new Map(refs.cabinets.map((c) => [c.id, c.assembly_minutes ?? DEFAULT_ASSEMBLY_MINUTES]))
  const itemMinutes = quote.items.reduce((sum, i) => sum + (minutes.get(i.cabinet_id) ?? 0), 0)
  const accessories = accessoriesFor(quote, quote.items, refs, quote.frozen_prices, custom)
  const accessoryMinutes = new Map(refs.accessories.map((a) => [a.id, a.assembly_minutes ?? 0]))
  const fittingMinutes = accessories.reduce((sum, a) => sum + a.quantity * (accessoryMinutes.get(a.accessory_id) ?? 0), 0)
  const serviceMinutes = new Map((refs.services ?? []).map((s) => [s.id, s.minutes_per_unit]))
  const extraMinutes = Math.round((quote.services ?? []).reduce((sum, s) => sum + s.quantity * (serviceMinutes.get(s.service_id) ?? 0), 0))
  const moventoIn = new Map(refs.cabinets.map((c) => [c.id, cabinetDrawers(c.sections).filter((d) => d.wooden === 'movento').length]))
  const moventoDrawers = new Set(refs.drawers.filter((d) => d.kind === 'wooden' && d.slide === 'movento').map((d) => d.id))
  const movento =
    quote.items.reduce((sum, i) => sum + (moventoIn.get(i.cabinet_id) ?? 0), 0) +
    custom.reduce((sum, c) => sum + c.drawers.reduce((n, d) => n + (moventoDrawers.has(d.drawer_id) ? d.quantity : 0), 0), 0)
  return {
    cutting: totals.cutting_count,
    drilling: totals.cutting_count,
    banding_m: Math.ceil(totals.banding_m),
    lacquer: totals.materials.filter((l) => l.role === 'front' && lacquered.has(l.plate_id ?? '')).reduce((sum, l) => sum + l.cut_count - (l.extra_count ?? 0), 0),
    assembly: totals.groups.standard.cabinets + totals.groups.custom.cabinets,
    assembly_minutes: itemMinutes + custom.length * customAssemblyMinutes + fittingMinutes + extraMinutes,
    accessories: accessories.reduce((sum, a) => sum + a.quantity, 0),
    movento_sides: 2 * movento,
  }
}
