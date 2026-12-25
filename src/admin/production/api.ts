import { db } from '../../lib/db'
import { todayIso } from '../dictionary/prices'
import type { QuoteStatus } from '../quotes/api'
import { changedStages, shiftForDaysOff, unshiftForDaysOff, type StageDates } from './model/cascade'
import type { StageState } from './model/delays'
import { DEFAULT_NORMS, type PlannedStage } from './model/schedule'
import { STAGES, type StageKey } from './model/stages'
import { daysOffList, setDaysOff, type DayOff } from './model/workdays'

export type ProductionStageRow = StageState & { total_minutes: number | null; promised_start: string }
export type ProgressEntry = { stage: StageKey; delta: number; done_after: number; at: string; by_email: string }
export type Production = {
  quote_id: string
  quote_name: string
  client_name: string
  author: string
  status: QuoteStatus
  produced_at?: string | null
  started_at: string
  banding_external: boolean
  promised_end: string
  planned_end: string
  cabinets: number
  stages: ProductionStageRow[]
  progress: ProgressEntry[]
}

type Row = {
  id: string
  name: string
  client_name: string
  status: QuoteStatus
  produced_at: string | null
  profiles: { email: string } | null
  productions: {
    started_at: string
    banding_external: boolean
    promised_end: string
    planned_end: string
    production_stages: ProductionStageRow[]
  } | null
}

export const PRODUCTION_COLUMNS =
  'id, name, client_name, status, produced_at, profiles!quotes_created_by_fkey(email), ' +
  'productions(started_at, banding_external, promised_end, planned_end, production_stages(stage, kind, total, total_minutes, done, planned_start, planned_end, promised_start, promised_end, promised_date, handed_over_at, returned_at, actual_end))'

function fail(error: { code?: string }): never {
  if (error.code === '42501') throw new Error('Brak uprawnień do tej realizacji.')
  if (error.code === '23514') throw new Error('Nieprawidłowe dane realizacji.')
  throw new Error('Nie udało się zapisać zmian. Spróbuj ponownie.')
}

function toProduction(row: Row, progress: ProgressEntry[] = []): Production | null {
  const p = row.productions
  if (!p) return null
  const stages = [...p.production_stages].sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage))
  return {
    quote_id: row.id,
    quote_name: row.name,
    client_name: row.client_name,
    author: row.profiles?.email ?? '',
    status: row.status,
    produced_at: row.produced_at,
    started_at: p.started_at,
    banding_external: p.banding_external,
    promised_end: p.promised_end,
    planned_end: p.planned_end,
    cabinets: stages.find((s) => s.stage === 'assembly')?.total ?? 0,
    stages,
    progress,
  }
}

export async function loadDaysOff(): Promise<DayOff[]> {
  const { data, error } = await db.from('days_off').select('date, name').order('date')
  if (error) throw new Error('Nie udało się wczytać dni wolnych. Spróbuj ponownie.')
  setDaysOff(data)
  return data
}

export async function addDaysOff(days: DayOff[]): Promise<void> {
  const { error } = await db.from('days_off').insert(days)
  if (error?.code === '23505') throw new Error('Któryś z tych dni jest już dniem wolnym.')
  if (error?.code === '42501') throw new Error('Brak uprawnień do zmiany dni wolnych.')
  if (error) throw new Error('Nie udało się dodać dni wolnych. Spróbuj ponownie.')
}

export async function deleteDaysOff(dates: string[]): Promise<void> {
  const { data, error } = await db.from('days_off').delete().in('date', dates).select('date')
  if (error || !data.length) throw new Error('Nie udało się usunąć dni wolnych. Spróbuj ponownie.')
}

export async function renameDaysOff(dates: string[], name: string): Promise<void> {
  const { data, error } = await db.from('days_off').update({ name }).in('date', dates).select('date')
  if (error || !data.length) throw new Error('Nie udało się zmienić nazwy dni wolnych. Spróbuj ponownie.')
}

const isFinished = (s: ProductionStageRow) => (s.kind === 'external' ? !!s.returned_at : s.done >= s.total)

type Plan = { quoteId: string; stages: StageDates[] }
type Replan = (stages: (StageDates & { finished: boolean })[], offset: number) => StageDates[]

async function plans(calendar: (saved: DayOff[]) => DayOff[], replan: Replan): Promise<Plan[]> {
  const [productions, offset] = await Promise.all([listOpenProductions(), loadOffsetDays()])
  const saved = daysOffList()
  setDaysOff(calendar(saved))
  try {
    return productions.flatMap((p) => {
      const before = p.stages.map(({ stage, planned_start, planned_end }) => ({ stage, planned_start, planned_end }))
      const after = replan(p.stages.map((s) => ({ ...s, finished: isFinished(s) })), offset)
      return changedStages(before, after).length ? [{ quoteId: p.quote_id, stages: after }] : []
    })
  } finally {
    setDaysOff(saved)
  }
}

