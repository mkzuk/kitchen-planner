import { useState, type FormEvent } from 'react'
import { requestPasswordReset } from '../auth/passwords'
import { useResetSupported } from '../auth/useResetSupported'
import PasswordLayout, { fieldClass, labelClass, submitClass } from './PasswordLayout'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const supported = useResetSupported()

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSending(true)
    try {
      await requestPasswordReset(email.trim())
    } finally {
      setSending(false)
      setSent(true)
    }
  }

  const back = { to: '/admin/logowanie', label: '← Wróć do logowania' }

  if (supported === null) return <p className="p-8 text-drewno-jasne">Ładowanie…</p>

  if (!supported) {
    return (
      <PasswordLayout title="Nie pamiętam hasła" back={back}>
        <p role="status">Poproś kierownika o ustawienie nowego hasła.</p>
      </PasswordLayout>
    )
  }

  return (
    <PasswordLayout title="Nie pamiętam hasła" back={back}>
      {sent ? (
        <p role="status" className="mb-2">Jeśli konto istnieje, wysłaliśmy link do zmiany hasła. Sprawdź też folder Spam — mail przychodzi od „Furniture Planner”.</p>
      ) : (
        <form onSubmit={submit}>
          <label htmlFor="reset-email" className={labelClass}>E-mail</label>
          <input id="reset-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={fieldClass} />
          <button type="submit" disabled={sending} className={submitClass}>Wyślij link</button>
        </form>
      )}
      <p className="mt-4 text-sm text-drewno-jasne">Jeśli nie dostaniesz maila, poproś managera o ustawienie nowego hasła.</p>
    </PasswordLayout>
  )
}
