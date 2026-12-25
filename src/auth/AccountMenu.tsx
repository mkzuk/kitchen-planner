import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import ThemePicker from '../theme/ThemePicker'
import { useAuth } from './AuthProvider'
import { useSignOutToStart } from './useSignOutToStart'

export default function AccountMenu() {
  const { state } = useAuth()
  const signOut = useSignOutToStart()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const email = state.status === 'signedIn' ? state.email : ''

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const onClick = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onClick)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onClick)
    }
  }, [open])

  return (
    <div ref={root} className="relative ml-auto">
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex max-w-56 items-center gap-1 truncate rounded-md border border-slad px-3 py-1 text-sm hover:bg-bez"
      >
        <span className="truncate">{email}</span>
        <span aria-hidden>▾</span>
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 flex w-60 flex-col gap-3 rounded-xl border border-slad bg-bez-jasny p-3 shadow-lg">
          <Link to="/konto" onClick={() => setOpen(false)} className="rounded-md px-2 py-1 hover:bg-bez">Ustawienia konta</Link>
          <div className="px-2"><ThemePicker /></div>
          <button type="button" onClick={signOut} className="rounded-md px-2 py-1 text-left hover:bg-bez">Wyloguj</button>
        </div>
      )}
    </div>
  )
}
