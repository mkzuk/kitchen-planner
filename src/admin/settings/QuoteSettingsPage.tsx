import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useGrants } from '../../permissions/grants'
import { formatPrice } from '../accessories/price'
import ConfirmWordDialog, { type ConfirmWordRequest } from '../dictionary/ConfirmWordDialog'
import { allows } from '../menu'
import { clearOwnDefaults, getOwnDefaults, saveOwnDefaults, type OwnDefaults } from './ownDefaultsApi'
import { grossFromInput, parseVat } from '../dictionary/vat'
import { getFurnitureSettings, updateFurnitureSettings, type FurnitureSettings } from '../plates/api'
import { BUILT_IN_SERVICES, parseBuiltInServices } from '../services/builtIn'
import { parseCoefficient } from './coefficient'
import { HEIGHT_LIMITS, parseHeight, type HeightKey } from './heights'

const toInput = (v: number) => String(v).replace('.', ',')
const priceInput = (v: number) => v.toFixed(2).replace('.', ',')
const TABS = [
  { id: 'general', label: 'Ogólne' },
  { id: 'materials', label: 'Materiały' },
  { id: 'services', label: 'Usługi zewnętrzne' },
] as const
const SHARES = [
  ['architect_commission_pct', 'Prowizja architekta (%)', 'Prowizja architekta'],
] as const
const inputClass = 'w-28 rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'

