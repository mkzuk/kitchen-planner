import { Link } from 'react-router'
import { PALETTE, type DayEntry } from './model/calendar'

export default function CalendarEntry({ entry, text, ariaLabel = text }: { entry: DayEntry; text: string; ariaLabel?: string }) {
  const palette = PALETTE[entry.color]
  const tone =
    entry.kind === 'deadline'
      ? `border border-dashed ${entry.overdue ? 'border-red-700 text-red-700 dark:border-red-400 dark:text-red-300' : `${palette.border} ${palette.text}`}`
      : `${entry.late ? 'bg-red-700' : entry.external ? 'bg-amber-900' : palette.bar} text-white`
  return (
    <Link to={`/admin/realizacje/${entry.quoteId}`} aria-label={ariaLabel} title={ariaLabel} className={`truncate rounded px-1 text-[11px] leading-4 ${tone}`}>
      {text}
    </Link>
  )
}
