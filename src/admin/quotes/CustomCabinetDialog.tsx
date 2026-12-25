import { useState, type FormEvent, type ReactNode } from 'react'
import AccessoryPicker from '../accessories/AccessoryPicker'
import { MAX_EDGES } from '../cabinets/model/edgeBanding'
import type { CustomCabinet } from './api'
import type { QuoteRefs } from './quoteRefs'

type Row = { id: string; quantity: string }
type AccessoryRow = Row & { type_id: string }
type PanelRow = { plate_category_id: string; length: string; width: string; quantity: string; edges_length: number; edges_width: number }

const PANEL_MM = { min: 1, max: 5000 }
const inputClass = 'w-full rounded-md border border-slad bg-pole px-2 py-1 focus:outline-2 focus:outline-akcent'
const buttonClass = 'rounded-md px-3 py-1 text-sm'
const primaryButton = `${buttonClass} bg-akcent text-na-akcencie hover:brightness-110`
const secondaryButton = `${buttonClass} border border-slad hover:bg-bez`
const isCount = (s: string) => /^\d+$/.test(s.trim()) && Number(s) >= 1
const inRange = (s: string) => /^\d+$/.test(s.trim()) && Number(s) >= PANEL_MM.min && Number(s) <= PANEL_MM.max
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, 'pl')

function Rows({ legend, addLabel, onAdd, children }: { legend: string; addLabel: string; onAdd: () => void; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm text-drewno-jasne">{legend}</legend>
      {children}
      <div>
        <button type="button" onClick={onAdd} className={secondaryButton}>{addLabel}</button>
      </div>
    </fieldset>
  )
}

