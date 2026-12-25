import { useEffect, useState, type ReactNode } from 'react'

// The same element grows, so a 3D canvas inside keeps its camera.
export default function ExpandablePanel({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <>
      {open && <div data-testid="expandable-backdrop" aria-hidden="true" onClick={() => setOpen(false)} className="fixed inset-0 z-40 bg-black/50" />}
      <div
        role={open ? 'dialog' : undefined}
        aria-modal={open || undefined}
        aria-label={open ? label : undefined}
        className={open ? 'fixed inset-4 z-50 overflow-hidden rounded-lg border border-slad bg-pole shadow-2xl' : `relative ${className}`}
      >
        {children}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="absolute right-2 top-2 z-10 rounded-md border border-slad bg-bez-jasny/90 px-2 py-1 text-xs hover:bg-bez"
        >
          {open ? 'Zamknij' : 'Powiększ'}
        </button>
      </div>
    </>
  )
}
