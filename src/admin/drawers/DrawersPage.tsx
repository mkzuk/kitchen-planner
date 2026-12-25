import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { listAccessories, type Accessory } from '../accessories/api'
import AccessoryPicker from '../accessories/AccessoryPicker'
import { formatPrice } from '../accessories/price'
import ConfirmWordDialog, { type ConfirmWordRequest } from '../dictionary/ConfirmWordDialog'
import type { DrawerSlide } from '../cabinets/model/cabinetModel'
import { createDrawer, deleteDrawer, listDrawers, setDrawerActive, type Drawer, type DrawerKind, type NewDrawer } from './api'
import { accessoriesGross, accessoryVatOf, drawerAccessoriesCost } from './cost'
import { DRAWER_HEIGHTS, DRAWER_KINDS, DRAWER_SLIDES, WOODEN_FRONTS, drawerLabel, woodenFrontOf } from './heights'

type AccessoryRow = { type_id: string; accessory_id: string; quantity: string }
type Draft = { name: string; kind: DrawerKind; slide: DrawerSlide; back_height_mm: number; rows: AccessoryRow[] }

const inputClass = 'w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
const buttonClass = 'rounded-md px-3 py-1 text-sm'
const primaryButton = `${buttonClass} bg-akcent text-na-akcencie hover:brightness-110 disabled:opacity-60`
const secondaryButton = `${buttonClass} border border-slad hover:bg-bez`

const DIM = 'text-drewno-jasne opacity-70'

const byActiveThenName = (a: Drawer, b: Drawer) =>
  Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name, 'pl')

const accessoriesText = (d: Drawer) => d.accessories.map((a) => `${a.name} × ${a.quantity}`).join(', ') || '—'

function validate(draft: Draft): { error: string } | { value: NewDrawer } {
  const name = draft.name.trim()
  if (!name) return { error: 'Podaj nazwę' }
  const seen = new Set<string>()
  const accessories: NewDrawer['accessories'] = []
  for (const row of draft.rows) {
    if (!row.accessory_id) return { error: 'Wybierz akcesorium' }
    if (!/^\d+$/.test(row.quantity.trim()) || Number(row.quantity) < 1) return { error: 'Ilość musi być liczbą całkowitą ≥ 1' }
    if (seen.has(row.accessory_id)) return { error: 'To akcesorium jest już na liście' }
    seen.add(row.accessory_id)
    accessories.push({ accessory_id: row.accessory_id, quantity: Number(row.quantity) })
  }
  const kind = draft.kind === 'wooden' ? { kind: draft.kind, slide: draft.slide } : { kind: draft.kind }
  return { value: { name, ...kind, back_height_mm: draft.back_height_mm, accessories } }
}

