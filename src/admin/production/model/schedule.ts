import { placeWork, workMinutes, type WorkshopLoad } from './capacity'
import { afterBoards, sharesPeriod } from './cascade'
import type { StageKey, StageKind } from './stages'
import type { StageTotals } from './stageTotals'
import { addWorkdays, nextWorkday, workdaysBetween } from './workdays'

export type ProductionNorms = {
  cutting_minutes: number
  drilling_minutes: number
  banding_m_per_hour: number
  assembly_hours_per_day: number
  custom_assembly_minutes: number
  packing_minutes: number
  external_banding_days: number
  lacquer_days: number
  stage_offset_days: number
  banding_external_default: boolean
  material_delivery_days: number
}

export const DEFAULT_NORMS: ProductionNorms = {
  cutting_minutes: 2,
  drilling_minutes: 2,
  banding_m_per_hour: 80,
  assembly_hours_per_day: 8,
  custom_assembly_minutes: 15,
  packing_minutes: 5,
  external_banding_days: 10,
  lacquer_days: 10,
  stage_offset_days: 1,
  banding_external_default: false,
  material_delivery_days: 4,
}

export const materialReady = (fromIso: string, norms: Pick<ProductionNorms, 'material_delivery_days'>) => addWorkdays(fromIso, norms.material_delivery_days ?? 0)

export type PlannedStage = {
  stage: StageKey
  kind: StageKind
  total: number
  total_minutes?: number
  planned_start: string
  planned_end: string
}

type Draft = Omit<PlannedStage, 'planned_start' | 'planned_end'> & { days?: number; minutes?: number }

const later = (a: string, b: string) => (a > b ? a : b)

export function planStages(
  totals: StageTotals,
  norms: ProductionNorms,
  startIso: string,
  bandingExternal: boolean,
  load: WorkshopLoad = {},
  baseIso: string = startIso,
): PlannedStage[] {
  const capacity = norms.assembly_hours_per_day * 60
  const ordered = Math.max(1, norms.external_banding_days)
  const carcass: Draft[] = [
    bandingExternal
      ? { stage: 'cutting', kind: 'external', total: totals.cutting, days: ordered }
      : { stage: 'cutting', kind: 'workshop', total: totals.cutting, minutes: workMinutes('cutting', totals.cutting, norms) },
    bandingExternal
      ? { stage: 'banding', kind: 'external', total: totals.banding_m, days: ordered }
      : { stage: 'banding', kind: 'workshop', total: totals.banding_m, minutes: workMinutes('banding', totals.banding_m, norms) },
    { stage: 'drilling', kind: 'workshop', total: totals.drilling, minutes: workMinutes('drilling', totals.drilling + totals.movento_sides, norms) },
  ]
  const closing: Draft[] = [
    { stage: 'assembly', kind: 'workshop', total: totals.assembly, total_minutes: totals.assembly_minutes, minutes: workMinutes('assembly', totals.assembly_minutes, norms) },
    { stage: 'packing', kind: 'workshop', total: totals.assembly, minutes: workMinutes('packing', totals.assembly, norms) },
  ]

  // `notBefore` holds back only the first of `drafts`; '' sorts before every date.
  const follow = (planned: PlannedStage[], drafts: Draft[], notBefore: string): PlannedStage[] => {
    const plan = [...planned]
    drafts.forEach(({ days, minutes, ...draft }, i) => {
      const prev = plan[plan.length - 1]
      if (prev && sharesPeriod(prev, draft)) {
        plan.push({ ...draft, planned_start: prev.planned_start, planned_end: prev.planned_end })
        return
      }
      const floor = i === 0 ? notBefore : ''
      const earliest = prev ? later(afterBoards(prev, addWorkdays(prev.planned_start, norms.stage_offset_days)), floor) : floor
      const placed = days === undefined ? placeWork(minutes ?? 0, earliest, capacity, load[draft.stage]) : { start: earliest, end: addWorkdays(earliest, days - 1) }
      const planned_end = prev ? later(placed.end, addWorkdays(prev.planned_end, norms.stage_offset_days)) : placed.end
      plan.push({ ...draft, planned_start: placed.start, planned_end })
    })
    return plan
  }

  const start = nextWorkday(startIso)
  if (!(totals.lacquer > 0)) return follow(follow([], carcass, start), closing, '')

  const fronts = placeWork(totals.lacquer * (norms.cutting_minutes + norms.drilling_minutes), nextWorkday(baseIso), capacity)
  const handedOver = addWorkdays(fronts.end, 1)
  const returned = addWorkdays(handedOver, Math.max(1, norms.lacquer_days) - 1)
  const drilled = (plan: PlannedStage[]) => plan[plan.length - 1].planned_end
  let chain = follow([], carcass, start)
  for (let shift = workdaysBetween(drilled(chain), returned) - 1; shift > 0; shift--) {
    const late = follow([], carcass, addWorkdays(start, shift))
    if (drilled(late) <= returned) {
      chain = late
      break
    }
  }
  const lacquer: PlannedStage = { stage: 'lacquer', kind: 'external', total: totals.lacquer, planned_start: handedOver, planned_end: returned }
  return [...chain, lacquer, ...follow(chain, closing, addWorkdays(returned, 1)).slice(chain.length)]
}

export function planFrom(totals: StageTotals, norms: ProductionNorms, baseIso: string, bandingExternal: boolean, load: WorkshopLoad = {}): PlannedStage[] {
  const base = nextWorkday(baseIso)
  return planStages(totals, norms, bandingExternal ? base : materialReady(base, norms), bandingExternal, load, base)
}

export const delayDays = (plan: PlannedStage[], unloaded: PlannedStage[]) =>
  Math.max(0, workdaysBetween(unloaded[unloaded.length - 1].planned_end, plan[plan.length - 1].planned_end) - 1)
