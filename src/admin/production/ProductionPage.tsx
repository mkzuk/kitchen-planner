import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useGrants } from '../../permissions/grants'
import ConfirmWordDialog, { type ConfirmWordRequest } from '../dictionary/ConfirmWordDialog'
import { todayIso } from '../dictionary/prices'
import { formatDate } from '../quotes/dates'
import { canManageProduction, finishProduction, getProduction, loadOffsetDays, reopenProduction, revertProduction, setBandingExternal, setExternalDates, setStageDates, setStageProgress, type Production } from './api'
import { changedStages, datesOf, moveStage, resizeStage } from './model/cascade'
import { shortDay } from './model/dates'
import { assessProduction } from './model/delays'
import { STAGE_LABELS, type StageKey } from './model/stages'
import ProductionBadge from './ProductionBadge'
import StageBars from './StageBars'
import StageCard from './StageCard'
import { primaryButton, secondaryButton } from './ui'

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Nie udało się zapisać zmian. Spróbuj ponownie.')

export default function ProductionPage({ today = todayIso() }: { today?: string }) {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { admin } = useGrants()
  const [production, setProduction] = useState<Production | null>(null)
  const [canManage, setCanManage] = useState(false)
  const [offset, setOffset] = useState(1)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [error, setError] = useState<{ stage: StageKey | null; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmation, setConfirmation] = useState<ConfirmWordRequest | null>(null)

  useEffect(() => {
    Promise.all([getProduction(id), canManageProduction(id), loadOffsetDays()]).then(
      ([loaded, manage, offsetDays]) => {
        setProduction(loaded)
        setCanManage(manage)
        setOffset(offsetDays)
      },
      (e) => setLoadError(errorMessage(e)),
    )
  }, [id])

  async function run(stage: StageKey | null, action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
      setProduction(await getProduction(id))
    } catch (e) {
      setError({ stage, message: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  async function revert() {
    try {
      await revertProduction(id)
      navigate(`/admin/projekty/${id}`)
    } catch (e) {
      setError({ stage: null, message: errorMessage(e) })
    }
  }

  if (loadError) return <p className="text-blad">{loadError}</p>
  if (!production) return <p className="text-drewno-jasne">Ładowanie…</p>

  const p = production
  const produced = p.status === 'produced'
  const editable = p.status === 'in_production'
  const assessment = assessProduction(p.stages, p.promised_end, today)
  const last = p.stages.at(-1)
  const packed = !!last && last.done >= last.total
  const notReturned = p.stages.filter((s) => s.kind === 'external' && !s.returned_at).map((s) => STAGE_LABELS[s.stage])
  const canFinish = editable && packed && notReturned.length === 0
  const boardsStarted = p.stages.some((s) => (s.stage === 'cutting' || s.stage === 'banding') && (s.done > 0 || !!s.handed_over_at))

  const confirmClosing = (action: () => Promise<void>) =>
    setConfirmation({
      title: 'Zakończ realizację',
      message: 'Ta zmiana zamknie realizację, a cofnąć ją może tylko manager. Aby potwierdzić, wpisz',
      word: 'Zakończ',
      onConfirm: action,
    })

  function progress(stage: StageKey, done: number) {
    const action = () => run(stage, () => setStageProgress(p.quote_id, stage, done))
    const current = p.stages.find((s) => s.stage === stage)!
    const completes = done >= current.total && done > current.done
    if (completes && (stage === last?.stage || packed) && notReturned.length === 0) confirmClosing(action)
    else action()
  }

  function externalDates(stage: StageKey, promised: string | null, handed: string | null, returned: string | null) {
    const action = () => run(stage, () => setExternalDates(p.quote_id, stage, promised, handed, returned))
    const closes = packed && !!returned && notReturned.length === 1 && notReturned[0] === STAGE_LABELS[stage]
    if (closes) confirmClosing(action)
    else action()
  }

  function stageDates(stage: StageKey, start: string, end: string) {
    const current = p.stages.map(datesOf)
    const before = current.find((s) => s.stage === stage)!
    const next = start !== before.planned_start ? moveStage(current, stage, start, offset) : resizeStage(current, stage, end, offset)
    if (changedStages(current, next).length > 0) run(stage, () => setStageDates(p.quote_id, next))
  }

  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <Link to="/admin/realizacje" className="text-sm text-drewno-jasne hover:underline">← Realizacje</Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="mr-auto font-serif text-2xl font-bold">{p.quote_name}</h1>
          {!produced && <ProductionBadge assessment={assessment} />}
        </div>
        <p className="text-sm text-drewno-jasne">
          {`${p.client_name || 'bez klienta'} · koniec obiecany ${shortDay(p.promised_end)} · planowany ${shortDay(p.planned_end)}`}
          {!produced && assessment.late && ` · przewidywany ${shortDay(assessment.forecastEnd)}`}
          {' · '}
          <Link to={`/admin/projekty/${p.quote_id}`} className="text-akcent hover:underline">Projekt</Link>
        </p>
        {produced && (
          <p className="rounded-xl bg-akcent/15 px-4 py-3 font-medium text-akcent">{`Zrealizowano ${p.produced_at ? formatDate(p.produced_at) : ''}`.trim()}</p>
        )}
        <StageBars stages={p.stages} today={today} />
      </header>

      <div className="flex flex-col gap-3">
        {p.stages.map((s) => (
          <StageCard
            key={s.stage}
            stage={s}
            history={p.progress.filter((h) => h.stage === s.stage)}
            today={today}
            disabled={!editable || busy}
            error={error?.stage === s.stage ? error.message : null}
            bandingExternal={p.banding_external}
            switchLocked={boardsStarted}
            onBandingExternal={s.stage === 'cutting' && canManage ? (external) => run(s.stage, () => setBandingExternal(p.quote_id, external)) : undefined}
            onProgress={(done) => progress(s.stage, done)}
            onExternalDates={(promised, handed, returned) => externalDates(s.stage, promised, handed, returned)}
            onDates={editable ? (start, end) => stageDates(s.stage, start, end) : undefined}
          />
        ))}
      </div>

      {editable && packed && notReturned.length > 0 && (
        <p className="text-sm text-drewno-jasne">{`do zamknięcia: ${notReturned.join(', ')} nie odebrana`}</p>
      )}
      {error?.stage === null && <p className="text-sm text-blad">{error.message}</p>}
      <footer className="flex flex-wrap gap-2">
        {editable && canManage && (
          <button
            type="button"
            disabled={!canFinish || busy}
            className={primaryButton}
            onClick={() =>
              setConfirmation({
                title: 'Zakończ realizację',
                message: 'Projekt zostanie oznaczony jako zrealizowany. Aby potwierdzić, wpisz',
                word: 'Zakończ',
                onConfirm: () => run(null, () => finishProduction(p.quote_id)),
              })
            }
          >
            Zakończ realizację
          </button>
        )}
        {admin && produced && (
          <button
            type="button"
            disabled={busy}
            className={secondaryButton}
            onClick={() =>
              setConfirmation({
                title: 'Przywrócić realizację?',
                message: `Aby przywrócić „${p.quote_name}” do realizacji, wpisz`,
                word: 'Przywróć',
                warning: 'Postęp etapów zostaje bez zmian. Realizacja wróci na listę otwartych.',
                onConfirm: () => run(null, () => reopenProduction(p.quote_id)),
              })
            }
          >
            Przywróć do realizacji
          </button>
        )}
        {admin && (
          <button
            type="button"
            disabled={busy}
            className={secondaryButton}
            onClick={() =>
              setConfirmation({
                title: 'Cofnij realizację',
                message: 'Realizacja i cały zapisany postęp zostaną usunięte. Aby potwierdzić, wpisz',
                word: 'Cofnij',
                warning: 'Zamrożone ceny zostaną wyczyszczone, a projekt wróci do stanu „Gotowy do realizacji”.',
                danger: true,
                onConfirm: revert,
              })
            }
          >
            Cofnij realizację
          </button>
        )}
      </footer>
      {confirmation && <ConfirmWordDialog request={confirmation} onClose={() => setConfirmation(null)} />}
    </section>
  )
}
