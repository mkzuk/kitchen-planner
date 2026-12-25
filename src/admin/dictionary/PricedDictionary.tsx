import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { formatPrice, parsePrice } from '../accessories/price'
import Pagination from './Pagination'
import { usePagination } from './usePagination'
import ConfirmWordDialog, { type ConfirmWordRequest } from './ConfirmWordDialog'
import { addPrice, listPrices, nextChange, priceStatus, setPriceActive, todayIso, type PriceEntry, type PriceKind, type PriceStatus } from './prices'
import { formatVat, grossFromInput, grossPrice, parseVat } from './vat'

export type PricedItem = { id: string; name: string; price: number; vat_rate: number; is_active: boolean; type_id?: string; sheet_length_mm?: number; sheet_width_mm?: number; unit?: string; kind?: string; needs_lacquer?: boolean; no_banding?: boolean; assembly_minutes?: number; minutes_per_unit?: number; description?: string }
export type ItemType = { id: string; name: string }

type Sheet = { sheet_length_mm: number; sheet_width_mm: number }
type PricedInput = { name: string; price: number; vat_rate: number; type_id?: string; unit?: string; kind?: string; needs_lacquer?: boolean; no_banding?: boolean; assembly_minutes?: number; minutes_per_unit?: number; description?: string } & Partial<Sheet>
export type Choice = { key: 'unit' | 'kind'; label: string; options: readonly { value: string; label: string }[] }
export type Flag = { key: 'needs_lacquer' | 'no_banding'; label: string; badge: string; when: { key: Choice['key']; value: string } }
export type Minutes = { key: 'assembly_minutes' | 'minutes_per_unit'; label: string; name: string; max: number; summary: (minutes: number) => string }
type EditInput = Omit<PricedInput, 'price'>

export type PricedDictionaryApi = {
  list(): Promise<PricedItem[]>
  create(input: PricedInput): Promise<PricedItem>
  update(id: string, patch: Partial<EditInput & { is_active: boolean }>): Promise<PricedItem>
  remove(id: string): Promise<void>
}

export type PricedDictionaryProps = {
  title: string
  addLabel: string
  nameLabel: string
  priceColumn: string
  priceLabel: string
  emptyText: string
  loadErrorText: string
  defaultVat: () => Promise<number>
  api: PricedDictionaryApi
  priceKind: PriceKind
  headingLevel?: 1 | 2
  types?: () => Promise<ItemType[]>
  sheet?: boolean
  choice?: Choice
  flags?: Flag[]
  minutes?: Minutes
  description?: boolean
  readOnly?: boolean
  pageSizeKey?: string
}

type Editing = { mode: 'add'; vat: number | null } | { mode: 'edit'; id: string } | { mode: 'price'; id: string } | null

export const SINCE_ALWAYS = '2000-01-01'
export const formatDay = (iso: string) => iso.split('-').reverse().join('.')

const inputClass = 'w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
const buttonClass = 'rounded-md px-3 py-1 text-sm'
const primaryButton = `${buttonClass} bg-akcent text-na-akcencie hover:brightness-110 disabled:opacity-60`
const secondaryButton = `${buttonClass} border border-slad hover:bg-bez`

const priceForInput = (price: number) => price.toFixed(2).replace('.', ',')
const vatForInput = (vat: number) => String(vat).replace('.', ',')
const DIM = 'text-drewno-jasne opacity-70'
const DEFAULT_SHEET: Sheet = { sheet_length_mm: 2800, sheet_width_mm: 2070 }
const SHEET_MM = { min: 100, max: 6000 }
const parseMinutes = (s: string, max: number) => (/^\d+$/.test(s.trim()) && Number(s) <= max ? Number(s) : null)
const sheetMm = (s: string) => (/^\d+$/.test(s.trim()) && Number(s) >= SHEET_MM.min && Number(s) <= SHEET_MM.max ? Number(s) : null)

