import type { StageState } from './delays'
import type { ProductionNorms } from './schedule'
import type { StageKey } from './stages'
import { addWorkdays, nextWorkday } from './workdays'

export type WorkshopStage = Exclude<StageKey, 'lacquer'>
export type WorkshopLoad = Partial<Record<StageKey, Record<string, number>>>
export type OpenStage = Pick<StageState, 'stage' | 'kind' | 'total' | 'total_minutes' | 'done' | 'planned_start' | 'planned_end'>

const SEARCH_LIMIT = 400

export function workMinutes(stage: WorkshopStage, amount: number, norms: Pick<ProductionNorms, 'cutting_minutes' | 'drilling_minutes' | 'banding_m_per_hour' | 'packing_minutes'>): number {
  if (stage === 'cutting') return amount * norms.cutting_minutes
  if (stage === 'drilling') return amount * norms.drilling_minutes
  if (stage === 'banding') return (amount / norms.banding_m_per_hour) * 60
  if (stage === 'packing') return amount * norms.packing_minutes
  return amount
}

// Rounded first so a float artefact on an exact multiple does not add a day.
const nothing = (share: number) => !(Number(share.toFixed(9)) > 0)

export function placeWork(minutes: number, earliestIso: string, capacity: number, used: Record<string, number> = {}): { start: string; end: string } {
  let day = nextWorkday(earliestIso)
  let left = minutes / capacity
  if (nothing(left)) return { start: day, end: day }
  let start: string | null = null
  for (let searched = 0; searched < SEARCH_LIMIT; searched++, day = addWorkdays(day, 1)) {
    const free = Math.max(0, capacity - (used[day] ?? 0)) / capacity
    if (nothing(free)) continue
    start ??= day
    left -= free
    if (nothing(left)) return { start, end: day }
  }
  return { start: start ?? day, end: day }
}

function remainingMinutes(stage: WorkshopStage, s: OpenStage, norms: ProductionNorms): number {
  const left = s.total - s.done
  if (stage !== 'assembly') return workMinutes(stage, left, norms)
  return s.total_minutes == null ? left * norms.custom_assembly_minutes : (s.total_minutes * left) / s.total
}

export function workshopLoad(productions: { stages: OpenStage[] }[], norms: ProductionNorms, todayIso: string): WorkshopLoad {
  const load: WorkshopLoad = {}
  for (const { stages } of productions) {
    for (const s of stages) {
      if (s.kind !== 'workshop' || s.stage === 'lacquer' || s.done >= s.total) continue
      const minutes = remainingMinutes(s.stage, s, norms)
      if (!(minutes > 0)) continue
      const from = nextWorkday(s.planned_start > todayIso ? s.planned_start : todayIso)
      const days: string[] = []
      for (let day = from; day <= s.planned_end; day = addWorkdays(day, 1)) days.push(day)
      if (!days.length) days.push(from)
      const perDay = (load[s.stage] ??= {})
      for (const day of days) perDay[day] = (perDay[day] ?? 0) + minutes / days.length
    }
  }
  return load
}
