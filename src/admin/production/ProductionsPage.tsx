import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { todayIso } from '../dictionary/prices'
import { listAllProductions, listOpenProductions, type Production } from './api'
import { shortDay } from './model/dates'
import { assessProduction, type StageState } from './model/delays'
import { STAGE_LABELS } from './model/stages'
import { cabinetsLabel, externalStatus, stageUnit } from './model/stageView'
import ProductionBadge from './ProductionBadge'
import StageBars from './StageBars'

const inputClass = 'w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'

function StageLine({ stage }: { stage: StageState }) {
  return (
    <li className="flex flex-wrap justify-between gap-x-3 text-sm">
      <span>{`${STAGE_LABELS[stage.stage]} · plan ${shortDay(stage.planned_start)} → ${shortDay(stage.planned_end)}`}</span>
      <span className="tabular-nums text-drewno-jasne">
        {stage.kind === 'external'
          ? `termin ${shortDay(stage.promised_date ?? stage.planned_end)} · ${externalStatus(stage)}`
          : `${stage.done} / ${stage.total} ${stageUnit(stage.stage, stage.total)}`}
      </span>
    </li>
  )
}

export default function ProductionsPage({ today = todayIso(), all = false }: { today?: string; all?: boolean }) {
  const [items, setItems] = useState<Production[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [search, setSearch] = useState('')
  const [onlyLate, setOnlyLate] = useState(false)

  useEffect(() => {
    ;(all ? listAllProductions() : listOpenProductions()).then(setItems, () => setLoadError(true))
  }, [all])

  const assessed = useMemo(
    () =>
      (items ?? [])
        .map((p) => {
          const done = p.status === 'produced'
          const assessment = assessProduction(p.stages, p.promised_end, today)
          return { production: p, assessment, done, late: !done && assessment.late }
        })
        .sort((a, b) =>
          a.done !== b.done
            ? Number(a.done) - Number(b.done)
            : a.done
              ? (b.production.produced_at ?? '').localeCompare(a.production.produced_at ?? '')
              : Number(b.late) - Number(a.late) || a.production.planned_end.localeCompare(b.production.planned_end),
        ),
    [items, today],
  )
  const openCount = assessed.filter((a) => !a.done).length
  const lateCount = assessed.filter((a) => a.late).length
  const query = search.trim().toLowerCase()
  const visible = assessed
    .filter((a) => !onlyLate || a.late)
    .filter(({ production: p }) => `${p.quote_name} ${p.client_name}`.toLowerCase().includes(query))

  return (
    <section>
      <h1 className="mb-4 font-serif text-2xl font-bold">
        {all ? `Realizacje — wszystkie (${assessed.length}), otwarte (${openCount}), opóźnione (${lateCount})` : `Realizacje — otwarte (${openCount}), opóźnione (${lateCount})`}
      </h1>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input type="search" placeholder="Szukaj po nazwie lub kliencie" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputClass} max-w-xs`} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyLate} onChange={(e) => setOnlyLate(e.target.checked)} />
          Tylko opóźnione
        </label>
      </div>
      {loadError ? (
        <p className="text-blad">Nie udało się wczytać realizacji. Spróbuj ponownie.</p>
      ) : items === null ? (
        <p className="text-drewno-jasne">Ładowanie…</p>
      ) : visible.length === 0 ? (
        <p className="rounded-xl bg-bez-jasny p-6 text-center text-drewno-jasne shadow-sm">
          {items.length === 0 ? (all ? 'Brak realizacji' : 'Brak otwartych realizacji') : 'Brak realizacji spełniających warunki'}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.map(({ production: p, assessment, done, late }) => (
            <Link key={p.quote_id} to={`/admin/realizacje/${p.quote_id}`} className={`block rounded-xl border-2 bg-bez-jasny p-4 shadow-sm hover:outline-2 hover:outline-akcent ${late ? 'border-blad' : 'border-transparent'}`}>
              <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="mr-auto font-medium">{p.quote_name}</h3>
                {done ? (
                  <span className="rounded-full bg-bez px-2 py-0.5 text-sm text-drewno-jasne">{`zrealizowana ${shortDay(p.produced_at ?? '')}`}</span>
                ) : (
                  <ProductionBadge assessment={assessment} />
                )}
              </div>
              <p className="mb-3 text-sm text-drewno-jasne">
                {`${p.client_name || 'bez klienta'} · ${cabinetsLabel(p.cabinets)} · koniec obiecany ${shortDay(p.promised_end)}${p.planned_end !== p.promised_end ? ` · planowany ${shortDay(p.planned_end)}` : ''}`}
              </p>
              <StageBars stages={p.stages} today={today} />
              <ul className="mt-3 flex flex-col gap-1">
                {p.stages.map((s) => (
                  <StageLine key={s.stage} stage={s} />
                ))}
              </ul>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}
