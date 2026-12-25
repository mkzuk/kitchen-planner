import { todayIso } from '../dictionary/prices'
import type { StageState } from './model/delays'
import { STAGE_LABELS } from './model/stages'
import { barState, type BarState } from './model/stageView'

const FILL: Record<BarState, string> = {
  late: 'bg-blad',
  external: 'bg-drewno-jasne',
  finished: 'bg-akcent',
  progress: 'bg-akcent',
  not_started: 'bg-slad',
}

export default function StageBars({ stages, today = todayIso() }: { stages: StageState[]; today?: string }) {
  return (
    <div className="flex gap-2">
      {stages.map((s) => {
        const state = barState(s, today)
        const ratio = s.kind === 'external' || s.total === 0 ? 1 : s.done / s.total
        return (
          <div key={s.stage} data-stage={s.stage} data-state={state} className="min-w-0 flex-1">
            <div className="flex justify-between gap-1 text-xs text-drewno-jasne">
              <span className="truncate">{STAGE_LABELS[s.stage]}</span>
              <span className={`tabular-nums ${state === 'late' ? 'text-blad' : ''}`}>{s.kind === 'external' ? 'zewn.' : `${s.done}/${s.total}`}</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-bez">
              <div className={`h-full ${FILL[state]}`} style={{ width: `${Math.round(Math.min(1, ratio) * 100)}%` }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}
