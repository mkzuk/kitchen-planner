import { shortDay } from './dates'
import type { PlannedStage } from './schedule'
import { STAGE_LABELS } from './stages'
import { addWorkdays, isWorkday, workdaysBetween } from './workdays'

export type StageState = Omit<PlannedStage, 'total_minutes'> & {
  total_minutes?: number | null
  done: number
  promised_start?: string
  promised_end: string
  promised_date?: string | null
  handed_over_at?: string | null
  returned_at?: string | null
  actual_end?: string | null
}

export type StageAssessment = {
  expected: number
  behindDays: number
  late: boolean
  forecastEnd: string
  finished: boolean
  reason: string | null
}

export type ProductionAssessment = {
  late: boolean
  reason: string | null
  forecastEnd: string
  kind: 'late' | 'on_time' | 'not_started'
}

const days = (n: number) => (n === 1 ? '1 dzień' : `${n} dni`)

function assessExternal(stage: StageState, today: string): StageAssessment {
  const finished = !!stage.returned_at
  const late = !!stage.promised_date && stage.promised_date < today && !finished
  return {
    expected: 0,
    behindDays: 0,
    late,
    forecastEnd: stage.promised_date ?? stage.planned_end,
    finished,
    reason: late ? `${STAGE_LABELS[stage.stage]}: termin ${shortDay(stage.promised_date!)} minął` : null,
  }
}

export function assessStage(stage: StageState, todayIso: string): StageAssessment {
  if (stage.kind === 'external') return assessExternal(stage, todayIso)

  const finished = stage.done >= stage.total
  if (todayIso < stage.planned_start) {
    return { expected: 0, behindDays: 0, late: false, forecastEnd: stage.planned_end, finished, reason: null }
  }

  const plannedDays = Math.max(1, workdaysBetween(stage.planned_start, stage.planned_end))
  const tempo = stage.total / plannedDays
  const elapsedDays = Math.min(plannedDays, workdaysBetween(stage.planned_start, todayIso) - (isWorkday(todayIso) ? 1 : 0))
  const expected = Math.min(stage.total, elapsedDays * tempo)
  const behindDays = Math.max(0, Math.floor(elapsedDays - stage.done / tempo + 1e-9))
  const overdue = todayIso > stage.planned_end
  const late = !finished && (overdue || behindDays >= 1)

  let reason: string | null = null
  if (late) {
    const label = STAGE_LABELS[stage.stage]
    reason = overdue
      ? `${label}: ${days(workdaysBetween(stage.planned_end, todayIso) - 1)} po planie`
      : `${label}: ${days(behindDays)} za planem`
  }
  const forecastEnd = late
    ? addWorkdays(todayIso, Math.ceil((stage.total - stage.done) / tempo) - 1)
    : stage.planned_end
  return { expected, behindDays, late, forecastEnd, finished, reason }
}

export function assessProduction(stages: StageState[], promisedEnd: string, todayIso: string): ProductionAssessment {
  const assessments = stages.map((s) => assessStage(s, todayIso))
  const forecastEnd = assessments.reduce((max, a) => (a.forecastEnd > max ? a.forecastEnd : max), assessments[0]?.forecastEnd ?? promisedEnd)

  const firstStart = stages.reduce((min, s) => (s.planned_start < min ? s.planned_start : min), stages[0]?.planned_start ?? '')
  const notStarted =
    stages.length > 0 &&
    stages.every((s) => s.done === 0 && !s.handed_over_at) &&
    todayIso < firstStart
  if (notStarted) {
    return { late: false, reason: `start ${shortDay(firstStart)}`, forecastEnd, kind: 'not_started' }
  }

  const firstLate = assessments.find((a) => a.late)
  const late = !!firstLate || forecastEnd > promisedEnd
  const reason =
    firstLate?.reason ?? (forecastEnd > promisedEnd ? `koniec przewidywany ${shortDay(forecastEnd)}, obiecany ${shortDay(promisedEnd)}` : null)
  return { late, reason, forecastEnd, kind: late ? 'late' : 'on_time' }
}
