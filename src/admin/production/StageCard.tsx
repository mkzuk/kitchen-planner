import { useState } from 'react'
import { formatDateTime } from '../quotes/dates'
import type { ProductionStageRow, ProgressEntry } from './api'
import { shortDay } from './model/dates'
import { assessStage } from './model/delays'
import DateField from './DateField'
import { STAGE_LABELS } from './model/stages'
import { externalStatus, externalTotalLabel, signedDelta, SOURCE_LABELS, stageUnit } from './model/stageView'
import { inputClass, secondaryButton } from './ui'
import DisclosureSummary from '../DisclosureSummary'

type Props = {
  stage: ProductionStageRow
  history: ProgressEntry[]
  today: string
  disabled: boolean
  error: string | null
  bandingExternal?: boolean
  switchLocked?: boolean
  onBandingExternal?: (external: boolean) => void
  onProgress: (done: number) => void
  onExternalDates: (promisedDate: string | null, handedOverAt: string | null, returnedAt: string | null) => void
  onDates?: (start: string, end: string) => void
}

const card = 'rounded-xl bg-bez-jasny p-4 shadow-sm'

function WorkshopControls({ stage, disabled, onProgress }: Pick<Props, 'stage' | 'disabled' | 'onProgress'>) {
  const [draft, setDraft] = useState<string | null>(null)
  const [outOfRange, setOutOfRange] = useState(false)
  const label = STAGE_LABELS[stage.stage]

  function save(done: number) {
    setDraft(null)
    setOutOfRange(false)
    if (done !== stage.done) onProgress(done)
  }

  function commit() {
    if (draft === null) return
    const done = Number(draft)
    if (draft.trim() === '' || !Number.isInteger(done) || done < 0 || done > stage.total) {
      setOutOfRange(true)
      return
    }
    save(done)
  }

  const step = (delta: number) => save(Math.min(stage.total, Math.max(0, stage.done + delta)))

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={stage.total}
          aria-label={`Zrobione: ${label}`}
          value={draft ?? String(stage.done)}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
          className={`${inputClass} max-w-28 text-lg tabular-nums`}
        />
        <button type="button" disabled={disabled} onClick={() => step(1)} className={secondaryButton}>+1</button>
        <button type="button" disabled={disabled} onClick={() => step(10)} className={secondaryButton}>+10</button>
        <button type="button" disabled={disabled} onClick={() => step(-1)} className={secondaryButton}>−1</button>
        <button type="button" disabled={disabled} onClick={() => save(stage.total)} className={secondaryButton}>Wszystko</button>
      </div>
      {outOfRange && <p className="mt-1 text-sm text-blad">{`Od 0 do ${stage.total}`}</p>}
    </div>
  )
}

function ExternalControls({ stage, today, disabled, onExternalDates }: Pick<Props, 'stage' | 'today' | 'disabled' | 'onExternalDates'>) {
  const promised = stage.promised_date ?? null
  const handed = stage.handed_over_at ?? null
  const returned = stage.returned_at ?? null
  const label = STAGE_LABELS[stage.stage]
  const [draft, setDraft] = useState<string | null>(null)

  function commit() {
    if (draft === null) return
    setDraft(null)
    if ((draft || null) !== promised) onExternalDates(draft || null, handed, returned)
  }

  return (
    <div className="mt-3 flex flex-col gap-2">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Termin obiecany
        <input
          type="date"
          aria-label={`Termin obiecany: ${label}`}
          value={draft ?? promised ?? ''}
          disabled={disabled && draft === null}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
          className={`${inputClass} max-w-44`}
        />
      </label>
      <p className="text-sm text-drewno-jasne">
        {[externalStatus(stage), handed && `oddano ${shortDay(handed)}`, returned && `odebrano ${shortDay(returned)}`].filter(Boolean).join(' · ')}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={disabled || !!handed} onClick={() => onExternalDates(promised, today, returned)} className={secondaryButton}>
          Oddane do wykonawcy
        </button>
        <button type="button" disabled={disabled || !handed || !!returned} onClick={() => onExternalDates(promised, handed, today)} className={secondaryButton}>
          Odebrane
        </button>
        <button
          type="button"
          disabled={disabled || !handed}
          onClick={() => (returned ? onExternalDates(promised, handed, null) : onExternalDates(promised, null, null))}
          className={secondaryButton}
        >
          Cofnij
        </button>
      </div>
    </div>
  )
}

