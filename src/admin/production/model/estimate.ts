import type { WorkshopLoad } from './capacity'
import { delayDays, planFrom, type ProductionNorms } from './schedule'
import type { StageTotals } from './stageTotals'
import { nextWorkday, workdaysBetween } from './workdays'

export type ProductionEstimate = { start: string; end: string; workdays: number; delivery_days: number; lacquer_days?: number; load_delay_days?: number }

export function estimateProduction(totals: StageTotals, norms: ProductionNorms, startIso: string, todayIso: string, load: WorkshopLoad = {}): ProductionEstimate | null {
  if (totals.assembly === 0) return null
  const start = nextWorkday(startIso > todayIso ? startIso : todayIso)
  const ordered = norms.banding_external_default
  const plan = planFrom(totals, norms, start, ordered, load)
  const end = plan[plan.length - 1].planned_end
  const delay = delayDays(plan, planFrom(totals, norms, start, ordered))
  const lacquer = plan.find((s) => s.stage === 'lacquer')
  return {
    start,
    end,
    workdays: workdaysBetween(start, end),
    delivery_days: ordered ? 0 : (norms.material_delivery_days ?? 0),
    ...(lacquer && { lacquer_days: workdaysBetween(lacquer.planned_start, lacquer.planned_end) }),
    ...(delay > 0 && { load_delay_days: delay }),
  }
}
