import { useEffect, useState, type FormEvent } from 'react'
import { parseVat } from '../dictionary/vat'
import { getFurnitureSettings, updateFurnitureSettings, type FurnitureSettings, type NumericSettingKey } from '../plates/api'

type VatKey = Exclude<NumericSettingKey, 'quote_coefficient'>

const inputClass = 'w-28 rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
const toInput = (v: number) => String(v).replace('.', ',')

export default function VatSettingsForm({
  fields,
  onSaved,
}: {
  fields: { key: VatKey; label: string }[]
  onSaved?: (settings: FurnitureSettings) => void
}) {
  const [values, setValues] = useState<Partial<Record<VatKey, string>>>({})
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    getFurnitureSettings().then(
      (s) => {
        setValues(Object.fromEntries(fields.map((f) => [f.key, toInput(s[f.key])])))
        onSaved?.(s)
      },
      () => setMessage({ kind: 'error', text: 'Nie udało się wczytać stawek VAT. Spróbuj ponownie.' }),
    )
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    const parsed = fields.map((f) => [f.key, parseVat(values[f.key] ?? '')] as const)
    if (parsed.some(([, v]) => v === null)) return setMessage({ kind: 'error', text: 'Podaj stawkę od 0 do 100' })
    try {
      const saved = await updateFurnitureSettings(Object.fromEntries(parsed))
      onSaved?.(saved)
      setMessage({ kind: 'ok', text: 'Zapisano' })
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message })
    }
  }

  return (
    <form onSubmit={save} className="max-w-md rounded-xl bg-bez-jasny p-4 shadow-sm">
      <div data-vat-list className="flex flex-col divide-y divide-slad/50">
        {fields.map((f) => (
          <div key={f.key} data-vat-item className="flex items-center justify-between gap-4 py-2">
            <label htmlFor={`vat-${f.key}`} className="text-sm">{f.label}</label>
            <input
              id={`vat-${f.key}`}
              inputMode="decimal"
              value={values[f.key] ?? ''}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              className={inputClass}
            />
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="submit" className="rounded-md bg-akcent px-4 py-2 text-na-akcencie hover:brightness-110">Zapisz stawki</button>
        {message && (
          <p role={message.kind === 'error' ? 'alert' : 'status'} className={`text-sm ${message.kind === 'error' ? 'text-blad' : 'text-drewno-jasne'}`}>
            {message.text}
          </p>
        )}
      </div>
    </form>
  )
}
