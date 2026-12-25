import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import type { Production } from './api'
import { changedStages, datesOf, moveStage, resizeStage, type KindedDates, type StageDates } from './model/cascade'
import ResizeHandle from './ResizeHandle'
import { useManualHeight } from './useManualHeight'
import { shortDay } from './model/dates'
import type { ProductionAssessment, StageState } from './model/delays'
import { holidayName } from './model/workdays'
import { dayKind, realizationSpan, shiftDays, span, stageFill, stageText } from './model/gantt'
import { STAGE_LABELS, type StageKey } from './model/stages'

export type GanttRow = { production: Production; assessment: ProductionAssessment; stages: StageState[] }

type Props = {
  rows: GanttRow[]
  days: string[]
  today: string
  offset: number
  collapsed: Set<string>
  onToggle(quoteId: string): void
  onMove?(quoteId: string, stage: StageKey, newStart: string): Promise<void>
  onResize?(quoteId: string, stage: StageKey, newEnd: string): Promise<void>
  dayWidth?: number
  zoomFactor?: number
  windowDays?: number
  scrollTo?: string
  scrollKey?: number
  onVisibleRange?(start: string, end: string): void
}

type Drag = {
  quoteId: string
  stage: StageKey
  mode: 'move' | 'resize'
  pointerId: number
  startX: number
  startY: number
  dayWidth: number
  origin: KindedDates[]
  preview: StageDates[]
  armed: boolean
  pending?: boolean
}

type BarHandlers = {
  onPointerDown(event: PointerEvent<HTMLDivElement>): void
  onPointerMove(event: PointerEvent<HTMLDivElement>): void
  onPointerUp(event: PointerEvent<HTMLDivElement>): void
  onPointerCancel(event: PointerEvent<HTMLDivElement>): void
}

const LABEL_CELL = 'sticky left-0 z-20 border-r border-slad bg-bez-jasny px-2'
const WEEKDAY_MARKS: Record<number, string> = { 1: 'pn', 5: 'pt' }
const TOUCH_SLOP = 8
const PLAN_FILL = 'bg-slad/40 dark:bg-slate-500/45'
const DONE_FILL = 'bg-akcent dark:bg-amber-800'
const LATE_FILL = 'bg-blad/80 dark:bg-red-800'
const EXTERNAL_FILL = 'bg-drewno dark:bg-slate-600'

const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay()
const calendarDays = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1

function fractionOfVisiblePart(f: number, stage: StageState, days: string[]) {
  const total = calendarDays(stage.planned_start, stage.planned_end)
  const first = stage.planned_start < days[0] ? days[0] : stage.planned_start
  const last = stage.planned_end > days[days.length - 1] ? days[days.length - 1] : stage.planned_end
  const hidden = calendarDays(stage.planned_start, first) - 1
  return Math.min(1, Math.max(0, (f * total - hidden) / calendarDays(first, last)))
}

function previewFor(drag: Drag, delta: number, offset: number): StageDates[] {
  if (delta === 0) return drag.origin
  const current = drag.origin.find((s) => s.stage === drag.stage)!
  return drag.mode === 'move'
    ? moveStage(drag.origin, drag.stage, shiftDays(current.planned_start, delta), offset)
    : resizeStage(drag.origin, drag.stage, shiftDays(current.planned_end, delta), offset)
}

const at = (row: number, from: number, to = from): CSSProperties => ({ gridRow: row, gridColumn: `${from + 2} / ${to + 3}` })

type StageBarProps = { row: number; stage: StageState; name: string; days: string[]; today: string; handlers?: BarHandlers; dragging?: boolean
  height: number }

