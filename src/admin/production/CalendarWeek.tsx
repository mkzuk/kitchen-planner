import { Link } from 'react-router'
import CalendarEntry from './CalendarEntry'
import { weekRows, type CalendarRow, type DayEntry } from './model/calendar'
import { shortDay } from './model/dates'
import { useRef } from 'react'
import ResizeHandle from './ResizeHandle'
import { useManualHeight } from './useManualHeight'
import { dayKind } from './model/gantt'
import { STAGE_LABELS } from './model/stages'
import { holidayName } from './model/workdays'

const WEEKDAYS = ['pn', 'wt', 'śr', 'cz', 'pt']
const LABEL_CELL = 'sticky left-0 z-10 border-r border-bez bg-bez-jasny px-2'

function entryView(entry: DayEntry) {
  const text =
    entry.kind === 'deadline'
      ? entry.label.replace(`${entry.name}: `, '')
      : [`${STAGE_LABELS[entry.stage]}${entry.external ? ' zewn.' : ''}`, entry.counter].filter(Boolean).join(' ')
  return { text, ariaLabel: `${text} — ${entry.name}` }
}

export default function CalendarWeek({ rows, days, today }: { rows: CalendarRow[]; days: string[]; today: string }) {
  const items = weekRows(rows, days, today)
  const grid = { gridTemplateColumns: `10rem repeat(${days.length}, minmax(7rem, 1fr))` }
  const ref = useRef<HTMLDivElement>(null)
  const { height, handle } = useManualHeight('calendar.height', ref)

  return (
    <div>
    <div ref={ref} style={{ height: height ?? undefined }} className="flex flex-col overflow-auto rounded-xl bg-bez-jasny shadow-sm">
      <div className="grid border-b border-bez text-xs text-drewno-jasne" style={grid}>
        <div className={LABEL_CELL} />
        {days.map((iso, i) => {
          const off = dayKind(iso) === 'off'
          const isToday = iso === today
          return (
            <div
              key={iso}
              data-day={iso}
              data-off={off || undefined}
              data-today={isToday || undefined}
              className={`flex items-baseline gap-1 border-r border-bez px-1 py-1 last:border-r-0 ${off ? 'bg-bez/60' : ''}`}
            >
              <span className={isToday ? 'rounded-full bg-akcent px-1.5 font-bold text-na-akcencie' : ''}>
                {WEEKDAYS[i]} {Number(iso.slice(8, 10))}
              </span>
              {holidayName(iso) && <span className="truncate text-[10px] text-blad">{holidayName(iso)}</span>}
            </div>
          )
        })}
      </div>
      {items.length === 0 ? (
        <p className="p-6 text-center text-drewno-jasne">Brak etapów w tym tygodniu</p>
      ) : (
        items.map(({ row, cells }) => (
          <div key={row.production.quote_id} data-row={row.production.quote_id} className="grid flex-1 border-b border-bez last:border-b-0" style={grid}>
            <div className={`${LABEL_CELL} py-1`}>
              <Link to={`/admin/realizacje/${row.production.quote_id}`} className="block truncate text-sm font-medium hover:underline">
                {row.production.quote_name}
              </Link>
              <div className="text-xs text-drewno-jasne">koniec obiecany {shortDay(row.production.promised_end)}</div>
            </div>
            {cells.map((entries, i) => (
              <div
                key={days[i]}
                data-cell={days[i]}
                className={`flex min-w-0 flex-col gap-0.5 border-r border-bez p-1 last:border-r-0 ${dayKind(days[i]) === 'off' ? 'bg-bez/60' : ''}`}
              >
                {entries.map((entry) => {
                  const view = entryView(entry)
                  return (
                    <CalendarEntry
                      key={`${entry.kind}-${entry.kind === 'stage' ? entry.stage : entry.label}`}
                      entry={entry}
                      text={view.text}
                      ariaLabel={view.ariaLabel}
                    />
                  )
                })}
              </div>
            ))}
          </div>
        ))
      )}
    </div>
      <ResizeHandle {...handle} />
    </div>
  )
}
