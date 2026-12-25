import { useEffect, useMemo, useState } from 'react'
import { todayIso } from '../dictionary/prices'
import { listOpenProductions, type Production } from './api'
import DaysOffSection from './DaysOffSection'
import CalendarMonth from './CalendarMonth'
import CalendarWeek from './CalendarWeek'
import { assignColors } from './model/calendar'
import { assessProduction } from './model/delays'
import { rangeFor, rangeTitle, SCOPE_LABELS, shiftAnchor } from './model/gantt'
import { inputClass, secondaryButton } from './ui'

type CalendarScope = 'month' | 'week'
const SCOPES: CalendarScope[] = ['month', 'week']

export default function CalendarPage({ today = todayIso() }: { today?: string }) {
  const [items, setItems] = useState<Production[] | null>(null)
  const [daysOffOpen, setDaysOffOpen] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [scope, setScope] = useState<CalendarScope>('month')
  const [anchor, setAnchor] = useState(today)
  const [onlyLate, setOnlyLate] = useState(false)
  const [search, setSearch] = useState('')

  useEffect(() => {
    listOpenProductions().then(setItems, () => setLoadError(true))
  }, [today])

  const rows = useMemo(
    () =>
      assignColors(
        (items ?? [])
          .map((p) => ({ production: p, assessment: assessProduction(p.stages, p.promised_end, today), stages: p.stages }))
          .sort((a, b) => Number(b.assessment.late) - Number(a.assessment.late) || a.production.planned_end.localeCompare(b.production.planned_end)),
      ),
    [items, today],
  )
  const query = search.trim().toLowerCase()
  const visible = rows.filter((r) => (!onlyLate || r.assessment.late) && `${r.production.quote_name} ${r.production.client_name}`.toLowerCase().includes(query))

  return (
    <section>
      <h1 className="mb-4 font-serif text-2xl font-bold">Realizacje — kalendarz</h1>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <button type="button" className={secondaryButton} onClick={() => setAnchor(shiftAnchor(anchor, scope, -1))}>
            ‹
          </button>
          <button type="button" className={secondaryButton} onClick={() => setAnchor(today)}>
            Dziś
          </button>
          <button type="button" className={secondaryButton} onClick={() => setAnchor(shiftAnchor(anchor, scope, 1))}>
            ›
          </button>
        </div>
        <div className="flex items-center gap-1">
          {SCOPES.map((s) => (
            <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)} className={`${secondaryButton} ${scope === s ? 'bg-bez font-medium' : ''}`}>
              {SCOPE_LABELS[s]}
            </button>
          ))}
        </div>
        <button type="button" className={secondaryButton} onClick={() => setDaysOffOpen(true)}>
          Dni wolne
        </button>
        <input type="search" placeholder="Szukaj po nazwie lub kliencie" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputClass} max-w-xs`} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyLate} onChange={(e) => setOnlyLate(e.target.checked)} />
          Tylko opóźnione
        </label>
        <h2 className="ml-auto font-medium">{rangeTitle(rangeFor(anchor, scope), scope)}</h2>
      </div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-drewno-jasne">
        <li className="flex items-center gap-1">
          <span className="h-3 w-3 rounded bg-sky-700" />
          <span className="h-3 w-3 rounded bg-violet-700" />
          plan (kolor realizacji)
        </li>
        <li className="flex items-center gap-1">
          <span className="h-3 w-3 rounded bg-red-700" />
          za planem
        </li>
        <li className="flex items-center gap-1">
          <span className="h-3 w-3 rounded bg-amber-900" />
          zewnętrzna
        </li>
        <li className="flex items-center gap-1">
          <span className="h-3 w-3 rounded border border-dashed border-sky-700 dark:border-sky-400" />
          termin
        </li>
      </ul>
      {loadError ? (
        <p className="text-blad">Nie udało się wczytać realizacji. Spróbuj ponownie.</p>
      ) : items === null ? (
        <p className="text-drewno-jasne">Ładowanie…</p>
      ) : (
        <>
          {visible.length === 0 && (
            <p className="mb-2 text-sm text-drewno-jasne">{items.length === 0 ? 'Brak otwartych realizacji' : 'Brak realizacji spełniających warunki'}</p>
          )}
          {scope === 'week' ? (
            <CalendarWeek rows={visible} days={rangeFor(anchor, 'week').days.slice(0, 5)} today={today} />
          ) : (
            <CalendarMonth rows={visible} anchor={anchor} today={today} />
          )}
        </>
      )}
      {daysOffOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4" onKeyDown={(e) => e.key === 'Escape' && setDaysOffOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="days-off-title" className="relative mx-auto max-w-3xl rounded-xl bg-bez-jasny p-4 shadow-lg">
            <button type="button" onClick={() => setDaysOffOpen(false)} className={`${secondaryButton} absolute right-4 top-4`}>
              Zamknij
            </button>
            <DaysOffSection onChanged={() => listOpenProductions().then(setItems, () => setLoadError(true))} />
          </div>
        </div>
      )}
    </section>
  )
}
