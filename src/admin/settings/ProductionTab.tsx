import { useEffect, useState, type FormEvent } from 'react'
import { useGrants } from '../../permissions/grants'
import { parsePrice } from '../accessories/price'
import { allows } from '../menu'
import { getFurnitureSettings, updateFurnitureSettings, type FurnitureSettings } from '../plates/api'

type NormKey = 'cutting_minutes' | 'drilling_minutes' | 'banding_m_per_hour' | 'assembly_hours_per_day' | 'custom_assembly_minutes' | 'packing_minutes' | 'external_banding_days' | 'lacquer_days' | 'stage_offset_days' | 'material_delivery_days'
type Values = Record<NormKey, string> & { banding_external_default: 'workshop' | 'external' }

const RATES = [
  { key: 'cutting_minutes', label: 'Cięcie: minuty na formatkę', min: 0.1, max: 120 },
  { key: 'banding_m_per_hour', label: 'Oklejanie: metry na godzinę', min: 1, max: 2000 },
  { key: 'drilling_minutes', label: 'Wiercenie: minuty na formatkę', min: 0.1, max: 120 },
] as const
const PACKING = { key: 'packing_minutes', label: 'Pakowanie: minuty na szafkę', min: 0.1, max: 120 } as const
const HOURS = { key: 'assembly_hours_per_day', label: 'Godziny pracy dziennie' } as const
const CUSTOM = { key: 'custom_assembly_minutes', label: 'Czas skręcania elementu dodatkowego (min)', max: 1440 } as const
const DAYS = [
  ['external_banding_days', 'Czas zamówienia w hurtowni: pocięte i oklejone (dni robocze)'],
  ['lacquer_days', 'Domyślny czas lakierowania (dni robocze)'],
] as const
const DELIVERY = { key: 'material_delivery_days', label: 'Typowy czas dostawy materiału (dni robocze)', max: 60 } as const
const OFFSET = { key: 'stage_offset_days', label: 'Przesunięcie startu kolejnego etapu (dni robocze)', max: 30 } as const
const inputClass = 'w-28 rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'

const decimal = (n: number) => String(n).replace('.', ',')

const parseInteger = (s: string, min: number, max = Infinity) => {
  const t = s.trim()
  const n = Number(t)
  return /^\d+$/.test(t) && n >= min && n <= max ? n : null
}

export default function ProductionTab() {
  const [values, setValues] = useState<Values | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const canEdit = allows(useGrants(), 'settings.edit')

  const show = (s: FurnitureSettings) =>
    setValues({
      cutting_minutes: decimal(s.cutting_minutes),
      drilling_minutes: decimal(s.drilling_minutes),
      banding_m_per_hour: decimal(s.banding_m_per_hour),
      assembly_hours_per_day: decimal(s.assembly_hours_per_day),
      custom_assembly_minutes: String(s.custom_assembly_minutes),
      packing_minutes: decimal(s.packing_minutes),
      external_banding_days: String(s.external_banding_days),
      lacquer_days: String(s.lacquer_days),
      stage_offset_days: String(s.stage_offset_days),
      material_delivery_days: String(s.material_delivery_days),
      banding_external_default: s.banding_external_default ? 'external' : 'workshop',
    })

  useEffect(() => {
    getFurnitureSettings().then(show, () => setMessage({ kind: 'error', text: 'Nie udało się wczytać norm realizacji. Spróbuj ponownie.' }))
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!values) return
    const fail = (text: string) => setMessage({ kind: 'error', text })
    const numbers = {} as Record<NormKey, number>
    for (const { key, label, min, max } of [...RATES, PACKING]) {
      const n = parsePrice(values[key])
      if (n === null || n < min || n > max) return fail(`${label}: podaj liczbę od ${decimal(min)} do ${max}`)
      numbers[key] = n
    }
    for (const [key, label] of DAYS) {
      const n = parseInteger(values[key], 1)
      if (n === null) return fail(`${label}: podaj liczbę całkowitą większą od 0`)
      numbers[key] = n
    }
    const hours = parsePrice(values[HOURS.key])
    if (hours === null || hours <= 0) return fail(`${HOURS.label}: podaj liczbę większą od 0`)
    const custom = parseInteger(values[CUSTOM.key], 1, CUSTOM.max)
    if (custom === null) return fail(`${CUSTOM.label}: podaj liczbę całkowitą od 1 do ${CUSTOM.max}`)
    const offset = parseInteger(values[OFFSET.key], 0, OFFSET.max)
    if (offset === null) return fail('Przesunięcie startu kolejnego etapu: podaj liczbę od 0 do 30')
    const delivery = parseInteger(values[DELIVERY.key], 0, DELIVERY.max)
    if (delivery === null) return fail(`${DELIVERY.label}: podaj liczbę od 0 do ${DELIVERY.max}`)
    try {
      show(
        await updateFurnitureSettings({
          ...numbers,
          [HOURS.key]: hours,
          [CUSTOM.key]: custom,
          [OFFSET.key]: offset,
          [DELIVERY.key]: delivery,
          banding_external_default: values.banding_external_default === 'external',
        }),
      )
      setMessage({ kind: 'ok', text: 'Zapisano' })
    } catch (e) {
      fail((e as Error).message)
    }
  }

  const field = (key: NormKey, label: string, inputMode: 'decimal' | 'numeric' = 'numeric') => (
    <div key={key} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slad/50 py-3 last:border-0">
      <label htmlFor={`norm-${key}`} className="w-full text-sm text-drewno-jasne sm:w-96">{label}</label>
      <input
        id={`norm-${key}`}
        inputMode={inputMode}
        value={values?.[key] ?? ''}
        onChange={(e) => setValues((v) => v && { ...v, [key]: e.target.value })}
        className={inputClass}
      />
    </div>
  )

  return (
    <div className="flex flex-col gap-4">
    <form onSubmit={save} className="flex max-w-3xl flex-col gap-3 rounded-xl bg-bez-jasny p-4 shadow-sm">
      <fieldset disabled={!canEdit || !values} className="contents">
        <div>
          {RATES.map(({ key, label }) => field(key, label, 'decimal'))}
          {field(HOURS.key, HOURS.label, 'decimal')}
          {field(CUSTOM.key, CUSTOM.label)}
          {field(PACKING.key, PACKING.label, 'decimal')}
          {field(DELIVERY.key, DELIVERY.label)}
          {DAYS.map(([key, label]) => field(key, label))}
          {field(OFFSET.key, OFFSET.label)}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
            <label htmlFor="norm-banding-default" className="w-full text-sm text-drewno-jasne sm:w-96">Cięcie i oklejanie domyślnie</label>
            <select
              id="norm-banding-default"
              value={values?.banding_external_default ?? 'workshop'}
              onChange={(e) => setValues((v) => v && { ...v, banding_external_default: e.target.value as Values['banding_external_default'] })}
              className={`${inputClass} w-72`}
            >
              <option value="workshop">Warsztat</option>
              <option value="external">Hurtownia (pocięte i oklejone)</option>
            </select>
          </div>
        </div>
      </fieldset>
      {canEdit && (
        <div>
          <button type="submit" disabled={!values} className="rounded-md bg-akcent px-4 py-2 text-na-akcencie hover:brightness-110">Zapisz</button>
        </div>
      )}
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={`w-full text-sm ${message.kind === 'error' ? 'text-blad' : 'text-drewno-jasne'}`}>
          {message.text}
        </p>
      )}
    </form>
    </div>
  )
}
