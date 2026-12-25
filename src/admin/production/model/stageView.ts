import { assessStage, type StageState } from './delays'
import type { StageKey } from './stages'

export type BarState = 'late' | 'external' | 'finished' | 'progress' | 'not_started'

export function barState(stage: StageState, today: string): BarState {
  const a = assessStage(stage, today)
  if (a.late) return 'late'
  if (stage.kind === 'external') return 'external'
  if (a.finished) return 'finished'
  return stage.done > 0 ? 'progress' : 'not_started'
}

export const externalStatus = (stage: StageState) => (stage.returned_at ? 'odebrano' : stage.handed_over_at ? 'u wykonawcy' : 'nie oddano')

export function plural(n: number, one: string, few: string, many: string) {
  const tens = n % 100
  if (n === 1) return one
  return n % 10 >= 2 && n % 10 <= 4 && (tens < 12 || tens > 14) ? few : many
}

export function stageUnit(stage: StageKey, n: number): string {
  if (stage === 'banding') return 'mb'
  if (stage === 'assembly' || stage === 'packing') return plural(n, 'szafka', 'szafki', 'szafek')
  return plural(n, 'formatka', 'formatki', 'formatek')
}

export const cabinetsLabel = (n: number) => `${n} ${plural(n, 'szafka', 'szafki', 'szafek')}`

export const SOURCE_LABELS = { workshop: 'Warsztat', external: 'Hurtownia (pocięte i oklejone)' }

export const externalTotalLabel = (stage: StageState) =>
  stage.stage === 'banding'
    ? `${stage.total} mb do oklejenia`
    : `${stage.total} ${plural(stage.total, 'formatka', 'formatki', 'formatek')} ${stage.stage === 'cutting' ? 'do pocięcia' : 'do lakierowania'}`

export const signedDelta = (delta: number) => (delta < 0 ? `−${-delta}` : `+${delta}`)
