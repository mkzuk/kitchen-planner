import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { authBackend } from '../auth/backend'
import { INVALID_LINK, PASSWORD_CHANGED, validateNewPassword } from '../auth/passwordRules'
import { setNewPassword } from '../auth/passwords'
import { useResetSupported } from '../auth/useResetSupported'
import PasswordLayout, { fieldClass, labelClass, submitClass } from './PasswordLayout'

const back = { to: '/admin/logowanie', label: '← Przejdź do logowania' }

export default function NewPasswordPage() {
  const supported = useResetSupported()
  const token = useSearchParams()[0].get('token')
  if (supported === null) return <p className="p-8 text-drewno-jasne">Ładowanie…</p>
  if (!supported) return <Navigate to="/admin/logowanie" replace />
  if (authBackend.resetLink === 'session') return <NewPasswordForm />
  return token ? <TokenPasswordForm token={token} /> : <InvalidLink />
}

function InvalidLink() {
  return (
    <PasswordLayout title="Nowe hasło" back={back}>
      <p className="mb-2">{INVALID_LINK}</p>
      <Link to="/haslo/reset" className="text-akcent underline">Poproś o nowy link</Link>
    </PasswordLayout>
  )
}

function PasswordFields({ next, repeat, setNext, setRepeat }: { next: string; repeat: string; setNext(v: string): void; setRepeat(v: string): void }) {
  return (
    <>
      <label htmlFor="recovery-password" className={labelClass}>Nowe hasło</label>
      <input id="recovery-password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={fieldClass} />
      <label htmlFor="recovery-repeat" className={labelClass}>Powtórz nowe hasło</label>
      <input id="recovery-repeat" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} className={fieldClass} />
    </>
  )
}

function TokenPasswordForm({ token }: { token: string }) {
  const { state, signOut } = useAuth()
  const navigate = useNavigate()
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const invalid = validateNewPassword(next, repeat)
    if (invalid) return setError(invalid)
    setSaving(true)
    const failure = await setNewPassword(next, token)
    setSaving(false)
    if (failure) return setError(failure)
    if (state.status === 'signedIn') await signOut()
    navigate('/admin/logowanie', { replace: true, state: { notice: PASSWORD_CHANGED } })
  }

  return (
    <PasswordLayout title="Nowe hasło" back={back}>
      <form onSubmit={submit}>
        <PasswordFields next={next} repeat={repeat} setNext={setNext} setRepeat={setRepeat} />
        {error && <p role="alert" className="mb-4 text-sm text-blad">{error}</p>}
        {error === INVALID_LINK && <Link to="/haslo/reset" className="mb-4 inline-block text-akcent underline">Poproś o nowy link</Link>}
        <button type="submit" disabled={saving} className={submitClass}>Zapisz hasło</button>
      </form>
    </PasswordLayout>
  )
}

function NewPasswordForm() {
  const { state, signOut } = useAuth()
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const invalid = validateNewPassword(next, repeat)
    if (invalid) return setError(invalid)
    setSaving(true)
    const failure = await setNewPassword(next)
    setSaving(false)
    if (failure) return setError(failure)
    setDone(true)
    await signOut()
  }

  if (done) {
    return (
      <PasswordLayout title="Nowe hasło" back={back}>
        <p role="status">{PASSWORD_CHANGED}</p>
      </PasswordLayout>
    )
  }

  if (state.status === 'loading') return <p className="p-8 text-drewno-jasne">Ładowanie…</p>

  if (state.status !== 'signedIn') return <InvalidLink />

  return (
    <PasswordLayout title="Nowe hasło" back={back}>
      <form onSubmit={submit}>
        <PasswordFields next={next} repeat={repeat} setNext={setNext} setRepeat={setRepeat} />
        {error && <p role="alert" className="mb-4 text-sm text-blad">{error}</p>}
        <button type="submit" disabled={saving} className={submitClass}>Zapisz hasło</button>
      </form>
    </PasswordLayout>
  )
}