const byActiveThenName = (a: PricedItem, b: PricedItem) =>
  Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name, 'pl')

function PricedForm({
  initial,
  initialVat,
  nameLabel,
  priceLabel,
  types,
  sheet,
  choice,
  flags = [],
  minutes,
  description,
  cols,
  onSave,
  onCancel,
}: {
  initial?: PricedItem
  initialVat: number | null
  nameLabel: string
  priceLabel: string
  types: ItemType[] | null
  sheet: boolean
  choice?: Choice
  flags?: Flag[]
  minutes?: Minutes
  description: boolean
  cols: number
  onSave: (input: PricedInput) => Promise<void>
  onCancel: () => void
}) {
  const editing = !!initial
  const [name, setName] = useState(initial?.name ?? '')
  const [price, setPrice] = useState(initial ? priceForInput(initial.price) : '')
  const [vat, setVat] = useState(initial ? vatForInput(initial.vat_rate) : initialVat === null ? '' : vatForInput(initialVat))
  const [typeId, setTypeId] = useState(initial?.type_id ?? '')
  const [chosen, setChosen] = useState((choice && initial?.[choice.key]) ?? choice?.options[0]?.value ?? '')
  const [flagged, setFlagged] = useState<Partial<Record<Flag['key'], boolean>>>(Object.fromEntries(flags.map((f) => [f.key, !!initial?.[f.key]])))
  const applies = (f: Flag) => (f.when.key === choice?.key ? chosen : initial?.[f.when.key]) === f.when.value
  const [minutesText, setMinutesText] = useState(String((minutes && initial?.[minutes.key]) ?? 0))
  const [descriptionText, setDescriptionText] = useState(initial?.description ?? '')
  const [sheetLength, setSheetLength] = useState(String(initial?.sheet_length_mm ?? DEFAULT_SHEET.sheet_length_mm))
  const [sheetWidth, setSheetWidth] = useState(String(initial?.sheet_width_mm ?? DEFAULT_SHEET.sheet_width_mm))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const gross = grossFromInput(initial ? priceForInput(initial.price) : price, parseVat(vat))
  const grossHint = gross !== null && <p className="pb-2 text-sm text-drewno-jasne">{`= ${formatPrice(gross)} brutto`}</p>

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    const parsed = parsePrice(price)
    if (!trimmed) return setError('Podaj nazwę')
    if (!editing && parsed === null) return setError('Podaj poprawną cenę (np. 12,50)')
    const parsedVat = parseVat(vat)
    if (parsedVat === null) return setError('Podaj stawkę od 0 do 100')
    if (types && !typeId) return setError('Wybierz typ akcesorium')
    const [length, width] = [sheetMm(sheetLength), sheetMm(sheetWidth)]
    if (sheet && (length === null || width === null)) return setError(`Wymiary arkusza: od ${SHEET_MM.min} do ${SHEET_MM.max} mm`)
    const parsedMinutes = minutes ? parseMinutes(minutesText, minutes.max) : null
    if (minutes && parsedMinutes === null) return setError(`${minutes.name}: od 0 do ${minutes.max} min`)
    setSaving(true)
    setError(null)
    try {
      await onSave({
        name: trimmed,
        price: parsed ?? 0,
        vat_rate: parsedVat,
        ...(types ? { type_id: typeId } : {}),
        ...(sheet ? { sheet_length_mm: length!, sheet_width_mm: width! } : {}),
        ...(choice ? { [choice.key]: chosen } : {}),
        ...Object.fromEntries(flags.map((f) => [f.key, applies(f) && !!flagged[f.key]])),
        ...(minutes ? { [minutes.key]: parsedMinutes! } : {}),
        ...(description ? { description: descriptionText.trim() } : {}),
      })
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <tr>
      <td colSpan={cols} className="p-3">
        <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
          {types && (
            <div className="w-44">
              <label htmlFor="dictionary-type" className="mb-1 block text-sm text-drewno-jasne">Typ</label>
              <select id="dictionary-type" value={typeId} onChange={(e) => setTypeId(e.target.value)} className={inputClass}>
                <option value="">— wybierz —</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="min-w-48 flex-1">
            <label htmlFor="dictionary-name" className="mb-1 block text-sm text-drewno-jasne">{nameLabel}</label>
            <input id="dictionary-name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </div>
          {!editing && (
            <div className="w-44">
              <label htmlFor="dictionary-price" className="mb-1 block text-sm text-drewno-jasne">{priceLabel}</label>
              <input id="dictionary-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className={inputClass} />
            </div>
          )}
          {!editing && grossHint}
          {minutes && (
            <div className="w-44">
              <label htmlFor="dictionary-minutes" className="mb-1 block text-sm text-drewno-jasne">{minutes.label}</label>
              <input id="dictionary-minutes" inputMode="numeric" value={minutesText} onChange={(e) => setMinutesText(e.target.value)} className={inputClass} />
            </div>
          )}
          {sheet &&
            ([
              ['sheet-length', 'Długość arkusza (mm)', sheetLength, setSheetLength],
              ['sheet-width', 'Szerokość arkusza (mm)', sheetWidth, setSheetWidth],
            ] as const).map(([id, label, value, set]) => (
              <div key={id} className="w-36">
                <label htmlFor={id} className="mb-1 block text-sm text-drewno-jasne">{label}</label>
                <input id={id} inputMode="numeric" value={value} onChange={(e) => set(e.target.value)} className={inputClass} />
              </div>
            ))}
          {choice && (
            <div className="w-44">
              <label htmlFor="dictionary-choice" className="mb-1 block text-sm text-drewno-jasne">{choice.label}</label>
              <select id="dictionary-choice" value={chosen} onChange={(e) => setChosen(e.target.value)} className={inputClass}>
                {choice.options.map((u) => (
                  <option key={u.value} value={u.value}>{u.label}</option>
                ))}
              </select>
            </div>
          )}
          {flags.filter(applies).map((f) => (
            <label key={f.key} className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" checked={!!flagged[f.key]} onChange={(e) => setFlagged((v) => ({ ...v, [f.key]: e.target.checked }))} />
              {f.label}
            </label>
          ))}
          {description && (
            <div className="w-full">
              <label htmlFor="dictionary-description" className="mb-1 block text-sm text-drewno-jasne">Opis</label>
              <textarea id="dictionary-description" rows={2} value={descriptionText} onChange={(e) => setDescriptionText(e.target.value)} className={inputClass} />
            </div>
          )}
          {editing && <p className="pb-2 text-xs text-drewno-jasne">Cenę zmienisz przyciskiem „Zmień cenę”.</p>}
          <div className="w-32">
            <label htmlFor="dictionary-vat" className="mb-1 block text-sm text-drewno-jasne">Stawka VAT (%)</label>
            <input id="dictionary-vat" inputMode="decimal" value={vat} onChange={(e) => setVat(e.target.value)} className={inputClass} />
          </div>
          {editing && grossHint}
          <button type="submit" disabled={saving} className={primaryButton}>Zapisz</button>
          <button type="button" onClick={onCancel} className={secondaryButton}>Anuluj</button>
          {error && <p role="alert" className="w-full text-sm text-blad">{error}</p>}
        </form>
      </td>
    </tr>
  )
}

function PriceForm({ cols, sheet, vat, onSave, onCancel }: { cols: number; sheet: boolean; vat: number; onSave: (price: number, validFrom: string) => Promise<void>; onCancel: () => void }) {
  const [price, setPrice] = useState('')
  const [validFrom, setValidFrom] = useState(todayIso())
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const gross = grossFromInput(price, vat)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const parsed = parsePrice(price)
    if (parsed === null) return setError('Podaj poprawną cenę (np. 12,50)')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(validFrom)) return setError('Podaj datę, od której obowiązuje cena')
    setSaving(true)
    setError(null)
    try {
      await onSave(parsed, validFrom)
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <tr>
      <td colSpan={cols} className="bg-bez/40 p-3">
        <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <label htmlFor="new-price" className="mb-1 block text-sm text-drewno-jasne">{sheet ? 'Nowa cena netto za m² (zł)' : 'Nowa cena netto (zł)'}</label>
            <input id="new-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className={inputClass} />
          </div>
          {gross !== null && <p className="pb-2 text-sm text-drewno-jasne">{`= ${formatPrice(gross)} brutto`}</p>}
          <div className="w-44">
            <label htmlFor="new-price-date" className="mb-1 block text-sm text-drewno-jasne">Obowiązuje od</label>
            <input id="new-price-date" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} className={inputClass} />
          </div>
          <button type="submit" disabled={saving} className={primaryButton}>Zapisz cenę</button>
          <button type="button" onClick={onCancel} className={secondaryButton}>Anuluj</button>
          <p className="w-full text-xs text-drewno-jasne">Cena obowiązuje od podanego dnia do dnia przed kolejną zmianą. Projekty liczą się według swojej daty cen.</p>
          {error && <p role="alert" className="w-full text-sm text-blad">{error}</p>}
        </form>
      </td>
    </tr>
  )
}

