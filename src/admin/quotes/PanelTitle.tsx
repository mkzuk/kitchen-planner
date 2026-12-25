import type { ReactNode } from 'react'
import { ChevronDownIcon } from '../menuIcons'
import { panelBodyId } from './useCollapsedPanels'

export default function PanelTitle({ id, name, collapsed, onToggle, hint, className = '' }: {
  id: string
  name: string
  collapsed: boolean
  onToggle: () => void
  hint?: ReactNode
  className?: string
}) {
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${className}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-controls={panelBodyId(id)}
        aria-label={`${collapsed ? 'Rozwiń' : 'Zwiń'} ${name}`}
        className="flex h-9 w-9 items-center justify-center rounded-md border border-slad text-drewno-jasne hover:bg-bez hover:text-drewno"
      >
        <ChevronDownIcon className={`h-6 w-6 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
      </button>
      <h2 className="font-serif text-xl font-bold">{name}</h2>
      {collapsed && hint && <span className="text-sm text-drewno-jasne">{hint}</span>}
    </div>
  )
}