export default function StageCard({ stage, history, today, disabled, error, bandingExternal, switchLocked, onBandingExternal, onProgress, onExternalDates, onDates }: Props) {
  const label = STAGE_LABELS[stage.stage]
  const promisedStart = stage.promised_start ?? stage.planned_start
  const assessment = assessStage(stage, today)
  const ratio = stage.total === 0 ? 1 : Math.min(1, stage.done / stage.total)

  return (
    <section aria-label={label} className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-serif text-lg font-bold">{label}</h2>
        {stage.kind === 'workshop' ? (
          <p className="text-2xl font-semibold tabular-nums">{`${stage.done} / ${stage.total} ${stageUnit(stage.stage, stage.total)}`}</p>
        ) : (
          <p className="text-drewno-jasne">{externalTotalLabel(stage)}</p>
        )}
      </div>
      {stage.kind === 'workshop' && (
        <div className="mt-2 h-3 overflow-hidden rounded-full bg-bez">
          <div className={`h-full ${assessment.late ? 'bg-blad' : 'bg-akcent'}`} style={{ width: `${Math.round(ratio * 100)}%` }} />
        </div>
      )}
      <p className="mt-2 text-sm text-drewno-jasne">
        {`plan ${shortDay(stage.planned_start)} → ${shortDay(stage.planned_end)}`}
        {(promisedStart !== stage.planned_start || stage.promised_end !== stage.planned_end) &&
          ` · obiecano ${shortDay(promisedStart)} → ${shortDay(stage.promised_end)}`}
      </p>
      {onDates && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <DateField label={`Start planowany: ${label}`} value={stage.planned_start} disabled={disabled} onCommit={(start) => onDates(start, stage.planned_end)} />
          →
          <DateField label={`Koniec planowany: ${label}`} value={stage.planned_end} disabled={disabled} onCommit={(end) => onDates(stage.planned_start, end)} />
        </div>
      )}
      {assessment.reason && <p className="mt-1 text-sm text-blad">{assessment.reason}</p>}
      {stage.stage === 'cutting' && !onBandingExternal && (
        <p className="mt-3 text-sm">{`Cięcie i oklejanie: ${SOURCE_LABELS[bandingExternal ? 'external' : 'workshop']}`}</p>
      )}
      {onBandingExternal && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          Cięcie i oklejanie
          <select
            value={bandingExternal ? 'external' : 'workshop'}
            disabled={disabled || switchLocked}
            onChange={(e) => onBandingExternal(e.target.value === 'external')}
            className={`${inputClass} max-w-72`}
          >
            <option value="workshop">{SOURCE_LABELS.workshop}</option>
            <option value="external">{SOURCE_LABELS.external}</option>
          </select>
        </label>
      )}
      {stage.kind === 'workshop' ? (
        <WorkshopControls stage={stage} disabled={disabled} onProgress={onProgress} />
      ) : (
        <ExternalControls stage={stage} today={today} disabled={disabled} onExternalDates={onExternalDates} />
      )}
      {error && <p className="mt-2 text-sm text-blad">{error}</p>}
      {stage.kind === 'workshop' && history.length > 0 && (
        <details className="mt-3 text-sm">
          <DisclosureSummary className="text-drewno-jasne">Historia wpisów</DisclosureSummary>
          <ul className="mt-2 flex flex-col gap-1 tabular-nums">
            {history.map((h, i) => (
              <li key={`${h.at}-${i}`}>{`${formatDateTime(h.at)} · ${signedDelta(h.delta)} · ${h.by_email}`}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
