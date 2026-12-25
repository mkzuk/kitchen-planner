import { useState, type FormEvent, type ReactNode } from 'react'
import type { ClientInput } from './api'

export const inputClass = 'w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
const buttonClass = 'rounded-md px-3 py-1 text-sm'
export const primaryButton = `${buttonClass} bg-akcent text-na-akcencie hover:brightness-110 disabled:opacity-60`
export const secondaryButton = `${buttonClass} border border-slad hover:bg-bez`
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const EMPTY: ClientInput = { name: '', phone: '', email: '', address: '' }

export default function ClientForm({
  initial = EMPTY,
  onSave,
  onCancel,
  notice,
}: {
  initial?: ClientInput
  onSave: (input: ClientInput) => Promise<void>
  onCancel: () => void
  notice?: (draft: ClientInput) => ReactNode
}) {
  const [draft, setDraft] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const input = { name: draft.name.trim(), phone: draft.phone.trim(), email: draft.email.trim(), address: draft.address.trim() }
    if (!input.name) return setError('Podaj nazwę klienta')
    if (input.email && !EMAIL.test(input.email)) return setError('Podaj poprawny adres e-mail')
    setSaving(true)
    setError(null)
    try {
      await onSave(input)
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  const field = (key: keyof ClientInput, label: string) => (
    <div>
      <label htmlFor={`client-${key}`} className="mb-1 block text-sm text-drewno-jasne">{label}</label>
      {key === 'address' ? (
        <textarea id={`client-${key}`} rows={3} value={draft[key]} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} className={inputClass} />
      ) : (
        <input id={`client-${key}`} value={draft[key]} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} className={inputClass} />
      )}
    </div>
  )

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {field('name', 'Nazwa')}
        {field('phone', 'Telefon')}
        {field('email', 'E-mail')}
      </div>
      {field('address', 'Adres')}
      {notice?.(draft)}
      {error && <p role="alert" className="text-sm text-blad">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className={primaryButton}>Zapisz</button>
        <button type="button" onClick={onCancel} className={secondaryButton}>Anuluj</button>
      </div>
    </form>
  )
}