function DrawerForm({
  initial,
  notice,
  accessories,
  onSave,
  onCancel,
}: {
  initial: Draft
  notice?: string
  accessories: Accessory[]
  onSave: (drawer: NewDrawer) => Promise<void>
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<Draft>(initial)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const active = accessories.filter((a) => a.is_active).sort((a, b) => a.name.localeCompare(b.name, 'pl'))

  const updateRow = (i: number, patch: Partial<AccessoryRow>) =>
    setDraft((d) => ({ ...d, rows: d.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    const result = validate(draft)
    if ('error' in result) return setError(result.error)
    setSaving(true)
    setError(null)
    try {
      await onSave(result.value)
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="mb-6 flex flex-col gap-4 rounded-xl bg-bez-jasny p-4 shadow-sm">
      {notice && <p role="status" className="text-sm text-drewno-jasne">{notice}</p>}
      <div className="flex flex-wrap gap-4">
        <div className="min-w-56 flex-1">
          <label htmlFor="drawer-name" className="mb-1 block text-sm text-drewno-jasne">Nazwa</label>
          <input id="drawer-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} />
        </div>
        <div className="w-52">
          <label htmlFor="drawer-kind" className="mb-1 block text-sm text-drewno-jasne">Rodzaj</label>
          <select
            id="drawer-kind"
            value={draft.kind}
            onChange={(e) => {
              const kind = e.target.value as DrawerKind
              setDraft({ ...draft, kind, ...(kind === 'wooden' && { back_height_mm: woodenFrontOf(draft.back_height_mm).back_height_mm }) })
            }}
            className={inputClass}
          >
            {DRAWER_KINDS.map((k) => (
              <option key={k.value} value={k.value}>{k.label}</option>
            ))}
          </select>
        </div>
        {draft.kind === 'wooden' && (
          <div className="w-40">
            <label htmlFor="drawer-slide" className="mb-1 block text-sm text-drewno-jasne">Prowadnica</label>
            <select id="drawer-slide" value={draft.slide} onChange={(e) => setDraft({ ...draft, slide: e.target.value as DrawerSlide })} className={inputClass}>
              {DRAWER_SLIDES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
        )}
        <div className="w-40">
          <label htmlFor="drawer-height" className="mb-1 block text-sm text-drewno-jasne">{draft.kind === 'wooden' ? 'Front' : 'Wysokość'}</label>
          <select
            id="drawer-height"
            value={draft.back_height_mm}
            onChange={(e) => setDraft({ ...draft, back_height_mm: Number(e.target.value) })}
            className={inputClass}
          >
            {(draft.kind === 'wooden' ? WOODEN_FRONTS : DRAWER_HEIGHTS).map((h) => (
              <option key={h.back_height_mm} value={h.back_height_mm}>{h.label}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        {draft.rows.map((row, i) => (
          <div key={i} className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1">
              <label htmlFor={`drawer-acc-${i}`} className="mb-1 block text-sm text-drewno-jasne">{`Akcesorium ${i + 1}`}</label>
              <div className="flex gap-2">
                <AccessoryPicker n={i + 1} accessories={active} value={row} onChange={(v) => updateRow(i, v)} className={`${inputClass} min-w-0 flex-1`} ids={{ type: `drawer-acc-type-${i}`, accessory: `drawer-acc-${i}` }} />
              </div>
            </div>
            <div className="w-24">
              <label htmlFor={`drawer-qty-${i}`} className="mb-1 block text-sm text-drewno-jasne">{`Ilość ${i + 1}`}</label>
              <input id={`drawer-qty-${i}`} inputMode="numeric" value={row.quantity} onChange={(e) => updateRow(i, { quantity: e.target.value })} className={inputClass} />
            </div>
            <button
              type="button"
              aria-label={`Usuń wiersz ${i + 1}`}
              onClick={() => setDraft((d) => ({ ...d, rows: d.rows.filter((_, j) => j !== i) }))}
              className={secondaryButton}
            >
              ✕
            </button>
          </div>
        ))}
        <div>
          <button type="button" onClick={() => setDraft((d) => ({ ...d, rows: [...d.rows, { type_id: '', accessory_id: '', quantity: '1' }] }))} className={secondaryButton}>
            Dodaj akcesorium
          </button>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-blad">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className={primaryButton}>Zapisz</button>
        <button type="button" onClick={onCancel} className={secondaryButton}>Anuluj</button>
      </div>
    </form>
  )
}

const emptyDraft = (): Draft => ({ name: '', kind: 'box', slide: 'tandem', back_height_mm: 84, rows: [] })

function copyOf(d: Drawer, accessories: Accessory[]): { draft: Draft; notice?: string } {
  const activeIds = new Set(accessories.filter((a) => a.is_active).map((a) => a.id))
  const kept = d.accessories.filter((a) => activeIds.has(a.accessory_id))
  const skipped = d.accessories.filter((a) => !activeIds.has(a.accessory_id))
  return {
    draft: {
      name: `${d.name} (kopia)`,
      kind: d.kind ?? 'box',
      slide: d.slide ?? 'tandem',
      back_height_mm: d.back_height_mm,
      rows: kept.map((a) => ({ type_id: '', accessory_id: a.accessory_id, quantity: String(a.quantity) })),
    },
    notice: skipped.length ? `Pominięto wycofane akcesoria: ${skipped.map((a) => a.name).join(', ')}` : undefined,
  }
}

export default function DrawersPage() {
  const [items, setItems] = useState<Drawer[] | null>(null)
  const [accessories, setAccessories] = useState<Accessory[]>([])
  const vatOf = useMemo(() => accessoryVatOf(accessories), [accessories])
  const [loadError, setLoadError] = useState(false)
  const [search, setSearch] = useState('')
  const [hideInactive, setHideInactive] = useState(false)
  const [form, setForm] = useState<{ key: number; draft: Draft; notice?: string } | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<ConfirmWordRequest | null>(null)

  useEffect(() => {
    listDrawers().then(setItems, () => setLoadError(true))
    listAccessories().then(setAccessories, () => setAccessories([]))
  }, [])

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return (items ?? [])
      .filter((d) => !hideInactive || d.is_active)
      .filter((d) => d.name.toLowerCase().includes(query))
      .sort(byActiveThenName)
  }, [items, search, hideInactive])

  const openForm = (draft: Draft, notice?: string) => setForm({ key: Date.now(), draft, notice })
  const replace = (saved: Drawer) => setItems((list) => (list ?? []).map((d) => (d.id === saved.id ? saved : d)))

  async function save(input: NewDrawer) {
    const saved = await createDrawer(input)
    setItems((list) => [...(list ?? []), saved])
    setForm(null)
  }

  async function runRowAction(action: () => Promise<void>) {
    setRowError(null)
    try {
      await action()
    } catch (e) {
      setRowError((e as Error).message)
    }
  }

  function toggleActive(d: Drawer) {
    const setActive = (value: boolean) => runRowAction(async () => replace(await setDrawerActive(d.id, value)))
    if (!d.is_active) return setActive(true)
    setConfirmation({
      title: 'Wycofać szufladę?',
      message: `Aby wycofać „${d.name}”, wpisz`,
      warning: 'Wycofanej szuflady nie da się wybrać do nowych szafek. Tam, gdzie już jest użyta, działa dalej.',
      word: 'Wycofaj',
      onConfirm: () => setActive(false),
    })
  }

  function remove(d: Drawer) {
    setConfirmation({
      title: 'Przenieść do kosza?',
      message: `Aby przenieść „${d.name}” do kosza, wpisz`,
      warning: 'Pozycję można przywrócić w koszu.',
      danger: false,
      word: 'Usuń',
      onConfirm: () =>
        runRowAction(async () => {
          await deleteDrawer(d.id)
          setItems((list) => (list ?? []).filter((x) => x.id !== d.id))
        }),
    })
  }

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto font-serif text-2xl font-bold">Słownik szuflad</h1>
        <button onClick={() => openForm(emptyDraft())} disabled={form !== null} className={primaryButton}>
          Dodaj szufladę
        </button>
      </div>
      {form && (
        <DrawerForm key={form.key} initial={form.draft} notice={form.notice} accessories={accessories} onSave={save} onCancel={() => setForm(null)} />
      )}
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <input
          type="search"
          placeholder="Szukaj po nazwie"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${inputClass} max-w-xs`}
        />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={hideInactive} onChange={(e) => setHideInactive(e.target.checked)} />
          Ukryj wycofane
        </label>
      </div>
      {rowError && <p role="alert" className="mb-3 text-sm text-blad">{rowError}</p>}
      {loadError ? (
        <p className="text-blad">Nie udało się wczytać szuflad. Spróbuj ponownie.</p>
      ) : items === null ? (
        <p className="text-drewno-jasne">Ładowanie…</p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-bez-jasny shadow-sm">
          <table className="w-full text-left">
            <thead className="border-b border-slad text-sm text-drewno-jasne">
              <tr>
                <th className="p-3 font-normal">Nazwa</th>
                <th className="p-3 font-normal">Rodzaj / wysokość</th>
                <th className="p-3 font-normal">Akcesoria</th>
                <th className="p-3 font-normal">Koszt akcesoriów brutto</th>
                <th className="p-3 font-normal">Status</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {visible.map((d) => (
                <tr
                  key={d.id}
                  data-inactive={!d.is_active}
                  className="border-b border-slad/50 last:border-0"
                >
                  <td className={`p-3 ${d.is_active ? '' : DIM}`}>{d.name}</td>
                  <td className={`p-3 ${d.is_active ? '' : DIM}`}>{drawerLabel(d)}</td>
                  <td className={`p-3 text-sm ${d.is_active ? '' : DIM}`}>{accessoriesText(d)}</td>
                  <td className={`p-3 tabular-nums ${d.is_active ? '' : DIM}`}>
                    <span className="font-semibold">{formatPrice(accessoriesGross(d.accessories, vatOf))}</span>{' '}
                    <span className="block text-xs text-drewno-jasne">{`netto ${formatPrice(drawerAccessoriesCost(d))}`}</span>
                  </td>
                  <td className={`p-3 text-sm ${d.is_active ? '' : DIM}`}>{d.is_active ? 'Aktywne' : 'Wycofane'}</td>
                  <td className="p-3">
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => {
                          const copy = copyOf(d, accessories)
                          openForm(copy.draft, copy.notice)
                        }}
                        disabled={form !== null}
                        className={secondaryButton}
                      >
                        Duplikuj
                      </button>
                      <button onClick={() => toggleActive(d)} className={secondaryButton}>{d.is_active ? 'Wycofaj' : 'Przywróć'}</button>
                      <button onClick={() => remove(d)} className={secondaryButton}>Usuń</button>
                    </div>
                  </td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-drewno-jasne">Brak szuflad</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {confirmation && <ConfirmWordDialog request={confirmation} onClose={() => setConfirmation(null)} />}
    </section>
  )
}
