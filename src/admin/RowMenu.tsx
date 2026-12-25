import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

const secondaryButton = 'rounded-md px-3 py-1 text-sm border border-slad hover:bg-bez disabled:opacity-40'
const menuItemClass = 'px-3 py-1.5 text-left text-sm hover:bg-bez'

export type MenuAction = ({ run: () => void } | { to: string }) & { label: string; ariaLabel?: string }

export default function RowMenu({ open, onToggle, onClose, actions, label = 'Więcej', ariaLabel }: { open: boolean; onToggle: () => void; onClose: () => void; actions: MenuAction[]; label?: string; ariaLabel?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ top: number; right: number } | null>(null)
  useEffect(() => {
    if (!open) return
    const r = ref.current?.getBoundingClientRect()
    if (r) setAt({ top: r.bottom + 4, right: window.innerWidth - r.right })
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const onClick = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose()
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onClose, true)
    document.addEventListener('mousedown', onClick)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onClose, true)
      document.removeEventListener('mousedown', onClick)
    }
  }, [open, onClose])
  return (
    <div ref={ref} className="relative">
      <button onClick={onToggle} aria-haspopup="menu" aria-expanded={open} aria-label={ariaLabel} className={`${secondaryButton} whitespace-nowrap`}>
        {label} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div role="menu" style={at ?? undefined} className="fixed z-20 flex min-w-36 flex-col rounded-md border border-slad bg-bez-jasny py-1 shadow-lg">
          {actions.map((a) =>
            'to' in a ? (
              <Link key={a.label} role="menuitem" to={a.to} aria-label={a.ariaLabel} className={menuItemClass}>{a.label}</Link>
            ) : (
              <button
                key={a.label}
                role="menuitem"
                aria-label={a.ariaLabel}
                onClick={() => {
                  onClose()
                  a.run()
                }}
                className={menuItemClass}
              >
                {a.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  )
}
