import { useState, type FormEvent } from 'react'
import AccessoryPicker from '../accessories/AccessoryPicker'
import type { ExtraAccessory } from './api'

type Option = { id: string; name: string; is_active: boolean; type_id?: string; type_name?: string }
type Row = { id: string; quantity: string; type?: string }

const inputClass = 'rounded-md border border-slad bg-pole px-2 py-1 focus:outline-2 focus:outline-akcent'
const buttonClass = 'rounded-md px-3 py-1 text-sm'
const isQuantity = (s: string) => /^\d+$/.test(s.trim()) && Number(s) >= 1 && Number(s) <= 999

const toRows = (lines: ExtraAccessory[]): Row[] => lines.map((e) => ({ id: e.accessory_id, quantity: String(e.quantity) }))
const toLines = (rows: Row[]): ExtraAccessory[] => rows.map((r) => ({ accessory_id: r.id, quantity: Number(r.quantity) }))

function rowsError(rows: Row[], noun: string): string | null {
  for (const [i, r] of rows.entries()) {
    if (!r.id) return `Wybierz ${noun} w pozycji ${i + 1}`
    if (!isQuantity(r.quantity)) return `Ilość ${noun} ${i + 1} musi być liczbą całkowitą od 1 do 999`
  }
  return new Set(rows.map((r) => r.id)).size !== rows.length ? `To samo ${noun} jest na liście dwa razy — zwiększ jego ilość` : null
}

function AccessoryRows({ legend, noun, restoreLabel, rows, setRows, dictionary, offered, nameOf, error, onRestore }: {
  legend: string
  noun: string
  restoreLabel: string
  rows: Row[]
  setRows: (update: (rows: Row[]) => Row[]) => void
  dictionary: ExtraAccessory[]
  offered: Option[]
  nameOf: (id: string) => string
  error: string | null
  onRestore: () => void
}) {
  const update = (i: number, patch: Partial<Row>) => setRows((l) => l.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-1 font-medium">{legend}</legend>
      <div className="flex flex-wrap items-center gap-2 text-sm text-drewno-jasne">
        <span>{dictionary.length ? `Ze słownika: ${dictionary.map((d) => `${nameOf(d.accessory_id)} × ${d.quantity}`).join(' · ')}` : 'Ze słownika: brak'}</span>
        <button type="button" aria-label={restoreLabel} onClick={onRestore} className="text-akcent hover:underline">Przywróć ze słownika</button>
      </div>
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-2">
          <AccessoryPicker n={i + 1} noun={noun} accessories={offered} value={{ type_id: r.type ?? '', accessory_id: r.id }} onChange={(v) => update(i, { type: v.type_id, id: v.accessory_id })} className={`${inputClass} min-w-0 flex-1`} />
          <input aria-label={`Ilość ${noun} ${i + 1}`} inputMode="numeric" value={r.quantity} onChange={(e) => update(i, { quantity: e.target.value })} className={`${inputClass} w-20 shrink-0 text-right tabular-nums`} />
          <button type="button" aria-label={`Usuń ${noun} ${i + 1}`} onClick={() => setRows((l) => l.filter((_, j) => j !== i))} className={`${buttonClass} border border-slad hover:bg-bez`}>✕</button>
        </div>
      ))}
      <div>
        <button type="button" onClick={() => setRows((l) => [...l, { id: '', quantity: '1' }])} className={`${buttonClass} border border-slad hover:bg-bez`}>{`Dodaj ${noun}`}</button>
      </div>
      {error && <p role="alert" className="text-sm text-blad">{error}</p>}
    </fieldset>
  )
}

export default function CabinetAccessoriesDialog({ name, initial, dictionary, drawers, accessories, onSave, onClose }: {
  name: string
  initial: ExtraAccessory[]
  dictionary: ExtraAccessory[]
  drawers?: { initial: ExtraAccessory[]; dictionary: ExtraAccessory[] }
  accessories: Option[]
  onSave: (list: ExtraAccessory[], drawerList?: ExtraAccessory[]) => void
  onClose: () => void
}) {
  const [rows, setRows] = useState<Row[]>(toRows(initial))
  const [drawerRows, setDrawerRows] = useState<Row[]>(toRows(drawers?.initial ?? []))
  const [error, setError] = useState<string | null>(null)
  const [drawerError, setDrawerError] = useState<string | null>(null)
  const nameOf = (id: string) => accessories.find((a) => a.id === id)?.name ?? '—'
  const offeredFor = (...lists: ExtraAccessory[][]) => {
    const kept = new Set(lists.flat().map((e) => e.accessory_id))
    return accessories.filter((a) => a.is_active || kept.has(a.id)).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const cabinetError = rowsError(rows, 'akcesorium')
    const drawersError = drawers ? rowsError(drawerRows, 'akcesorium szuflad') : null
    setError(cabinetError)
    setDrawerError(drawersError)
    if (cabinetError || drawersError) return
    onSave(toLines(rows), drawers ? toLines(drawerRows) : undefined)
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="extra-accessories-title" className="mx-auto max-w-3xl rounded-xl bg-bez-jasny p-4 shadow-lg">
        <h2 id="extra-accessories-title" className="mb-1 font-serif text-xl font-bold">{`Akcesoria: ${name}`}</h2>
        <p className="mb-4 text-sm text-drewno-jasne">Zmiany dotyczą tylko tej szafki w projekcie.</p>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <AccessoryRows
            legend="Akcesoria szafki"
            noun="akcesorium"
            restoreLabel="Przywróć akcesoria szafki ze słownika"
            rows={rows}
            setRows={setRows}
            dictionary={dictionary}
            offered={offeredFor(initial, dictionary)}
            nameOf={nameOf}
            error={error}
            onRestore={() => (setRows(toRows(dictionary)), setError(null))}
          />
          {drawers && (
            <AccessoryRows
              legend="Akcesoria szuflad"
              noun="akcesorium szuflad"
              restoreLabel="Przywróć akcesoria szuflad ze słownika"
              rows={drawerRows}
              setRows={setDrawerRows}
              dictionary={drawers.dictionary}
              offered={offeredFor(drawers.initial, drawers.dictionary)}
              nameOf={nameOf}
              error={drawerError}
              onRestore={() => (setDrawerRows(toRows(drawers.dictionary)), setDrawerError(null))}
            />
          )}
          <div className="flex gap-2">
            <button type="submit" className={`${buttonClass} bg-akcent text-na-akcencie hover:brightness-110`}>Zapisz</button>
            <button type="button" onClick={onClose} className={`${buttonClass} border border-slad hover:bg-bez`}>Anuluj</button>
          </div>
        </form>
      </div>
    </div>
  )
}
