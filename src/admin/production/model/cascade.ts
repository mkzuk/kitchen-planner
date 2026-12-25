import type { StageKey, StageKind } from './stages'
import { addWorkdays, isRegularWorkday, nextWorkday, subtractWorkdays, workdaysBetween } from './workdays'

export type StageDates = { stage: StageKey; planned_start: string; planned_end: string }
export type KindedDates = StageDates & { kind?: StageKind }

const later = (a: string, b: string) => (a > b ? a : b)

const boardsAway = (s: Pick<KindedDates, 'stage' | 'kind'>) => s.stage === 'banding' && s.kind === 'external'

export const sharesPeriod = (prev: Pick<KindedDates, 'stage' | 'kind'>, cur: Pick<KindedDates, 'stage' | 'kind'>) => prev.stage === 'cutting' && prev.kind === 'external' && boardsAway(cur)

export const afterBoards = (prev: KindedDates, floor: string) => (boardsAway(prev) ? later(floor, addWorkdays(prev.planned_end, 1)) : floor)

const inChain = (s: Pick<StageDates, 'stage'>) => s.stage !== 'lacquer'

// Both are '' when there is no lacquer: it sorts before every date, so it holds nothing back.
const lacquerEnd = (stages: StageDates[]) => stages.find((s) => !inChain(s))?.planned_end ?? ''

function afterLacquer(stages: StageDates[]): string {
  const end = lacquerEnd(stages)
  return end && addWorkdays(end, 1)
}

const withChain = (stages: KindedDates[], chain: KindedDates[]) => stages.map((s) => chain.find((c) => c.stage === s.stage) ?? s)

function leadIndex(chain: KindedDates[], key: StageKey): number {
  const i = chain.findIndex((s) => s.stage === key)
  return i > 0 && sharesPeriod(chain[i - 1], chain[i]) ? i - 1 : i
}

export const datesOf = ({ stage, kind, planned_start, planned_end }: KindedDates): KindedDates => ({ stage, kind, planned_start, planned_end })

const plain = (stages: KindedDates[]): StageDates[] => stages.map(({ stage, planned_start, planned_end }) => ({ stage, planned_start, planned_end }))

export function durationDays(stage: StageDates): number {
  return Math.max(1, workdaysBetween(stage.planned_start, stage.planned_end))
}

function cascade(chain: KindedDates[], fromIndex: number, offset: number, lacquerBack: string): KindedDates[] {
  const out = chain.map((s) => ({ ...s }))
  for (let i = fromIndex + 1; i < out.length; i++) {
    const prev = out[i - 1]
    const cur = out[i]
    if (sharesPeriod(prev, cur)) {
      cur.planned_start = prev.planned_start
      cur.planned_end = prev.planned_end
      continue
    }
    const duration = durationDays(cur)
    const afterPrev = afterBoards(prev, addWorkdays(prev.planned_start, offset))
    if (cur.planned_start < afterPrev) {
      cur.planned_start = cur.stage === 'assembly' ? later(afterPrev, lacquerBack) : afterPrev
      cur.planned_end = addWorkdays(cur.planned_start, duration - 1)
    }
    cur.planned_end = later(cur.planned_end, addWorkdays(prev.planned_end, offset))
  }
  return out
}

function pushAssembly(stages: KindedDates[], offset: number): KindedDates[] {
  const lacquerBack = afterLacquer(stages)
  const chain = stages.filter(inChain)
  const i = chain.findIndex((s) => s.stage === 'assembly')
  if (i < 0 || chain[i].planned_start >= lacquerBack) return stages
  const moved = chain.map((s, at) => (at === i ? { ...s, planned_start: lacquerBack, planned_end: addWorkdays(lacquerBack, durationDays(s) - 1) } : s))
  return withChain(stages, cascade(moved, i, offset, lacquerBack))
}

export function moveStage(
  stages: KindedDates[],
  key: StageKey,
  newStart: string,
  offset: number,
): StageDates[] {
  let start = nextWorkday(newStart)
  if (key === 'lacquer') {
    const moved = stages.map((s) => (inChain(s) ? s : { ...s, planned_start: start, planned_end: addWorkdays(start, durationDays(s) - 1) }))
    return plain(lacquerEnd(moved) > lacquerEnd(stages) ? pushAssembly(moved, offset) : moved)
  }
  const chain = stages.filter(inChain)
  const i = leadIndex(chain, key)
  if (i < 0) return plain(stages)
  const lacquerBack = afterLacquer(stages)
  const prev = chain[i - 1]
  const duration = durationDays(chain[i])
  if (prev) start = later(start, afterBoards(prev, prev.planned_start))
  if (chain[i].stage === 'assembly') start = later(start, lacquerBack)
  let end = addWorkdays(start, duration - 1)
  if (prev) end = later(end, prev.planned_end)
  const out = chain.map((s) => ({ ...s }))
  out[i] = { ...out[i], planned_start: start, planned_end: end }
  return plain(withChain(stages, cascade(out, i, offset, lacquerBack)))
}

