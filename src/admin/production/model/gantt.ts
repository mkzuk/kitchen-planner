import { assessStage, type StageState } from './delays'
import { shortDay } from './dates'
import { isWorkday } from './workdays'

export type Scope = 'week' | 'month' | 'quarter'

export const SCOPE_LABELS: Record<Scope, string> = { week: 'tydzień', month: 'miesiąc', quarter: 'kwartał' }

export type GanttRange = { start: string; end: string; days: string[] }

const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień']
const MONTHS_GENITIVE = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia']
const ROMAN = ['I', 'II', 'III', 'IV']

const toUtc = (iso: string) => new Date(`${iso}T00:00:00Z`)
const toIso = (d: Date) => d.toISOString().slice(0, 10)
export const shiftDays = (iso: string, n: number) => {
  const d = toUtc(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return toIso(d)
}
const ymd = (iso: string) => ({ y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)) - 1, d: Number(iso.slice(8, 10)) })
const firstOf = (y: number, m: number) => toIso(new Date(Date.UTC(y, m, 1)))
const lastOf = (y: number, m: number) => toIso(new Date(Date.UTC(y, m + 1, 0)))

function bounds(anchor: string, scope: Scope): { start: string; end: string } {
  const { y, m } = ymd(anchor)
  if (scope === 'month') return { start: firstOf(y, m), end: lastOf(y, m) }
  if (scope === 'quarter') {
    const q = Math.floor(m / 3) * 3
    return { start: firstOf(y, q), end: lastOf(y, q + 2) }
  }
  const start = shiftDays(anchor, -((toUtc(anchor).getUTCDay() + 6) % 7))
  return { start, end: shiftDays(start, 6) }
}

export function rangeFor(anchor: string, scope: Scope): GanttRange {
  const { start, end } = bounds(anchor, scope)
  const days: string[] = []
  for (let d = start; d <= end; d = shiftDays(d, 1)) days.push(d)
  return { start, end, days }
}

export function shiftAnchor(anchor: string, scope: Scope, direction: -1 | 1): string {
  if (scope === 'week') return shiftDays(anchor, 7 * direction)
  const { y, m } = ymd(anchor)
  return scope === 'month' ? firstOf(y, m + direction) : firstOf(y, Math.floor(m / 3) * 3 + 3 * direction)
}

export function rangeTitle(range: { start: string; end: string }, scope: Scope): string {
  const s = ymd(range.start)
  if (scope === 'month') return `${MONTHS[s.m]} ${s.y}`
  if (scope === 'quarter') return `${ROMAN[Math.floor(s.m / 3)]} kwartał ${s.y}`
  const e = ymd(range.end)
  if (s.y !== e.y) return `${s.d} ${MONTHS_GENITIVE[s.m]} ${s.y} – ${e.d} ${MONTHS_GENITIVE[e.m]} ${e.y}`
  if (s.m !== e.m) return `${s.d} ${MONTHS_GENITIVE[s.m]} – ${e.d} ${MONTHS_GENITIVE[e.m]} ${e.y}`
  return `${s.d}–${e.d} ${MONTHS_GENITIVE[e.m]} ${e.y}`
}

export function span(days: string[], start: string, end: string) {
  if (!days.length || end < days[0] || start > days[days.length - 1]) return null
  const first = days.findIndex((d) => d >= start)
  const last = days.length - 1 - [...days].reverse().findIndex((d) => d <= end)
  return { from: first, to: last, clippedStart: start < days[0], clippedEnd: end > days[days.length - 1] }
}

export const dayKind = (iso: string): 'work' | 'off' => (isWorkday(iso) ? 'work' : 'off')

export function stageFill(stage: StageState, today: string): { done: number; late: { from: number; to: number } | null } {
  if (stage.kind === 'external') return { done: stage.returned_at ? 1 : 0, late: null }
  const done = stage.total ? stage.done / stage.total : 0
  const assessment = assessStage(stage, today)
  return { done, late: assessment.late ? { from: done, to: assessment.expected / stage.total } : null }
}

export function stageText(stage: StageState, today: string): string {
  if (stage.kind === 'workshop') return assessStage(stage, today).finished ? '✓' : `${stage.done}/${stage.total}`
  if (stage.returned_at) return 'odebrane'
  if (stage.handed_over_at) return 'u wykonawcy'
  return stage.promised_date ? `termin ${shortDay(stage.promised_date)}` : ''
}

export function realizationSpan(stages: Pick<StageState, 'planned_start' | 'planned_end'>[]) {
  return {
    start: stages.map((s) => s.planned_start).reduce((a, b) => (b < a ? b : a)),
    end: stages.map((s) => s.planned_end).reduce((a, b) => (b > a ? b : a)),
  }
}

export type Window = 'fortnight' | 'threeweeks' | 'month' | 'quarter'
export const WINDOW_LABELS: Record<Window, string> = { fortnight: '2 tygodnie', threeweeks: '3 tygodnie', month: 'miesiąc', quarter: 'kwartał' }
const WINDOW_DAYS: Record<Window, number> = { fortnight: 14, threeweeks: 21, month: 35, quarter: 91 }
export const windowDays = (window: Window) => WINDOW_DAYS[window]
const LEAD_WINDOWS = 1
const TIMELINE_WINDOWS = 6

export type Zoom = 'tight' | 'normal' | 'wide'
export const ZOOM_LABELS: Record<Zoom, string> = { tight: 'na ekran', normal: '×1,5', wide: '×2' }
export const ZOOM_FACTOR: Record<Zoom, number> = { tight: 1, normal: 1.5, wide: 2 }

const mondayOf = (iso: string) => shiftDays(iso, -((toUtc(iso).getUTCDay() + 6) % 7))

export function windowFor(anchor: string, window: Window): GanttRange {
  const start = mondayOf(anchor)
  const end = shiftDays(start, WINDOW_DAYS[window] - 1)
  return { start, end, days: Array.from({ length: WINDOW_DAYS[window] }, (_, i) => shiftDays(start, i)) }
}

export function timelineFor(anchor: string, window: Window): GanttRange {
  const length = WINDOW_DAYS[window] * TIMELINE_WINDOWS
  const start = shiftDays(mondayOf(anchor), -WINDOW_DAYS[window] * LEAD_WINDOWS)
  return { start, end: shiftDays(start, length - 1), days: Array.from({ length }, (_, i) => shiftDays(start, i)) }
}

export const defaultAnchor = (today: string) => shiftDays(today, -7)

export const shiftWindow = (anchor: string, direction: -1 | 1) => shiftDays(anchor, 7 * direction)

export function windowTitle({ start, end }: { start: string; end: string }): string {
  const sameYear = start.slice(0, 4) === end.slice(0, 4)
  return `${sameYear ? shortDay(start) : `${shortDay(start)}.${start.slice(0, 4)}`} – ${shortDay(end)}.${end.slice(0, 4)}`
}
