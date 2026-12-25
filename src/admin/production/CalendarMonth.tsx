import CalendarEntry from './CalendarEntry'
import { useRef } from 'react'
import ResizeHandle from './ResizeHandle'
import { useManualHeight } from './useManualHeight'
import { dayEntries, monthGrid, type CalendarRow, type DayEntry } from './model/calendar'
import { dayKind } from './model/gantt'
import { holidayName } from './model/workdays'

const WEEKDAYS = ['pn', 'wt', 'śr', 'cz', 'pt', 'sb', 'nd']

function entryText(entry: DayEntry, isToday: boolean) {
  return entry.kind === 'stage' && isToday && entry.counter ? `${entry.label} ${entry.counter}` : entry.label
}

export default function CalendarMonth({ rows, anchor, today }: { rows: CalendarRow[]; anchor: string; today: string }) {
  const { weeks, month } = monthGrid(anchor)
  const ref = useRef<HTMLDivElement>(null)
  const { height, handle } = useManualHeight('calendar.height', ref)

  return (
    <div>
    <div ref={ref} style={{ minHeight: height ?? undefined }} className="flex flex-col rounded-xl bg-bez-jasny shadow-sm">
      <div className="grid grid-cols-7 border-b border-bez text-center text-xs text-drewno-jasne">
        {WEEKDAYS.map((d) => (
          <div key={d} className="py-1">
            {d}
          </div>
        ))}
      </div>
      {weeks.map((week) => {
        const cells = week.map((iso) => dayEntries(rows, iso, today))
        return (
          <div key={week[0]} className="grid flex-1 grid-cols-7 border-b border-bez last:border-b-0">
            {week.map((iso, i) => {
              const off = dayKind(iso) === 'off'
              const outside = !iso.startsWith(month)
              const isToday = iso === today
              return (
                <div
                  key={iso}
                  data-day={iso}
                  data-off={off || undefined}
                  data-outside={outside || undefined}
                  data-today={isToday || undefined}
                  className={`min-h-14 min-w-0 border-r border-bez p-0.5 last:border-r-0 sm:min-h-28 sm:p-1 lg:min-h-32 ${off ? 'bg-bez/60' : ''} ${outside ? 'opacity-50' : ''}`}
                >
                  <div className="flex items-baseline gap-1 text-xs">
                    <span className={isToday ? 'rounded-full bg-akcent px-1.5 font-bold text-na-akcencie' : ''}>{Number(iso.slice(8, 10))}</span>
                    {holidayName(iso) && <span className="truncate text-[10px] text-blad">{holidayName(iso)}</span>}
                  </div>
                  <div className="mt-0.5 flex flex-col gap-0.5">
                    {cells[i].map((entry) => (
                      <CalendarEntry
                        key={`${entry.kind}-${entry.quoteId}-${entry.kind === 'stage' ? entry.stage : entry.label}`}
                        entry={entry}
                        text={entryText(entry, isToday)}
                      />
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
      <ResizeHandle {...handle} />
    </div>
  )
}