const LABELS = { current: 'Obowiązuje dziś', planned: 'Zaplanowana', replaced: 'Zastąpiona' }

const STATUS_LABEL = (status: PriceStatus) => (status.kind === 'archived' ? `Archiwalna · do ${formatDay(status.until)}` : LABELS[status.kind])

function PriceHistory({ item, entries, cols, onCancel }: { item: PricedItem; entries: PriceEntry[]; cols: number; onCancel?: (e: PriceEntry) => void }) {
  const today = todayIso()
  const rows = entries
    .filter((e) => e.item_id === item.id)
    .sort((a, b) => b.valid_from.localeCompare(a.valid_from) || Number(b.is_active) - Number(a.is_active))
  return (
    <tr>
      <td colSpan={cols} className="bg-bez/40 p-3">
        <table aria-label={`Historia cen: ${item.name}`} className="w-full max-w-2xl text-left text-sm">
          <thead className="text-xs text-drewno-jasne">
            <tr>
              <th className="py-1 font-normal">Obowiązuje od</th>
              <th className="py-1 font-normal">Cena brutto</th>
              <th className="py-1 font-normal">Status</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => {
              const status = priceStatus(entries, e, today)
              const muted = status.kind === 'replaced' || status.kind === 'archived'
              return (
                <tr key={e.id} className={`border-t border-slad/50 ${muted ? DIM : ''}`}>
                  <td className="py-1 tabular-nums">{e.valid_from <= SINCE_ALWAYS ? 'od początku' : formatDay(e.valid_from)}</td>
                  <td className="py-1 tabular-nums">
                    <span className="font-semibold">{formatPrice(grossPrice(e.price, item.vat_rate))}</span>
                    <span className="block text-xs text-drewno-jasne">{`netto ${formatPrice(e.price)}`}</span>
                  </td>
                  <td className={`py-1 ${status.kind === 'current' ? 'font-medium' : ''}`}>{STATUS_LABEL(status)}</td>
                  <td className="py-1 text-right">
                    {status.kind === 'planned' && onCancel && (
                      <button onClick={() => onCancel(e)} className={secondaryButton}>Odwołaj</button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-drewno-jasne">Nowa cena automatycznie archiwizuje poprzednią. Cena wpisana na ten sam dzień zastępuje wcześniejszą.</p>
      </td>
    </tr>
  )
}

export default function PricedDictionary({
  title,
  addLabel,
  nameLabel,
  priceColumn,
  priceLabel,
  emptyText,
  loadErrorText,
  defaultVat,
  api,
  priceKind,
  headingLevel = 1,
  types: loadTypes,
  sheet = false,
  choice,
  flags,
  minutes,
  description = false,
  readOnly = false,
  pageSizeKey,
}: PricedDictionaryProps) {
  const [items, setItems] = useState<PricedItem[] | null>(null)
  const [entries, setEntries] = useState<PriceEntry[]>([])
  const [historyId, setHistoryId] = useState<string | null>(null)
  const [pricesError, setPricesError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [search, setSearch] = useState('')
  const [hideInactive, setHideInactive] = useState(false)
  const [confirmation, setConfirmation] = useState<ConfirmWordRequest | null>(null)
  const [editing, setEditing] = useState<Editing>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [types, setTypes] = useState<ItemType[] | null>(null)
  const [typesError, setTypesError] = useState(false)
  const [typeFilter, setTypeFilter] = useState('')
  const cols = loadTypes ? 5 : 4
  const typeName = (id?: string) => types?.find((t) => t.id === id)?.name ?? '—'

  useEffect(() => {
    loadTypes?.().then(setTypes, () => setTypesError(true))
  }, [loadTypes])

  const reloadPrices = useCallback(
    () =>
      listPrices(priceKind).then(
        (list) => {
          setEntries(list)
          setPricesError(null)
        },
        (e: Error) => setPricesError(e.message),
      ),
    [priceKind],
  )

  useEffect(() => {
    api.list().then(setItems, () => setLoadError(true))
    reloadPrices()
  }, [api, reloadPrices])

  async function refreshAfterPriceChange() {
    await reloadPrices()
    setItems(await api.list())
  }

  async function changePrice(id: string, price: number, validFrom: string) {
    await addPrice(priceKind, id, price, validFrom)
    setEditing(null)
    await runRowAction(refreshAfterPriceChange)
  }

  function cancelPlanned(item: PricedItem, e: PriceEntry) {
    setConfirmation({
      title: 'Odwołać zaplanowaną cenę?',
      message: `Aby odwołać cenę ${formatPrice(grossPrice(e.price, item.vat_rate))} brutto (netto ${formatPrice(e.price)}) od ${formatDay(e.valid_from)}, wpisz`,
      warning: 'Zaplanowana zmiana nie wejdzie w życie.',
      word: 'Odwołaj',
      onConfirm: () =>
        runRowAction(async () => {
          await setPriceActive(priceKind, e.id, false)
          await refreshAfterPriceChange()
        }),
    })
  }

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return (items ?? [])
      .filter((a) => !hideInactive || a.is_active)
      .filter((a) => !typeFilter || a.type_id === typeFilter)
      .filter((a) => a.name.toLowerCase().includes(query))
      .sort(byActiveThenName)
  }, [items, search, hideInactive, typeFilter])

  const pagination = usePagination(visible, pageSizeKey ?? '', JSON.stringify([search, hideInactive, typeFilter]))
  const rows = pageSizeKey ? pagination.pageItems : visible

  const replace = (saved: PricedItem) => setItems((list) => (list ?? []).map((a) => (a.id === saved.id ? saved : a)))

  function startAdd() {
    setEditing({ mode: 'add', vat: null })
    defaultVat().then(
      (vat) => setEditing((e) => (e?.mode === 'add' ? { mode: 'add', vat } : e)),
      () => setEditing((e) => (e?.mode === 'add' ? { mode: 'add', vat: 23 } : e)),
    )
  }

  async function add(input: PricedInput) {
    const saved = await api.create(input)
    setItems((list) => [...(list ?? []), saved])
    setEditing(null)
    reloadPrices()
  }

  async function save(id: string, input: PricedInput) {
    const { price: _price, ...patch } = input
    replace(await api.update(id, patch))
    setEditing(null)
  }

  async function runRowAction(action: () => Promise<void>) {
    setRowError(null)
    try {
      await action()
    } catch (e) {
      setRowError((e as Error).message)
    }
  }

  const setActive = (a: PricedItem, is_active: boolean) =>
    runRowAction(async () => replace(await api.update(a.id, { is_active })))

  function toggleActive(a: PricedItem) {
    if (!a.is_active) return setActive(a, true)
    setConfirmation({
      title: 'Wycofać pozycję?',
      message: `Aby wycofać „${a.name}”, wpisz`,
      warning: 'Wycofanej pozycji nie da się wybrać do nowych elementów. Tam, gdzie już jest użyta, działa dalej.',
      word: 'Wycofaj',
      onConfirm: () => setActive(a, false),
    })
  }

  function remove(a: PricedItem) {
    setConfirmation({
      title: 'Przenieść do kosza?',
      message: `Aby przenieść „${a.name}” do kosza, wpisz`,
      warning: 'Pozycję można przywrócić w koszu.',
      danger: false,
      word: 'Usuń',
      onConfirm: () =>
        runRowAction(async () => {
          await api.remove(a.id)
          setItems((list) => (list ?? []).filter((x) => x.id !== a.id))
        }),
    })
  }

  const Heading = headingLevel === 1 ? 'h1' : 'h2'

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Heading className={`mr-auto font-serif font-bold ${headingLevel === 1 ? 'text-2xl' : 'text-xl'}`}>{title}</Heading>
        {!readOnly && (
          <button onClick={startAdd} disabled={editing?.mode === 'add' || (!!loadTypes && !types)} className={primaryButton}>
            {addLabel}
          </button>
        )}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <input
          type="search"
          placeholder="Szukaj po nazwie"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${inputClass} max-w-xs`}
        />
        {types && (
          <select aria-label="Filtruj po typie" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={`${inputClass} max-w-48`}>
            <option value="">Wszystkie typy</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={hideInactive} onChange={(e) => setHideInactive(e.target.checked)} />
          Ukryj wycofane
        </label>
      </div>
      {rowError && <p role="alert" className="mb-3 text-sm text-blad">{rowError}</p>}
      {pricesError && <p className="mb-3 text-sm text-blad">{pricesError}</p>}
      {typesError && <p className="mb-3 text-sm text-blad">Nie udało się wczytać typów akcesoriów. Odśwież stronę.</p>}
      {loadError ? (
        <p className="text-blad">{loadErrorText}</p>
      ) : items === null ? (
        <p className="text-drewno-jasne">Ładowanie…</p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-bez-jasny shadow-sm">
          <table className="w-full text-left">
            <thead className="border-b border-slad text-sm text-drewno-jasne">
              <tr>
                <th className="p-3 font-normal">{nameLabel}</th>
                {loadTypes && <th className="p-3 font-normal">Typ</th>}
                <th className="p-3 font-normal">{priceColumn}</th>
                <th className="p-3 font-normal">Status</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {editing?.mode === 'add' && editing.vat !== null && (
                <PricedForm initialVat={editing.vat} nameLabel={nameLabel} priceLabel={priceLabel} types={loadTypes ? (types ?? []) : null} sheet={sheet} choice={choice} flags={flags} minutes={minutes} description={description} cols={cols} onSave={add} onCancel={() => setEditing(null)} />
              )}
              {rows.map((a) => {
                const planned = nextChange(entries, a.id, todayIso())
                return editing?.mode === 'edit' && editing.id === a.id ? (
                  <PricedForm
                    key={a.id}
                    initial={a}
                    initialVat={null}
                    nameLabel={nameLabel}
                    priceLabel={priceLabel}
                    types={loadTypes ? (types ?? []) : null}
                    sheet={sheet}
                    choice={choice}
                    flags={flags}
                    minutes={minutes}
                    description={description}
                    cols={cols}
                    onSave={(input) => save(a.id, input)}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <Fragment key={a.id}>
                    <tr
                      data-inactive={!a.is_active}
                      className="border-b border-slad/50 last:border-0"
                    >
                      <td className={`p-3 ${a.is_active ? '' : DIM}`}>
                        {a.name}
                        {choice && <span className="block text-xs text-drewno-jasne">{choice.options.find((o) => o.value === a[choice.key])?.label}</span>}
                        {minutes && !!a[minutes.key] && <span className="block text-xs text-drewno-jasne">{minutes.summary(a[minutes.key]!)}</span>}
                        {description && a.description && <span className="block text-xs text-drewno-jasne">{a.description}</span>}
                        {flags?.filter((f) => a[f.key]).map((f) => (
                          <span key={f.key} className="mt-1 mr-1 inline-block rounded bg-bez px-2 py-0.5 text-xs">{f.badge}</span>
                        ))}
                      </td>
                      {loadTypes && <td className={`p-3 text-sm ${a.is_active ? '' : DIM}`}>{typeName(a.type_id)}</td>}
                      <td className={`p-3 tabular-nums ${a.is_active ? '' : DIM}`}>
                        <span className="font-semibold">{formatPrice(grossPrice(a.price, a.vat_rate))}</span>
                        <span className="block text-xs text-drewno-jasne">{`netto ${formatPrice(a.price)} · VAT ${formatVat(a.vat_rate)}`}</span>
                        {sheet && <span className="block text-xs text-drewno-jasne">{`arkusz ${a.sheet_length_mm} × ${a.sheet_width_mm}`}</span>}
                        {planned && <span className="block text-xs text-drewno-jasne">{`od ${formatDay(planned.valid_from)}: ${formatPrice(grossPrice(planned.price, a.vat_rate))} brutto (netto ${formatPrice(planned.price)})`}</span>}
                      </td>
                      <td className={`p-3 text-sm ${a.is_active ? '' : DIM}`}>{a.is_active ? 'Aktywne' : 'Wycofane'}</td>
                      <td className="p-3">
                        <div className="flex justify-end gap-2 whitespace-nowrap">
                          {!readOnly && <button onClick={() => setEditing({ mode: 'edit', id: a.id })} className={secondaryButton}>Edytuj</button>}
                          {!readOnly && <button onClick={() => setEditing({ mode: 'price', id: a.id })} className={secondaryButton}>Zmień cenę</button>}
                          <button
                            onClick={() => setHistoryId(historyId === a.id ? null : a.id)}
                            aria-expanded={historyId === a.id}
                            className={`${secondaryButton} ${historyId === a.id ? 'bg-bez' : ''}`}
                          >
                            {historyId === a.id ? 'Ukryj historię cen' : 'Historia cen'}
                          </button>
                          {!readOnly && (
                            <>
                              <button onClick={() => toggleActive(a)} className={secondaryButton}>
                                {a.is_active ? 'Wycofaj' : 'Przywróć'}
                              </button>
                              <button onClick={() => remove(a)} className={secondaryButton}>Usuń</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    {editing?.mode === 'price' && editing.id === a.id && (
                      <PriceForm cols={cols} sheet={sheet} vat={a.vat_rate} onSave={(price, validFrom) => changePrice(a.id, price, validFrom)} onCancel={() => setEditing(null)} />
                    )}
                    {historyId === a.id && <PriceHistory item={a} entries={entries} cols={cols} onCancel={readOnly ? undefined : (e) => cancelPlanned(a, e)} />}
                  </Fragment>
                )
              })}
              {visible.length === 0 && editing?.mode !== 'add' && (
                <tr>
                  <td colSpan={cols} className="p-6 text-center text-drewno-jasne">{emptyText}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {pageSizeKey && items !== null && !loadError && <Pagination pagination={pagination} />}
      {confirmation && <ConfirmWordDialog request={confirmation} onClose={() => setConfirmation(null)} />}
    </section>
  )
}