const shiftPlans = (days: string[]) =>
  plans(
    (saved) => [...saved, ...days.filter((day) => !saved.some((d) => d.date === day)).map((date) => ({ date, name: '' }))],
    (stages, offset) => shiftForDaysOff(stages, days, offset),
  )

async function unshiftPlans(days: string[]): Promise<Plan[]> {
  const today = todayIso()
  const removed = days.filter((day) => day >= today)
  if (!removed.length) return []
  return plans(
    (saved) => saved.filter((d) => !removed.includes(d.date)),
    (stages) => unshiftForDaysOff(stages, removed, today),
  )
}

async function savePlans(list: Plan[]): Promise<{ moved: number; failed: number }> {
  let moved = 0
  let failed = 0
  for (const { quoteId, stages } of list) {
    try {
      await setStageDates(quoteId, stages)
      moved++
    } catch {
      failed++
    }
  }
  return { moved, failed }
}

export const countShiftForDaysOff = async (days: string[]): Promise<number> => (await shiftPlans(days)).length

export const shiftProductionsForDaysOff = async (days: string[]) => savePlans(await shiftPlans(days))

export const countUnshiftForDaysOff = async (days: string[]): Promise<number> => (await unshiftPlans(days)).length

export const unshiftProductionsForDaysOff = async (days: string[]) => savePlans(await unshiftPlans(days))

async function listProductions(statuses: QuoteStatus[]): Promise<Production[]> {
  const [{ data, error }] = await Promise.all([db.from('quotes').select(PRODUCTION_COLUMNS).in('status', statuses), loadDaysOff()])
  if (error) fail(error)
  return (data as unknown as Row[]).flatMap((row) => toProduction(row) ?? [])
}

export const listOpenProductions = () => listProductions(['in_production'])
export const listAllProductions = () => listProductions(['in_production', 'produced'])

export async function getProduction(quoteId: string): Promise<Production> {
  const [quote, progress] = await Promise.all([
    db.from('quotes').select(PRODUCTION_COLUMNS).eq('id', quoteId).single(),
    db.from('production_progress').select('stage, delta, done_after, at, by_email').eq('quote_id', quoteId).order('at', { ascending: false }).order('id', { ascending: false }),
    loadDaysOff(),
  ])
  if (quote.error) fail(quote.error)
  if (progress.error) fail(progress.error)
  const production = toProduction(quote.data as unknown as Row, progress.data as ProgressEntry[])
  if (!production) throw new Error('Ten projekt nie ma realizacji.')
  return production
}

export async function canManageProduction(quoteId: string): Promise<boolean> {
  const { data, error } = await db.rpc('can_manage_production', { p_id: quoteId })
  if (error) fail(error)
  return data === true
}

async function rpc(name: string, args: Record<string, unknown>): Promise<void> {
  const { error } = await db.rpc(name, args)
  if (error) fail(error)
}

export async function startProduction(quoteId: string, bandingExternal: boolean, stages: PlannedStage[]): Promise<void> {
  const { error } = await db.rpc('start_production', { p_id: quoteId, p_banding_external: bandingExternal, p_stages: stages })
  if (error) fail(error)
}

export const setStageProgress = (quoteId: string, stage: StageKey, done: number) => rpc('set_stage_progress', { p_id: quoteId, p_stage: stage, p_done: done })

export const setExternalDates = (quoteId: string, stage: StageKey, promisedDate: string | null, handedOverAt: string | null, returnedAt: string | null) =>
  rpc('set_external_dates', { p_id: quoteId, p_stage: stage, p_promised_date: promisedDate, p_handed_over_at: handedOverAt, p_returned_at: returnedAt })

export const setBandingExternal = (quoteId: string, external: boolean) => rpc('set_banding_external', { p_id: quoteId, p_external: external })

export const setStageDates = (quoteId: string, stages: StageDates[]) => rpc('set_stage_dates', { p_id: quoteId, p_stages: stages })

export async function loadOffsetDays(): Promise<number> {
  const { data, error } = await db.rpc('stage_offset_days')
  if (error) fail(error)
  const days = Number(data)
  return data !== null && Number.isFinite(days) && days >= 0 ? days : DEFAULT_NORMS.stage_offset_days
}

export const finishProduction = (quoteId: string) => rpc('finish_production', { p_id: quoteId })

export const revertProduction = (quoteId: string) => rpc('revert_production', { p_id: quoteId })

export const reopenProduction = (quoteId: string) => rpc('reopen_production', { p_id: quoteId })
