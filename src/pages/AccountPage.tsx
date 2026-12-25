import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { validateNewPassword } from '../auth/passwordRules'
import { changePassword } from '../auth/passwords'
import PasswordLayout, { fieldClass, labelClass, submitClass } from './PasswordLayout'

export default function AccountPage() {
  const { state } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [saving, setSaving] = useState(false)

  if (state.status === 'loading') return <p className="p-8 text-drewno-jasne">Ładowanie…</p>
  if (state.status === 'signedOut') return <Navigate to="/admin/logowanie" replace />

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (state.status !== 'signedIn') return
    const invalid = validateNewPassword(next, repeat)
    if (invalid) return setMessage({ kind: 'error', text: invalid })
    setSaving(true)
    const error = await changePassword(state.email, current, next)
    setSaving(false)
    if (error) return setMessage({ kind: 'error', text: error })
    setCurrent('')
    setNext('')
    setRepeat('')
    setMessage({ kind: 'ok', text: 'Hasło zostało zmienione' })
  }

  return (
    <PasswordLayout title="Ustawienia konta" back={{ to: state.rola === 'admin' ? '/admin' : '/', label: '← Wróć' }}>
      <p className="mb-6 text-sm text-drewno-jasne">{state.email}</p>
      <form onSubmit={submit}>
        <h2 className="mb-3 font-semibold">Zmiana hasła</h2>
        <label htmlFor="current-password" className={labelClass}>Obecne hasło</label>
        <input id="current-password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={fieldClass} />
        <label htmlFor="new-password" className={labelClass}>Nowe hasło</label>
        <input id="new-password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={fieldClass} />
        <label htmlFor="repeat-password" className={labelClass}>Powtórz nowe hasło</label>
        <input id="repeat-password" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} className={fieldClass} />
        {message && (
          <p role={message.kind === 'error' ? 'alert' : 'status'} className={`mb-4 text-sm ${message.kind === 'error' ? 'text-blad' : 'text-drewno-jasne'}`}>
            {message.text}
          </p>
        )}
        <button type="submit" disabled={saving} className={submitClass}>Zmień hasło</button>
      </form>
    </PasswordLayout>
  )
}