export function resizeStage(
  stages: KindedDates[],
  key: StageKey,
  newEnd: string,
  offset: number,
): StageDates[] {
  if (key === 'lacquer') {
    const resized = stages.map((s) => (inChain(s) ? s : { ...s, planned_end: later(nextWorkday(newEnd), s.planned_start) }))
    return plain(lacquerEnd(resized) > lacquerEnd(stages) ? pushAssembly(resized, offset) : resized)
  }
  const chain = stages.filter(inChain)
  const i = leadIndex(chain, key)
  if (i < 0) return plain(stages)
  const prev = chain[i - 1]
  let end = later(nextWorkday(newEnd), chain[i].planned_start)
  if (prev) end = later(end, prev.planned_end)
  if (chain[i].stage === 'assembly') end = later(end, lacquerEnd(stages))
  const out = chain.map((s) => ({ ...s }))
  out[i] = { ...out[i], planned_end: end }
  return plain(withChain(stages, cascade(out, i, offset, afterLacquer(stages))))
}

export function changedStages(before: StageDates[], after: StageDates[]): StageKey[] {
  return after
    .filter((a) => {
      const b = before.find((s) => s.stage === a.stage)
      return !b || b.planned_start !== a.planned_start || b.planned_end !== a.planned_end
    })
    .map((a) => a.stage)
}

// Expects `days` to be already registered with setDaysOff.
export function shiftForDaysOff(stages: (KindedDates & { finished: boolean })[], days: string[], offset: number): StageDates[] {
  const dates = stages.map(datesOf)
  const added = days.filter(isRegularWorkday)
  const shifted = dates.map((s, i) => {
    if (stages[i].finished || !added.some((d) => d <= s.planned_end)) return s
    const before = added.filter((d) => d < s.planned_start).length
    const inside = added.filter((d) => d >= s.planned_start && d <= s.planned_end).length
    const start = before || added.includes(s.planned_start) ? addWorkdays(s.planned_start, before) : s.planned_start
    return { ...s, planned_start: start, planned_end: addWorkdays(start, workdaysBetween(s.planned_start, s.planned_end) + inside - 1) }
  })
  const chain = shifted.filter(inChain)
  const first = chain.findIndex((s) => !dates.includes(s))
  return plain(first < 0 ? shifted : withChain(shifted, cascade(chain, first, offset, afterLacquer(shifted))))
}

// Expects `days` to be already removed with setDaysOff.
export function unshiftForDaysOff(stages: (KindedDates & { finished: boolean })[], days: string[], today: string): StageDates[] {
  const dates = stages.map(datesOf)
  const removed = days.filter(isRegularWorkday)
  const floor = nextWorkday(today)
  const unshifted = dates.map((s, i) => {
    if (stages[i].finished || !removed.some((d) => d <= s.planned_end)) return s
    const before = removed.filter((d) => d < s.planned_start).length
    const inside = removed.filter((d) => d >= s.planned_start && d <= s.planned_end).length
    const length = Math.max(1, workdaysBetween(s.planned_start, s.planned_end) - inside)
    const start = later(subtractWorkdays(s.planned_start, before), s.planned_start < floor ? s.planned_start : floor)
    return { ...s, planned_start: start, planned_end: addWorkdays(start, length - 1) }
  })
  const chain = unshifted.filter(inChain)
  const finished = new Set(stages.filter((s) => s.finished).map((s) => s.stage))
  for (let i = 1; i < chain.length; i++) {
    if (finished.has(chain[i].stage)) continue
    const prev = chain[i - 1]
    const cur = chain[i]
    const start = later(cur.planned_start, afterBoards(prev, prev.planned_start))
    const fronts = cur.stage === 'assembly' ? lacquerEnd(unshifted) : ''
    const end = later(later(later(cur.planned_end, prev.planned_end), fronts), start)
    if (start !== cur.planned_start || end !== cur.planned_end) chain[i] = { ...cur, planned_start: start, planned_end: end }
  }
  return plain(withChain(unshifted, chain))
}