function StageBar({ row, stage, name, days, today, handlers, dragging = false, height }: StageBarProps) {
  const first = days[0]
  const last = days[days.length - 1]
  // the dragged bar stays mounted at the edge so it keeps the pointer capture
  const s =
    span(days, stage.planned_start, stage.planned_end) ??
    (dragging ? span(days, stage.planned_start > last ? last : stage.planned_start, stage.planned_end < first ? first : stage.planned_end) : null)
  if (!s) return null
  const fill = stageFill(stage, today)
  const text = stageText(stage, today)
  const label = [STAGE_LABELS[stage.stage], text].filter(Boolean).join(' ')
  const done = fractionOfVisiblePart(fill.done, stage, days)
  const late = fill.late && { from: fractionOfVisiblePart(fill.late.from, stage, days), to: fractionOfVisiblePart(fill.late.to, stage, days) }
  return (
    <div
      data-stage={stage.stage}
      data-from={stage.planned_start}
      data-to={stage.planned_end}
      aria-label={`${name} · ${label}, ${shortDay(stage.planned_start)}–${shortDay(stage.planned_end)}`}
      aria-roledescription={handlers && 'pasek etapu'}
      role="img"
      style={{ ...at(row, s.from, s.to), height: `${height}rem`, ...(handlers ? { touchAction: 'pan-y' } : {}) }}
      className={`relative self-center ${dragging ? 'z-20' : 'z-10'} ${handlers ? `select-none ${dragging ? 'cursor-grabbing' : 'cursor-grab'}` : ''}`}
      {...handlers}
    >
      <div className={`absolute inset-0 overflow-hidden ${PLAN_FILL} ${s.clippedStart ? '' : 'rounded-l'} ${s.clippedEnd ? '' : 'rounded-r'}`}>
        <div data-done className={`absolute inset-y-0 left-0 ${stage.kind === 'external' ? EXTERNAL_FILL : DONE_FILL}`} style={{ width: `${done * 100}%` }} />
        {late && late.to > late.from && <div data-late className={`absolute inset-y-0 ${LATE_FILL}`} style={{ left: `${late.from * 100}%`, width: `${(late.to - late.from) * 100}%` }} />}
      </div>
      <span className="relative px-1 text-xs leading-5 whitespace-nowrap">{text}</span>
      {handlers && <span data-handle="end" aria-hidden="true" className="absolute inset-y-0 right-0 w-3 cursor-ew-resize" />}
    </div>
  )
}

function PromisedTick({ row, stage, days }: { row: number; stage: StageState; days: string[] }) {
  if (stage.promised_end === stage.planned_end) return null
  const i = days.indexOf(stage.promised_end)
  if (i < 0) return null
  return <div data-promised={stage.promised_end} aria-hidden style={at(row, i)} className="pointer-events-none z-10 my-0.5 w-0.5 justify-self-end bg-blad" />
}

function Legend() {
  const items: [string, string][] = [
    [PLAN_FILL, 'plan'],
    [DONE_FILL, 'zrobione'],
    [LATE_FILL, 'za planem'],
    [EXTERNAL_FILL, 'zewnętrzna'],
  ]
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-drewno-jasne">
      {items.map(([color, text]) => (
        <li key={text} className="flex items-center gap-1">
          <span className={`inline-block h-3 w-5 rounded-sm ${color}`} />
          {text}
        </li>
      ))}
      <li className="flex items-center gap-1">
        <span className="inline-block h-3 w-0.5 bg-blad" />
        obiecany koniec
      </li>
    </ul>
  )
}

const DAY_MS = 86_400_000
const toUtcDay = (iso: string) => Date.parse(`${iso}T00:00:00Z`)

