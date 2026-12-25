import { useCallback, useEffect, useMemo, useState } from 'react'
import { todayIso } from '../dictionary/prices'
import { listOpenProductions, loadOffsetDays, setStageDates, type Production } from './api'
import GanttChart from './GanttChart'
import { datesOf, moveStage, resizeStage, type KindedDates, type StageDates } from './model/cascade'
import { assessProduction } from './model/delays'
import { DEFAULT_NORMS } from './model/schedule'
import { defaultAnchor, shiftWindow, timelineFor, WINDOW_LABELS, windowDays, windowFor, windowTitle, ZOOM_LABELS, ZOOM_FACTOR, type Window, type Zoom } from './model/gantt'
import { inputClass, secondaryButton } from './ui'

const WINDOWS: Window[] = ['fortnight', 'threeweeks', 'month', 'quarter']
const ZOOMS: Zoom[] = ['tight', 'normal', 'wide']
const ZOOM_KEY = 'gantt.zoom'

function storedZoom(): Zoom {
  try {
    const z = localStorage.getItem(ZOOM_KEY)
    return z === 'normal' || z === 'wide' ? z : 'tight'
  } catch {
    return 'tight'
  }
}

export default function GanttPage({ today = todayIso(), dayWidth }: { today?: string; dayWidth?: number }) {
  const [items, setItems] = useState<Production[] | null>(null)
  const [offset, setOffset] = useState(DEFAULT_NORMS.stage_offset_days)
  const [loadError, setLoadError] = useState(false)
  const [window, setWindow] = useState<Window>('month')
  const [anchor, setAnchor] = useState(() => defaultAnchor(today))
  const [zoom, setZoomState] = useState<Zoom>(storedZoom)
  const [onlyLate, setOnlyLate] = useState(false)
  const [scrolled, setScrolled] = useState<{ start: string; end: string } | null>(null)
  const [scrollKey, setScrollKey] = useState(0)
  const [search, setSearch] = useState('')
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const [saveError, setSaveError] = useState(false)

  const load = useCallback(
    () =>
      Promise.all([listOpenProductions(), loadOffsetDays()]).then(([productions, days]) => {
        setOffset(days)
        setItems(productions)
      }, () => setLoadError(true)),
    [],
  )

  useEffect(() => {
    load()
  }, [load, today])

  const save = (quoteId: string, plan: (current: KindedDates[]) => StageDates[]) => {
    const production = items?.find((p) => p.quote_id === quoteId)
    if (!production) return Promise.resolve()
    const current = production.stages.map(datesOf)
    setSaveError(false)
    return setStageDates(quoteId, plan(current)).then(load, () => setSaveError(true))
  }

  const rows = useMemo(
    () =>
      (items ?? [])
        .map((p) => ({ production: p, assessment: assessProduction(p.stages, p.promised_end, today), stages: p.stages }))
        .sort((a, b) => Number(b.assessment.late) - Number(a.assessment.late) || a.production.planned_end.localeCompare(b.production.planned_end)),
    [items, today],
  )
  const query = search.trim().toLowerCase()
  const visible = rows.filter((r) => (!onlyLate || r.assessment.late) && `${r.production.quote_name} ${r.production.client_name}`.toLowerCase().includes(query))
  const collapsed = new Set(rows.filter((r) => !(toggled[r.production.quote_id] ?? r.assessment.late)).map((r) => r.production.quote_id))
  const timeline = timelineFor(anchor, window)
  const chosen = windowFor(anchor, window)

  function go(next: string) {
    setAnchor(next)
    setScrolled(null)
    setScrollKey((k) => k + 1)
  }
  function chooseWindow(w: Window) {
    setWindow(w)
    setScrolled(null)
  }

  function setZoom(z: Zoom) {
    setZoomState(z)
    try {
      localStorage.setItem(ZOOM_KEY, z)
    } catch {
      // browser storage may be unavailable
    }
  }

  const toggle = (quoteId: string) => setToggled((prev) => ({ ...prev, [quoteId]: collapsed.has(quoteId) }))

  return (
    <section>
      <h1 className="mb-4 font-serif text-2xl font-bold">Realizacje — harmonogram</h1>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <button type="button" className={secondaryButton} onClick={() => go(shiftWindow(anchor, -1))}>
            ‹
          </button>
          <button type="button" className={secondaryButton} onClick={() => go(defaultAnchor(today))}>
            Dziś
          </button>
          <button type="button" className={secondaryButton} onClick={() => go(shiftWindow(anchor, 1))}>
            ›
          </button>
        </div>
        <div className="flex items-center gap-1">
          {WINDOWS.map((w) => (
            <button key={w} type="button" aria-pressed={window === w} onClick={() => chooseWindow(w)} className={`${secondaryButton} ${window === w ? 'bg-bez font-medium' : ''}`}>
              {WINDOW_LABELS[w]}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          {ZOOMS.map((z) => (
            <button key={z} type="button" aria-pressed={zoom === z} onClick={() => setZoom(z)} className={`${secondaryButton} ${zoom === z ? 'bg-bez font-medium' : ''}`}>
              {ZOOM_LABELS[z]}
            </button>
          ))}
        </div>
        <input type="search" placeholder="Szukaj po nazwie lub kliencie" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputClass} max-w-xs`} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyLate} onChange={(e) => setOnlyLate(e.target.checked)} />
          Tylko opóźnione
        </label>
        <h2 className="ml-auto font-medium">{windowTitle(scrolled ?? chosen)}</h2>
      </div>
      {loadError ? (
        <p className="text-blad">Nie udało się wczytać realizacji. Spróbuj ponownie.</p>
      ) : items === null ? (
        <p className="text-drewno-jasne">Ładowanie…</p>
      ) : (
        <>
          {visible.length === 0 && (
            <p className="mb-2 text-sm text-drewno-jasne">{items.length === 0 ? 'Brak otwartych realizacji' : 'Brak realizacji spełniających warunki'}</p>
          )}
          {saveError && <p className="mb-2 text-blad">Nie udało się zapisać terminów etapu.</p>}
          <GanttChart
            rows={visible}
            days={timeline.days}
            windowDays={windowDays(window)}
            scrollTo={chosen.start}
            scrollKey={scrollKey}
            onVisibleRange={(start, end) => setScrolled({ start, end })}
            today={today}
            offset={offset}
            zoomFactor={ZOOM_FACTOR[zoom]}
            collapsed={collapsed}
            onToggle={toggle}
            onMove={(quoteId, stage, newStart) => save(quoteId, (current) => moveStage(current, stage, newStart, offset))}
            onResize={(quoteId, stage, newEnd) => save(quoteId, (current) => resizeStage(current, stage, newEnd, offset))}
            dayWidth={dayWidth}
          />
        </>
      )}
    </section>
  )
}