export default function QuoteSettingsPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('general')
  const [values, setValues] = useState({ quote_coefficient: '', lower_height_mm: '', upper_height_mm: '', edge_banding_price: '', panel_cutting_price: '', pvc_edge_price: '', thick_banding_price: '', panel_gluing_price: '', worktop_joint_price: '', vat_services: '', architect_commission_pct: '', plate_waste_pct: '' })
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const grants = useGrants()
  const ownMode = !grants.admin && allows(grants, 'settings.own')
  const canEdit = ownMode || allows(grants, 'settings.edit')
  const [shared, setShared] = useState<FurnitureSettings | null>(null)
  const [own, setOwn] = useState<OwnDefaults>({})
  const [confirmation, setConfirmation] = useState<ConfirmWordRequest | null>(null)

  const show = (s: FurnitureSettings) =>
    setValues({
      quote_coefficient: toInput(s.quote_coefficient),
      lower_height_mm: String(s.lower_height_mm),
      upper_height_mm: String(s.upper_height_mm),
      edge_banding_price: priceInput(s.edge_banding_price),
      panel_cutting_price: priceInput(s.panel_cutting_price),
      pvc_edge_price: priceInput(s.pvc_edge_price),
      thick_banding_price: priceInput(s.thick_banding_price ?? 0),
      panel_gluing_price: priceInput(s.panel_gluing_price ?? 0),
      worktop_joint_price: priceInput(s.worktop_joint_price ?? 0),
      vat_services: toInput(s.vat_services),
      architect_commission_pct: toInput(s.architect_commission_pct ?? 0),
      plate_waste_pct: toInput(s.plate_waste_pct ?? 0),
    })

  useEffect(() => {
    Promise.all([getFurnitureSettings(), ownMode ? getOwnDefaults() : {}]).then(
      ([s, mine]) => {
        setShared(s)
        setOwn(mine)
        show({ ...s, ...mine })
      },
      () => setMessage({ kind: 'error', text: 'Nie udało się wczytać ustawień projektów. Spróbuj ponownie.' }),
    )
  }, [ownMode])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (tab === 'services') {
      const parsed = parseBuiltInServices(values)
      return 'error' in parsed ? setMessage({ kind: 'error', text: parsed.error }) : store(parsed.patch)
    }
    if (tab === 'materials') {
      const waste = parseVat(values.plate_waste_pct)
      if (waste === null) return setMessage({ kind: 'error', text: 'Zapas płyty: od 0 do 100 %' })
      return store({ plate_waste_pct: waste })
    }
    const coefficient = parseCoefficient(values.quote_coefficient)
    if (coefficient === null) return setMessage({ kind: 'error', text: 'Podaj liczbę większą od 0 (np. 2,5)' })
    const heights = {} as Record<HeightKey, number>
    for (const key of Object.keys(HEIGHT_LIMITS) as HeightKey[]) {
      const parsed = parseHeight(values[key], key)
      const { min, max, label } = HEIGHT_LIMITS[key]
      if (parsed === null) return setMessage({ kind: 'error', text: `${label}: od ${min} do ${max} mm` })
      heights[key] = parsed
    }
    const shares = {} as Record<(typeof SHARES)[number][0], number>
    for (const [key, , name] of SHARES) {
      const parsed = parseVat(values[key])
      if (parsed === null) return setMessage({ kind: 'error', text: `${name}: od 0 do 100 %` })
      shares[key] = parsed
    }
    return store({ quote_coefficient: coefficient, ...heights, ...shares })
  }

  async function store(patch: Partial<FurnitureSettings>) {
    try {
      if (ownMode && shared) {
        const keys = Object.keys(patch) as (keyof FurnitureSettings)[]
        await saveOwnDefaults(Object.fromEntries(keys.map((k) => [k, patch[k] === shared[k] ? null : patch[k]])))
        const mine = await getOwnDefaults()
        setOwn(mine)
        show({ ...shared, ...mine })
      } else show(await updateFurnitureSettings(patch))
      setMessage({ kind: 'ok', text: 'Zapisano' })
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message })
    }
  }

  const field = (key: keyof typeof values, id: string, label: string, inputMode: 'decimal' | 'numeric', gross: number | null = null) => (
    <div data-testid="setting-row" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slad/50 py-3 last:border-0">
      <label htmlFor={id} className="w-full text-sm text-drewno-jasne sm:w-96">{label}</label>
      <input id={id} inputMode={inputMode} value={values[key]} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} className={inputClass} />
      {gross !== null && <span className="text-xs text-drewno-jasne">{`brutto ${formatPrice(gross)}`}</span>}
    </div>
  )

  const title = ownMode ? 'Moje parametry domyślne projektów' : 'Parametry domyślne projektów'
  if (!shared) {
    return (
      <section>
        <h1 className="mb-2 font-serif text-2xl font-bold">{title}</h1>
        {message ? <p role="alert" className="text-sm text-blad">{message.text}</p> : <p className="text-drewno-jasne">Ładowanie…</p>}
      </section>
    )
  }

  return (
    <section>
      <h1 className="mb-2 font-serif text-2xl font-bold">{title}</h1>
      <p className="mb-4 text-sm text-drewno-jasne">
        {ownMode
          ? 'Te wartości kopiują się do Twoich nowych projektów. Wartość równa wspólnej podąża za zmianami managera.'
          : 'Te wartości kopiują się do każdego nowego projektu i można je w nim zmienić.'}
      </p>
      {ownMode && Object.keys(own).length > 0 && shared && (
        <button
          onClick={() =>
            setConfirmation({
              title: 'Przywrócić wspólne parametry?',
              message: 'Twoje własne wartości zostaną usunięte. Aby potwierdzić, wpisz',
              word: 'Przywróć',
              onConfirm: async () => {
                await clearOwnDefaults()
                setOwn({})
                show(shared)
                setMessage(null)
              },
            })
          }
          className="mb-4 rounded-md border border-slad px-3 py-1 text-sm hover:bg-bez"
        >
          Przywróć wspólne parametry
        </button>
      )}
      <div role="tablist" className="mb-4 flex max-w-3xl gap-2 border-b border-slad">
        {TABS.filter((t) => ownMode || t.id !== 'services').map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id)
              setMessage(null)
            }}
            className={`-mb-px border-b-2 px-4 py-2 ${tab === t.id ? 'border-akcent text-akcent' : 'border-transparent text-drewno-jasne hover:text-drewno'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {!ownMode && (
        <p className="mb-4 text-sm text-drewno-jasne">
          Ceny usług są teraz w <Link to="/admin/slowniki/uslugi" className="text-akcent underline">Słowniki › Cennik usług</Link>.
        </p>
      )}
      <form onSubmit={save} className="flex max-w-3xl flex-col gap-3 rounded-xl bg-bez-jasny p-4 shadow-sm">
        <fieldset disabled={!canEdit} className="contents">
          {tab === 'general' ? (
            <div>
              {field('quote_coefficient', 'quote-coefficient', 'Współczynnik projektu', 'decimal')}
              {field('lower_height_mm', 'quote-lower-height', 'Wysokość szafek dolnych (mm)', 'numeric')}
              {field('upper_height_mm', 'quote-upper-height', 'Wysokość szafek górnych (mm)', 'numeric')}
              {SHARES.map(([key, label]) => field(key, `setting-${key}`, label, 'decimal'))}
            </div>
          ) : tab === 'materials' ? (
            <div>{field('plate_waste_pct', 'setting-plate-waste', 'Zapas płyty (%)', 'decimal')}</div>
          ) : (
            <div>
              {BUILT_IN_SERVICES.map((service) => field(service.key, service.id, service.label, 'decimal', grossFromInput(values[service.key], parseVat(values.vat_services))))}
              {field('vat_services', 'service-vat', 'VAT usług (%)', 'decimal')}
            </div>
          )}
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
      {confirmation && <ConfirmWordDialog request={confirmation} onClose={() => setConfirmation(null)} />}
    </section>
  )
}
