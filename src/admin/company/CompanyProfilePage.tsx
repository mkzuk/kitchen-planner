import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { getCompanyProfile, LOGO_TYPES, readLogo, TEXT_FIELDS, updateCompanyProfile, type CompanyProfile } from './api'

const FIELDS: { key: (typeof TEXT_FIELDS)[number]; label: string; multiline?: boolean; type?: string }[] = [
  { key: 'company_name', label: 'Nazwa firmy' },
  { key: 'owner_name', label: 'Imię i nazwisko' },
  { key: 'address', label: 'Adres', multiline: true },
  { key: 'phone', label: 'Telefon', type: 'tel' },
  { key: 'email', label: 'E-mail', type: 'email' },
  { key: 'nip', label: 'NIP (opcjonalnie)' },
  { key: 'website', label: 'Strona www (opcjonalnie)' },
]
const inputClass = 'w-full max-w-md rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
const buttonClass = 'rounded-md border border-slad px-3 py-1 text-sm hover:bg-bez'

export default function CompanyProfilePage() {
  const [profile, setProfile] = useState<CompanyProfile | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    getCompanyProfile().then(setProfile, (e: Error) => setMessage({ kind: 'error', text: e.message }))
  }, [])

  async function pickLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const logo = await readLogo(file)
      setProfile((p) => p && { ...p, logo })
      setMessage(null)
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message })
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!profile) return
    const trimmed = { ...profile, ...Object.fromEntries(TEXT_FIELDS.map((k) => [k, profile[k].trim()])) }
    try {
      setProfile(await updateCompanyProfile(trimmed))
      setMessage({ kind: 'ok', text: 'Zapisano' })
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message })
    }
  }

  return (
    <section>
      <h1 className="mb-2 font-serif text-2xl font-bold">Dane firmy</h1>
      <p className="mb-4 text-sm text-drewno-jasne">Te dane i logo drukują się w nagłówku oferty dla klienta.</p>
      {profile && (
        <form onSubmit={save} className="flex max-w-3xl flex-col gap-4 rounded-xl bg-bez-jasny p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-4 border-b border-slad/50 pb-4">
            <div className="flex h-20 w-60 items-center justify-center rounded-md border border-slad bg-white p-2">
              {profile.logo ? <img src={profile.logo} alt="Logo firmy" className="max-h-full max-w-full object-contain" /> : <span className="text-sm text-drewno-jasne">Brak logo</span>}
            </div>
            <div className="flex flex-col items-start gap-2">
              <label className={`${buttonClass} cursor-pointer focus-within:outline-2 focus-within:outline-akcent`}>
                Wgraj logo
                <input type="file" accept={LOGO_TYPES.join(',')} onChange={pickLogo} className="sr-only" />
              </label>
              {profile.logo && (
                <button type="button" onClick={() => setProfile({ ...profile, logo: null })} className={buttonClass}>Usuń logo</button>
              )}
              <p className="text-xs text-drewno-jasne">PNG, JPG, WebP lub SVG, najwyżej 300 KB.</p>
            </div>
          </div>
          {FIELDS.map(({ key, label, multiline, type }) => (
            <div key={key} className="flex flex-col gap-1">
              <label htmlFor={`company-${key}`} className="text-sm text-drewno-jasne">{label}</label>
              {multiline ? (
                <textarea id={`company-${key}`} rows={3} value={profile[key]} onChange={(e) => setProfile({ ...profile, [key]: e.target.value })} className={inputClass} />
              ) : (
                <input id={`company-${key}`} type={type ?? 'text'} value={profile[key]} onChange={(e) => setProfile({ ...profile, [key]: e.target.value })} className={inputClass} />
              )}
            </div>
          ))}
          <div>
            <button type="submit" className="rounded-md bg-akcent px-4 py-2 text-na-akcencie hover:brightness-110">Zapisz</button>
          </div>
        </form>
      )}
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={`mt-3 text-sm ${message.kind === 'error' ? 'text-blad' : 'text-drewno-jasne'}`}>
          {message.text}
        </p>
      )}
    </section>
  )
}
