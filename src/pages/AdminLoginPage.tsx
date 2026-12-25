import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { useAuth } from '../auth/AuthProvider'

const inputClass = 'w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'

export default function AdminLoginPage() {
  const { state, signIn } = useAuth()
  const notice = (useLocation().state as { notice?: unknown } | null)?.notice
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (state.status === 'loading') return <p className="p-8 text-drewno-jasne">Ładowanie…</p>
  if (state.status === 'signedIn') return <Navigate to="/admin" replace />

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setError(null)
    const message = await signIn(email.trim(), password)
    if (message) {
      setError(message)
      setSubmitting(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4">
      <form onSubmit={handleSubmit} className="rounded-xl bg-bez-jasny p-8 shadow-sm">
        <h1 className="mb-6 font-serif text-2xl font-bold">Logowanie</h1>
        {typeof notice === 'string' && <p role="status" className="mb-4 text-sm">{notice}</p>}
        <label className="mb-1 block text-sm text-drewno-jasne" htmlFor="email">E-mail</label>
        <input id="email" type="email" autoComplete="username" required value={email}
          onChange={(e) => setEmail(e.target.value)} className={`${inputClass} mb-4`} />
        <label className="mb-1 block text-sm text-drewno-jasne" htmlFor="password">Hasło</label>
        <input id="password" type="password" autoComplete="current-password" required value={password}
          onChange={(e) => setPassword(e.target.value)} className={`${inputClass} mb-4`} />
        {error && <p role="alert" className="mb-4 text-sm text-blad">{error}</p>}
        <button type="submit" disabled={submitting}
          className="w-full rounded-md bg-akcent py-2 font-medium text-na-akcencie transition hover:brightness-110 disabled:opacity-60">
          {submitting ? 'Logowanie…' : 'Zaloguj'}
        </button>
        <div className="mt-4 flex justify-between text-sm">
          <Link to="/" className="text-drewno-jasne hover:text-akcent">← Wróć</Link>
          <Link to="/haslo/reset" className="text-drewno-jasne hover:text-akcent">Nie pamiętam hasła</Link>
        </div>
      </form>
    </main>
  )
}
