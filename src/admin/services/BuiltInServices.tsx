import { useEffect, useState, type FormEvent } from 'react'
import { formatPrice } from '../accessories/price'
import { grossFromInput, parseVat } from '../dictionary/vat'
import { getFurnitureSettings, updateFurnitureSettings, type FurnitureSettings } from '../plates/api'
import { BUILT_IN_SERVICES, parseBuiltInServices, type BuiltInServiceValues } from './builtIn'

const inputClass = 'w-28 rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'

const toValues = (s: FurnitureSettings): BuiltInServiceValues => ({
  ...(Object.fromEntries(BUILT_IN_SERVICES.map(({ key }) => [key, (s[key] ?? 0).toFixed(2).replace('.', ',')])) as Record<(typeof BUILT_IN_SERVICES)[number]['key'], string>),
  vat_services: String(s.vat_services).replace('.', ','),
})

export default function BuiltInServices({ canEdit }: { canEdit: boolean }) {
  const [values, setValues] = useState<BuiltInServiceValues | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    getFurnitureSettings().then(
      (s) => setValues(toValues(s)),
      () => setMessage({ kind: 'error', text: 'Nie udało się wczytać cen usług stałych. Spróbuj ponownie.' }),
    )
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!values) return
    const parsed = parseBuiltInServices(values)
    if ('error' in parsed) return setMessage({ kind: 'error', text: parsed.error })
    try {
      setValues(toValues(await updateFurnitureSettings(parsed.patch)))
      setMessage({ kind: 'ok', text: 'Zapisano' })
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message })
    }
  }

  const field = (key: keyof BuiltInServiceValues, id: string, label: string, gross: number | null = null) => (
    <div key={id} data-testid="setting-row" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slad/50 py-3 last:border-0">
      <label htmlFor={id} className="w-full text-sm text-drewno-jasne sm:w-96">{label}</label>
      <input id={id} inputMode="decimal" value={values![key]} onChange={(e) => setValues((v) => v && { ...v, [key]: e.target.value })} className={inputClass} />
      {gross !== null && <span className="text-xs text-drewno-jasne">{`brutto ${formatPrice(gross)}`}</span>}
    </div>
  )

  return (
    <section aria-labelledby="built-in-services" className="mb-8">
      <h2 id="built-in-services" className="mb-2 font-serif text-xl font-bold">Usługi stałe</h2>
      <p className="mb-4 max-w-3xl text-sm text-drewno-jasne">Ceny kopiują się do każdego nowego projektu i można je w nim zmienić.</p>
      {!values ? (
        message ? <p role="alert" className="text-sm text-blad">{message.text}</p> : <p className="text-drewno-jasne">Ładowanie…</p>
      ) : (
        <form onSubmit={save} className="flex max-w-3xl flex-col gap-3 rounded-xl bg-bez-jasny p-4 shadow-sm">
          <fieldset disabled={!canEdit} className="contents">
            <div>
              {BUILT_IN_SERVICES.map((service) => field(service.key, service.id, service.label, grossFromInput(values[service.key], parseVat(values.vat_services))))}
              {field('vat_services', 'service-vat', 'VAT usług (%)')}
            </div>
          </fieldset>
          {canEdit && (
            <div>
              <button type="submit" className="rounded-md bg-akcent px-4 py-2 text-na-akcencie hover:brightness-110">Zapisz</button>
            </div>
          )}
          {message && (
            <p role={message.kind === 'error' ? 'alert' : 'status'} className={`w-full text-sm ${message.kind === 'error' ? 'text-blad' : 'text-drewno-jasne'}`}>
              {message.text}
            </p>
          )}
        </form>
      )}
    </section>
  )
}