export default function CustomCabinetDialog({ initial, refs, onSave, onClose }: {
  initial?: CustomCabinet
  refs: QuoteRefs
  onSave: (cabinet: CustomCabinet) => void
  onClose: () => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [accessories, setAccessories] = useState<AccessoryRow[]>(initial?.accessories.map((a) => ({ id: a.accessory_id, type_id: '', quantity: String(a.quantity) })) ?? [])
  const [drawers, setDrawers] = useState<Row[]>(initial?.drawers.map((d) => ({ id: d.drawer_id, quantity: String(d.quantity) })) ?? [])
  const [panels, setPanels] = useState<PanelRow[]>(
    initial?.panels.map((p) => ({
      plate_category_id: p.plate_category_id,
      length: String(p.length_mm),
      width: String(p.width_mm),
      quantity: String(p.quantity),
      edges_length: p.edges_length ?? 0,
      edges_width: p.edges_width ?? 0,
    })) ?? [],
  )
  const [error, setError] = useState<string | null>(null)
  const kept = new Set([...(initial?.accessories.map((a) => a.accessory_id) ?? []), ...(initial?.drawers.map((d) => d.drawer_id) ?? []), ...(initial?.panels.map((p) => p.plate_category_id) ?? [])])
  const offered = <T extends { id: string; name: string; is_active: boolean }>(list: T[]) => list.filter((x) => x.is_active || kept.has(x.id)).sort(byName)

  const update = <T,>(set: (f: (l: T[]) => T[]) => void, i: number, patch: Partial<T>) => set((l) => l.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return setError('Podaj nazwę szafki')
    for (const [i, a] of accessories.entries()) {
      if (!a.id) return setError(`Wybierz akcesorium w pozycji ${i + 1}`)
      if (!isCount(a.quantity)) return setError(`Ilość akcesorium ${i + 1} musi być liczbą całkowitą ≥ 1`)
    }
    for (const [i, d] of drawers.entries()) {
      if (!d.id) return setError(`Wybierz szufladę w pozycji ${i + 1}`)
      if (!isCount(d.quantity)) return setError(`Liczba szuflad ${i + 1} musi być liczbą całkowitą ≥ 1`)
    }
    if (new Set(drawers.map((d) => d.id)).size !== drawers.length) return setError('Ta sama szuflada jest na liście dwa razy — zwiększ jej liczbę')
    for (const [i, p] of panels.entries()) {
      if (!p.plate_category_id) return setError(`Wybierz płytę formatki ${i + 1}`)
      if (!inRange(p.length) || !inRange(p.width)) return setError(`Formatka ${i + 1}: wymiary od ${PANEL_MM.min} do ${PANEL_MM.max} mm`)
      if (!isCount(p.quantity)) return setError(`Formatka ${i + 1}: liczba sztuk musi być liczbą całkowitą ≥ 1`)
    }
    onSave({
      name: name.trim(),
      accessories: accessories.map((a) => ({ accessory_id: a.id, quantity: Number(a.quantity) })),
      drawers: drawers.map((d) => ({ drawer_id: d.id, quantity: Number(d.quantity) })),
      panels: panels.map((p) => ({
        plate_category_id: p.plate_category_id,
        length_mm: Number(p.length),
        width_mm: Number(p.width),
        quantity: Number(p.quantity),
        edges_length: p.edges_length,
        edges_width: p.edges_width,
      })),
    })
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="custom-cabinet-title" className="mx-auto max-w-3xl rounded-xl bg-bez-jasny p-4 shadow-lg">
        <h2 id="custom-cabinet-title" className="mb-1 font-serif text-xl font-bold">Element dodatkowy</h2>
        <p className="mb-4 text-sm text-drewno-jasne">Dowolne akcesoria, szuflady i formatki. Szafka liczy się w kosztach projektu, ale nie stoi w planie pomieszczenia.</p>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div>
            <label htmlFor="custom-name" className="mb-1 block text-sm text-drewno-jasne">Nazwa</label>
            <input id="custom-name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </div>
          <Rows legend="Akcesoria (każde najwyżej raz)" addLabel="Dodaj akcesorium" onAdd={() => setAccessories((l) => [...l, { id: '', type_id: '', quantity: '1' }])}>
            {accessories.map((a, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <div className="min-w-48 flex-1">
                  <label htmlFor={`custom-acc-${i}`} className="mb-1 block text-xs text-drewno-jasne">{`Akcesorium ${i + 1}`}</label>
                  <div className="flex gap-2">
                    <AccessoryPicker
                      n={i + 1}
                      accessories={offered(refs.accessories).filter((x) => x.id === a.id || !accessories.some((other) => other.id === x.id))}
                      value={{ type_id: a.type_id, accessory_id: a.id }}
                      onChange={(v) => update(setAccessories, i, { type_id: v.type_id, id: v.accessory_id })}
                      className={`${inputClass} min-w-0 flex-1`}
                      ids={{ type: `custom-acc-type-${i}`, accessory: `custom-acc-${i}` }}
                    />
                  </div>
                </div>
                <div className="w-24">
                  <label htmlFor={`custom-acc-qty-${i}`} className="mb-1 block text-xs text-drewno-jasne">{`Ilość akcesorium ${i + 1}`}</label>
                  <input id={`custom-acc-qty-${i}`} inputMode="numeric" value={a.quantity} onChange={(e) => update(setAccessories, i, { quantity: e.target.value })} className={inputClass} />
                </div>
                <button type="button" aria-label={`Usuń akcesorium ${i + 1}`} onClick={() => setAccessories((l) => l.filter((_, j) => j !== i))} className={secondaryButton}>✕</button>
              </div>
            ))}
          </Rows>
          <Rows legend="Szuflady (ich akcesoria liczą się do akcesoriów szafki)" addLabel="Dodaj szufladę" onAdd={() => setDrawers((l) => [...l, { id: '', quantity: '1' }])}>
            {drawers.map((d, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <div className="min-w-48 flex-1">
                  <label htmlFor={`custom-drawer-${i}`} className="mb-1 block text-xs text-drewno-jasne">{`Szuflada ${i + 1}`}</label>
                  <select id={`custom-drawer-${i}`} value={d.id} onChange={(e) => update(setDrawers, i, { id: e.target.value })} className={inputClass}>
                    <option value="">— wybierz —</option>
                    {offered(refs.drawers).map((x) => (
                      <option key={x.id} value={x.id}>{x.name}</option>
                    ))}
                  </select>
                </div>
                <div className="w-24">
                  <label htmlFor={`custom-drawer-qty-${i}`} className="mb-1 block text-xs text-drewno-jasne">{`Liczba szuflad ${i + 1}`}</label>
                  <input id={`custom-drawer-qty-${i}`} inputMode="numeric" value={d.quantity} onChange={(e) => update(setDrawers, i, { quantity: e.target.value })} className={inputClass} />
                </div>
                <button type="button" aria-label={`Usuń szufladę ${i + 1}`} onClick={() => setDrawers((l) => l.filter((_, j) => j !== i))} className={secondaryButton}>✕</button>
              </div>
            ))}
          </Rows>
          <Rows legend="Formatki (prostokątne kawałki płyty)" addLabel="Dodaj formatkę" onAdd={() => setPanels((l) => [...l, { plate_category_id: '', length: '', width: '', quantity: '1', edges_length: 0, edges_width: 0 }])}>
            {panels.map((p, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <div className="min-w-48 flex-1">
                  <label htmlFor={`custom-plate-${i}`} className="mb-1 block text-xs text-drewno-jasne">{`Płyta formatki ${i + 1}`}</label>
                  <select id={`custom-plate-${i}`} value={p.plate_category_id} onChange={(e) => update(setPanels, i, { plate_category_id: e.target.value })} className={inputClass}>
                    <option value="">— wybierz —</option>
                    {offered(refs.plates).map((x) => (
                      <option key={x.id} value={x.id}>{x.name}</option>
                    ))}
                  </select>
                </div>
                {(['length', 'width'] as const).map((dim) => (
                  <div key={dim} className="w-28">
                    <label htmlFor={`custom-${dim}-${i}`} className="mb-1 block text-xs text-drewno-jasne">{`${dim === 'length' ? 'Długość' : 'Szerokość'} formatki ${i + 1} (mm)`}</label>
                    <input id={`custom-${dim}-${i}`} inputMode="numeric" value={p[dim]} onChange={(e) => update(setPanels, i, { [dim]: e.target.value })} className={inputClass} />
                  </div>
                ))}
                {(['edges_length', 'edges_width'] as const).map((edge) => (
                  <div key={edge} className="w-32">
                    <label htmlFor={`custom-${edge}-${i}`} className="mb-1 block text-xs text-drewno-jasne">{`Okleina na ${edge === 'edges_length' ? 'długości' : 'szerokości'} formatki ${i + 1}`}</label>
                    <select id={`custom-${edge}-${i}`} value={p[edge]} onChange={(e) => update(setPanels, i, { [edge]: Number(e.target.value) })} className={inputClass}>
                      {Array.from({ length: MAX_EDGES + 1 }, (_, n) => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                    </select>
                  </div>
                ))}
                <div className="w-24">
                  <label htmlFor={`custom-panel-qty-${i}`} className="mb-1 block text-xs text-drewno-jasne">{`Sztuk formatki ${i + 1}`}</label>
                  <input id={`custom-panel-qty-${i}`} inputMode="numeric" value={p.quantity} onChange={(e) => update(setPanels, i, { quantity: e.target.value })} className={inputClass} />
                </div>
                <button type="button" aria-label={`Usuń formatkę ${i + 1}`} onClick={() => setPanels((l) => l.filter((_, j) => j !== i))} className={secondaryButton}>✕</button>
              </div>
            ))}
          </Rows>
          {error && <p role="alert" className="text-sm text-blad">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" className={primaryButton}>Zapisz</button>
            <button type="button" onClick={onClose} className={secondaryButton}>Anuluj</button>
          </div>
        </form>
      </div>
    </div>
  )
}