export default function GanttChart({ rows, days, today, offset, collapsed, onToggle, onMove, onResize, dayWidth, zoomFactor = 1, windowDays = days.length, scrollTo = days[0], scrollKey = 0, onVisibleRange }: Props) {
  const [drag, setDragState] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const setDrag = (next: Drag | null) => {
    dragRef.current = next
    setDragState(next?.armed ? next : null)
  }
  const gridRef = useRef<HTMLDivElement>(null)
  const labelRef = useRef<HTMLDivElement>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const { height, handle } = useManualHeight('gantt.height', wrapperRef)
  const dragging = drag !== null

  useEffect(() => {
    if (!dragging) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !dragRef.current?.pending) {
        dragRef.current = null
        setDragState(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dragging])

  const handlersFor = (quoteId: string, stage: StageKey, stages: StageState[]): BarHandlers | undefined => {
    if (!onMove || !onResize) return undefined
    return {
      onPointerDown(event) {
        if (dragRef.current || !event.isPrimary || event.button !== 0) return
        const grid = gridRef.current?.getBoundingClientRect().width ?? 0
        const label = labelRef.current?.getBoundingClientRect().width ?? 0
        const width = dayWidth ?? (grid - label) / days.length
        if (!(width > 0)) return
        event.preventDefault()
        event.currentTarget.setPointerCapture?.(event.pointerId)
        const origin = stages.map(datesOf)
        const mode = (event.target as Element).closest('[data-handle]') ? 'resize' : 'move'
        const armed = event.pointerType !== 'touch'
        setDrag({ quoteId, stage, mode, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, dayWidth: width, origin, preview: origin, armed })
      },
      onPointerMove(event) {
        const d = dragRef.current
        if (!d || d.pending || event.pointerId !== d.pointerId) return
        const dx = event.clientX - d.startX
        if (!d.armed) {
          const dy = Math.abs(event.clientY - d.startY)
          if (dy > TOUCH_SLOP && dy >= Math.abs(dx)) return setDrag(null)
          if (Math.abs(dx) <= TOUCH_SLOP || Math.abs(dx) <= dy) return
        }
        setDrag({ ...d, armed: true, preview: previewFor(d, Math.round(dx / d.dayWidth), offset) })
      },
      onPointerUp(event) {
        const d = dragRef.current
        if (!d || d.pending || event.pointerId !== d.pointerId) return
        if (!d.armed || !changedStages(d.origin, d.preview).length) return setDrag(null)
        setDrag({ ...d, pending: true })
        const target = d.preview.find((s) => s.stage === d.stage)!
        const saved = d.mode === 'move' ? onMove(d.quoteId, d.stage, target.planned_start) : onResize(d.quoteId, d.stage, target.planned_end)
        saved.finally(() => setDrag(null))
      },
      onPointerCancel(event) {
        const d = dragRef.current
        if (d && !d.pending && event.pointerId === d.pointerId) setDrag(null)
      },
    }
  }

  const todayIndex = days.indexOf(today)
  const firstDay = days[0]
  const dayCount = days.length

  useEffect(() => {
    const wrapper = wrapperRef.current
    const grid = gridRef.current
    const cell = grid?.querySelector<HTMLElement>(`[data-day="${scrollTo}"]`)
    const labelWidth = labelRef.current?.offsetWidth ?? 0
    if (!wrapper || !grid || !cell) return
    const gridLeft = grid.getBoundingClientRect().left
    let target = cell.getBoundingClientRect().left - gridLeft - labelWidth
    const visibleDays = Math.max(1, Math.floor(windowDays / zoomFactor))
    const startIndex = todayIndex - Math.round((toUtcDay(today) - toUtcDay(scrollTo)) / DAY_MS)
    const todayCell = grid.querySelector<HTMLElement>(`[data-day="${today}"]`)
    if (todayCell && todayIndex >= startIndex && todayIndex - startIndex >= visibleDays) {
      const rect = todayCell.getBoundingClientRect()
      target = rect.left - gridLeft - labelWidth - Math.floor(visibleDays / 4) * rect.width
    }
    wrapper.scrollLeft = Math.max(0, target)
  }, [zoomFactor, firstDay, dayCount, scrollTo, scrollKey, windowDays, today, todayIndex, wrapperRef])

  function reportVisible() {
    const wrapper = wrapperRef.current
    const cell = gridRef.current?.querySelector<HTMLElement>('[data-day]')
    const colWidth = cell?.offsetWidth ?? 0
    if (!wrapper || !onVisibleRange || !(colWidth > 0)) return
    const first = Math.min(days.length - 1, Math.max(0, Math.round(wrapper.scrollLeft / colWidth)))
    onVisibleRange(days[first], days[Math.min(days.length - 1, first + windowDays - 1)])
  }
  let line = 1
  const body = rows.flatMap(({ production: p, assessment, stages: planned }) => {
    const preview = drag?.quoteId === p.quote_id ? drag.preview : null
    const stages = preview ? planned.map((st) => ({ ...st, ...preview.find((d) => d.stage === st.stage) })) : planned
    const open = !collapsed.has(p.quote_id)
    const r = ++line
    const whole = realizationSpan(stages)
    const s = span(days, whole.start, whole.end)
    const cells = [
      <div key={`${p.quote_id}-label`} style={{ gridRow: r, gridColumn: 1 }} className={`${LABEL_CELL} border-t py-1`}>
        <button type="button" aria-expanded={open} onClick={() => onToggle(p.quote_id)} className="flex w-full items-center gap-1 text-left text-sm font-medium">
          <span aria-hidden className={`inline-block transition-transform ${open ? 'rotate-90' : ''}`}>
            ›
          </span>
          <span className="truncate">{p.quote_name}</span>
        </button>
        <p className="text-xs text-drewno-jasne">{`koniec obiecany ${shortDay(p.promised_end)}`}</p>
        {p.planned_end !== p.promised_end && <p className="text-xs text-drewno-jasne">{`planowany ${shortDay(p.planned_end)}`}</p>}
      </div>,
      <div key={`${p.quote_id}-row`} style={{ gridRow: r, gridColumn: '2 / -1' }} className="border-t border-slad" />,
    ]
    if (s) {
      cells.push(
        <div key={`${p.quote_id}-span`} data-realization={p.quote_id} style={at(r, s.from, s.to)} className={`z-10 h-1.5 self-center rounded-full ${assessment.late ? 'bg-blad' : 'bg-drewno-jasne/50'}`} />,
      )
    }
    if (!open) return cells
    for (const stage of stages) {
      const sr = ++line
      cells.push(
        <div key={`${p.quote_id}-${stage.stage}-label`} style={{ gridRow: sr, gridColumn: 1 }} className={`${LABEL_CELL} flex items-center pl-6 text-xs`}>
          {stage.kind === 'external' ? `${STAGE_LABELS[stage.stage]} zewn.` : `${STAGE_LABELS[stage.stage]} ${stage.done}/${stage.total}`}
        </div>,
        <StageBar
          key={`${p.quote_id}-${stage.stage}`}
          row={sr}
          stage={stage}
          name={p.quote_name}
          days={days}
          today={today}
          handlers={handlersFor(p.quote_id, stage.stage, planned)}
          dragging={preview !== null && drag?.stage === stage.stage}
          height={1.25 * zoomFactor}
        />,
        <PromisedTick key={`${p.quote_id}-${stage.stage}-promised`} row={sr} stage={stage} days={days} />,
      )
    }
    return cells
  })
  const lastRow = line + 1

  return (
    <div>
      <div ref={wrapperRef} onScroll={reportVisible} style={{ height: height ?? undefined }} className="@container overflow-auto rounded-xl bg-bez-jasny shadow-sm">
        <div ref={gridRef} className="grid min-h-full w-max" style={{ gridTemplateColumns: `16rem repeat(${days.length}, max(1.75rem, calc((100cqw - 16rem) / ${windowDays} * ${zoomFactor})))`, gridTemplateRows: 'auto', gridAutoRows: `minmax(${1.75 * zoomFactor}rem, ${height ? '1fr' : 'auto'})` }}>
          <div ref={labelRef} style={{ gridRow: 1, gridColumn: 1 }} className={LABEL_CELL} />
          {days.map((d, i) => {
            const off = dayKind(d) === 'off'
            const isToday = i === todayIndex
            return (
              <div
                key={d}
                data-day={d}
                data-off={off || undefined}
                title={holidayName(d) ?? undefined}
                data-today={isToday || undefined}
                style={{ gridRow: 1, gridColumn: i + 2 }}
                className={`py-1 text-center text-xs tabular-nums ${isToday ? 'bg-akcent font-bold text-na-akcencie' : off ? 'bg-bez text-drewno-jasne' : ''}`}
              >
                <div>{Number(d.slice(8, 10))}</div>
                <div className="h-4 text-[10px] text-drewno-jasne">{WEEKDAY_MARKS[weekday(d)] ?? ''}</div>
              </div>
            )
          })}
          {days.map((d, i) =>
            dayKind(d) === 'off' ? <div key={`off-${d}`} aria-hidden style={{ gridRow: `2 / ${lastRow}`, gridColumn: i + 2 }} className="bg-bez" /> : null,
          )}
          {body}
          {todayIndex >= 0 && lastRow > 2 && (
            <div aria-hidden style={{ gridRow: `2 / ${lastRow}`, gridColumn: todayIndex + 2 }} className="pointer-events-none z-10 w-0.5 justify-self-center bg-akcent/60" />
          )}
        </div>
      </div>
      <ResizeHandle {...handle} />
      <Legend />
    </div>
  )
}
