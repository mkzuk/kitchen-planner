import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { todayIso } from '../dictionary/prices'
import { getFurnitureSettings } from '../plates/api'
import type { Quote } from '../quotes/api'
import type { QuoteRefs } from '../quotes/quoteRefs'
import { listOpenProductions, loadDaysOff, startProduction } from './api'
import DateField from './DateField'
import { workshopLoad, type OpenStage } from './model/capacity'
import { datesOf, moveStage, resizeStage, type StageDates } from './model/cascade'
import { shortDay, workdaysLabel } from './model/dates'
import { delayDays, planFrom, type PlannedStage, type ProductionNorms } from './model/schedule'
import { STAGE_LABELS } from './model/stages'
import { stageTotals } from './model/stageTotals'
import { SOURCE_LABELS, stageUnit } from './model/stageView'

const inputClass = 'rounded-md border border-slad bg-pole px-2 py-1 focus:outline-2 focus:outline-akcent'
const buttonClass = 'rounded-md px-3 py-1 text-sm'
const cell = 'border-b border-slad/50 px-2 py-2'
const KIND_LABELS = { workshop: 'Warsztat', external: 'Zewnętrzne' }

function withDates(estimate: PlannedStage[], edited: StageDates[]): PlannedStage[] {
  return estimate.map((s) => {
    const d = edited.find((e) => e.stage === s.stage)
    return d ? { ...s, planned_start: d.planned_start, planned_end: d.planned_end } : s
  })
}

export default function StartProductionDialog({ quote, refs, onClose }: { quote: Quote; refs: QuoteRefs; onClose: () => void }) {
  const navigate = useNavigate()
  const [norms, setNorms] = useState<ProductionNorms | null>(null)
  const [open, setOpen] = useState<{ stages: OpenStage[] }[]>([])
  const [bandingExternal, setBandingExternal] = useState(false)
  const [edited, setEdited] = useState<StageDates[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    Promise.all([getFurnitureSettings(), listOpenProductions().catch(() => []), loadDaysOff()]).then(
      ([s, productions]) => (setOpen(productions), setNorms(s), setBandingExternal(s.banding_external_default)),
      (e: Error) => setError(e.message),
    )
  }, [])

  const load = useMemo(() => (norms ? workshopLoad(open, norms, todayIso()) : {}), [open, norms])
  const totals = norms && stageTotals(quote, refs, norms.custom_assembly_minutes)
  const estimate = totals ? planFrom(totals, norms, todayIso(), bandingExternal, load) : []
  const delay = totals ? delayDays(estimate, planFrom(totals, norms, todayIso(), bandingExternal)) : 0
  const stages = edited ? withDates(estimate, edited) : estimate
  const lacquer = stages.find((s) => s.stage === 'lacquer')
  const offset = norms?.stage_offset_days ?? 1

  function switchBanding(external: boolean) {
    setBandingExternal(external)
    setEdited(null)
  }

  async function start() {
    setSaving(true)
    setError(null)
    try {
      await startProduction(quote.id, bandingExternal, stages)
      navigate(`/admin/realizacje/${quote.id}`)
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="start-production-title" className="mx-auto max-w-2xl rounded-xl bg-bez-jasny p-4 shadow-lg">
        <h2 id="start-production-title" className="mb-3 font-serif text-xl font-bold">{`Rozpocznij realizację: ${quote.name}`}</h2>
        {norms ? (
          <div className="flex flex-col gap-3">
            <label className="flex items-center gap-2 text-sm">
              Cięcie i oklejanie
              <select value={bandingExternal ? 'external' : 'workshop'} onChange={(e) => switchBanding(e.target.value === 'external')} className={inputClass}>
                <option value="workshop">{SOURCE_LABELS.workshop}</option>
                <option value="external">{SOURCE_LABELS.external}</option>
              </select>
            </label>
            {!bandingExternal && !!norms.material_delivery_days && (
              <p className="text-sm text-drewno-jasne">{`Cięcie zaplanowano po dostawie materiału: ${workdaysLabel(norms.material_delivery_days)} od dziś. Zmień start Formatek, jeśli materiał będzie wcześniej.`}</p>
            )}
            {lacquer && <p className="text-sm text-drewno-jasne">{`Fronty do lakierowania tniemy i wiercimy od razu, do lakierni trafiają ${shortDay(lacquer.planned_start)}. Korpusy zaplanowano na powrót z lakierni.`}</p>}
            {delay > 0 && <p className="text-sm text-drewno-jasne">{`Plan uwzględnia inne otwarte realizacje: koniec o ${workdaysLabel(delay)} później niż przy pustym warsztacie.`}</p>}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-drewno-jasne">
                  <tr>
                    <th className={`${cell} font-normal`}>Etap</th>
                    <th className={`${cell} font-normal`}>Rodzaj</th>
                    <th className={`${cell} text-right font-normal`}>Ilość</th>
                    <th className={`${cell} font-normal`}>Start</th>
                    <th className={`${cell} font-normal`}>Koniec</th>
                  </tr>
                </thead>
                <tbody>
                  {stages.map((s) => (
                    <tr key={s.stage}>
                      <td className={cell}>{STAGE_LABELS[s.stage]}</td>
                      <td className={cell}>{KIND_LABELS[s.kind]}</td>
                      <td className={`${cell} whitespace-nowrap text-right tabular-nums`}>{s.stage === 'assembly' ? `${s.total} szt. · ${s.total_minutes ?? 0} min` : `${s.total} ${stageUnit(s.stage, s.total)}`}</td>
                      <td className={cell}>
                        <DateField label={`Start: ${STAGE_LABELS[s.stage]}`} value={s.planned_start} onCommit={(start) => setEdited(moveStage(stages.map(datesOf), s.stage, start, offset))} />
                      </td>
                      <td className={cell}>
                        <DateField label={`Koniec: ${STAGE_LABELS[s.stage]}`} value={s.planned_end} onCommit={(end) => setEdited(resizeStage(stages.map(datesOf), s.stage, end, offset))} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <button type="button" onClick={() => setEdited(null)} disabled={!edited} className={`${buttonClass} border border-slad hover:bg-bez disabled:opacity-40`}>Przelicz z norm</button>
            </div>
          </div>
        ) : (
          !error && <p className="text-drewno-jasne">Ładowanie…</p>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-blad">{error}</p>}
        <div className="mt-4 flex gap-2">
          <button onClick={start} disabled={!norms || saving} className={`${buttonClass} bg-akcent text-na-akcencie hover:brightness-110 disabled:opacity-60`}>Rozpocznij</button>
          <button onClick={onClose} className={`${buttonClass} border border-slad hover:bg-bez`}>Anuluj</button>
        </div>
      </div>
    </div>
  )
}
