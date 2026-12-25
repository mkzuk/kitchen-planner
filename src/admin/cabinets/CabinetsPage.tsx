import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react'
import { listAccessories, type Accessory } from '../accessories/api'
import { formatPrice } from '../accessories/price'
import Pagination from '../dictionary/Pagination'
import { usePagination } from '../dictionary/usePagination'
import ConfirmWordDialog, { type ConfirmWordRequest } from '../dictionary/ConfirmWordDialog'
import { listDrawers, type Drawer } from '../drawers/api'
import { accessoryVatOf } from '../drawers/cost'
import { createCabinet, deleteCabinet, listCabinets, setCabinetActive, updateCabinetLabels } from './api'
import { LabelChips, LabelPicker, LabelsDialog } from './CabinetLabels'
import AccessoryPicker from '../accessories/AccessoryPicker'
import { APPLIANCES, CABINET_DEPTH as DEPTH, CABINET_LABELS, CABINET_WIDTH as WIDTH, CABINET_TYPES, DISHWASHER_FRONT_HINT, DRAWER_FRONT_HEIGHT as FRONT, cabinetAccessoriesCost, cabinetAccessoriesGross, cabinetSpec, drawerSpec, layoutSummary, typeLabel, woodenOf, type Cabinet, type CabinetDrawer, type CabinetSection, type NewCabinet, type NewDoorItem, type NewSection } from './cabinetLib'
import { buildCabinetModel, isHung, type Appliance, type CabinetSpec, type CabinetType, type DoorItemSpec, type SectionSpec, type Warning } from './model/cabinetModel'
import { bandingRows, defaultEdges, type EdgeKey, type EdgeOverrides } from './model/edgeBanding'
import EdgesEditor from './EdgesEditor'
import { materialSummary } from './model/materialSummary'
import { legAccessoryIds, legsOf } from './model/legs'
import CabinetPreview from './preview/CabinetPreview'

type DraftItem = { key: number; kind: 'shelf'; shelf_count: string } | { key: number; kind: 'drawer'; drawer_id: string }
type DraftNiche = { key: number; kind: 'niche'; appliance: Appliance; height: string; has_front: boolean }
type DraftSection = { key: number; kind: 'drawer'; drawer_id: string; front_height: string } | { key: number; kind: 'door'; leaf_count: 1 | 2; items: DraftItem[] } | DraftNiche
type AccessoryRow = { accessory_id: string; quantity: string; type_id?: string }
type Mount = { accessory_id: string; quantity: string }
type Draft = { name: string; cabinet_type: CabinetType; width: string; depth: string; sections: DraftSection[]; rows: AccessoryRow[]; mount: Mount; edges: EdgeOverrides; labels: string[]; assembly_minutes: string; sink: boolean; hanger_setback: string }

const DEFAULT_DEPTH: Record<CabinetType, string> = { lower: '510', upper: '350', tall: '560', topper: '350', overhead: '560', dishwasher: '510' }
const MOUNTING: Record<CabinetType, { code: 'legs' | 'hanger'; quantities: string[] } | null> = {
  lower: { code: 'legs', quantities: ['2', '4'] },
  tall: { code: 'legs', quantities: ['2', '4'] },
  upper: { code: 'hanger', quantities: ['1'] },
  overhead: { code: 'hanger', quantities: ['1'] },
  topper: null,
  dishwasher: null,
}
const isMounting = (a: Accessory | undefined) => a?.type_code === 'legs' || a?.type_code === 'hanger'

function defaultMount(type: CabinetType, accessories: Accessory[], current?: Mount): Mount {
  const rule = MOUNTING[type]
  if (!rule) return { accessory_id: '', quantity: '' }
  const fits = (id: string) => accessories.some((a) => a.id === id && a.is_active && a.type_code === rule.code)
  if (current && fits(current.accessory_id)) {
    return { accessory_id: current.accessory_id, quantity: rule.quantities.includes(current.quantity) ? current.quantity : rule.quantities.at(-1)! }
  }
  const first = accessories.filter((a) => a.is_active && a.type_code === rule.code).sort((a, b) => a.name.localeCompare(b.name, 'pl'))[0]
  const quantity = current && rule.quantities.includes(current.quantity) ? current.quantity : rule.quantities.at(-1)!
  return { accessory_id: first?.id ?? '', quantity }
}
const ASSEMBLY = { min: 1, max: 1440 }
const SETBACK = { min: 0, max: 50 }
const SHELVES = { min: 1, max: 10 }
const NICHE = { min: 100, max: 2400 }

const inputClass = 'w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
const smallInput = 'rounded-md border border-slad bg-pole px-2 py-1 focus:outline-2 focus:outline-akcent'
const buttonClass = 'rounded-md px-3 py-1 text-sm'
const primaryButton = `${buttonClass} bg-akcent text-na-akcencie hover:brightness-110 disabled:opacity-60`
const secondaryButton = `${buttonClass} border border-slad hover:bg-bez disabled:opacity-40`
const iconButton = 'rounded-md border border-slad px-2 py-1 text-sm hover:bg-bez disabled:opacity-30'
const DIM = 'text-drewno-jasne opacity-70'

let nextKey = 1
const key = () => nextKey++
const drawerSection = (drawer_id = '', front_height = ''): DraftSection => ({ key: key(), kind: 'drawer', drawer_id, front_height })
const shelfItem = (shelf_count = '1'): DraftItem => ({ key: key(), kind: 'shelf', shelf_count })
const door = (items: DraftItem[] = [shelfItem()], leaf_count: 1 | 2 = 1): DraftSection => ({ key: key(), kind: 'door', leaf_count, items })
const niche = (appliance: Appliance = 'oven'): DraftNiche => ({ key: key(), kind: 'niche', appliance, height: String(APPLIANCES[appliance].height_mm), has_front: APPLIANCES[appliance].front })

const byActiveThenName = (a: Cabinet, b: Cabinet) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name, 'pl')
const isInt = (s: string) => /^\d+$/.test(s.trim())
const inRange = (s: string, r: { min: number; max: number }) => isInt(s) && Number(s) >= r.min && Number(s) <= r.max
export const nameKey = (name: string) => name.trim().toLocaleLowerCase('pl')
const hasUnselectedDrawer = (sections: DraftSection[]) =>
  sections.some((s) => (s.kind === 'drawer' ? !s.drawer_id : s.kind === 'door' && s.items.some((i) => i.kind === 'drawer' && !i.drawer_id)))

function swapped<T>(list: T[], i: number, to: number): T[] {
  const next = [...list]
  ;[next[i], next[to]] = [next[to], next[i]]
  return next
}

const WARNINGS: Record<Warning, string> = {
  doors_too_small: 'Drzwi mają w podglądzie mniej niż 200 mm — za dużo elementów na tę wysokość.',
  drawers_too_small: 'Szuflady nie mieszczą się w wysokości szafki — usuń część elementów.',
  interior_too_full: 'Wnętrze drzwi się nie mieści — usuń część półek lub szuflad za drzwiami.',
  niches_too_tall: 'Nisze AGD są wyższe niż szafka — zmniejsz ich wysokość albo wybierz wyższą szafkę.',
  too_shallow_for_drawers: 'Szafka jest za płytka na szuflady — najkrótsza prowadnica (300 mm) potrzebuje 310 mm głębokości w środku.',
}

function validate(draft: Draft, takenNames: Set<string>): { error: string } | { value: NewCabinet } {
  const name = draft.name.trim()
  if (!name) return { error: 'Podaj nazwę' }
  if (takenNames.has(nameKey(name))) return { error: 'Szafka o tej nazwie już istnieje' }
  if (!inRange(draft.width, WIDTH)) return { error: `Szerokość musi być liczbą od ${WIDTH.min} do ${WIDTH.max} mm` }
  const dishwasher = draft.cabinet_type === 'dishwasher'
  if (!dishwasher && !inRange(draft.depth, DEPTH)) return { error: `Głębokość musi być liczbą od ${DEPTH.min} do ${DEPTH.max} mm` }
  if (!inRange(draft.assembly_minutes, ASSEMBLY)) return { error: `Czas skręcania musi być liczbą od ${ASSEMBLY.min} do ${ASSEMBLY.max} minut` }
  const hung = isHung(draft.cabinet_type)
  if (hung && !inRange(draft.hanger_setback, SETBACK)) return { error: `Odsunięcie wieńców musi być liczbą od ${SETBACK.min} do ${SETBACK.max} mm` }
  if (!dishwasher && draft.sections.length === 0) return { error: 'Dodaj co najmniej jeden element' }
  const sections: NewSection[] = []
  for (const [i, s] of (dishwasher ? [] : draft.sections).entries()) {
    if (s.kind === 'drawer') {
      if (!s.drawer_id) return { error: `Wybierz szufladę w elemencie ${i + 1}` }
      const front = s.front_height.trim()
      if (front && !inRange(front, FRONT)) return { error: `Wysokość frontu w elemencie ${i + 1} musi być od ${FRONT.min} do ${FRONT.max} mm` }
      sections.push({ kind: 'drawer', drawer_id: s.drawer_id, ...(front && { front_height_mm: Number(front) }) })
      continue
    }
    if (s.kind === 'niche') {
      if (!inRange(s.height, NICHE)) return { error: `Wysokość niszy w elemencie ${i + 1} musi być od ${NICHE.min} do ${NICHE.max} mm` }
      sections.push({ kind: 'niche', appliance: s.appliance, niche_height_mm: Number(s.height), has_front: s.has_front })
      continue
    }
    const items: NewDoorItem[] = []
    for (const [j, item] of s.items.entries()) {
      const position = `${i + 1}.${j + 1}`
      if (item.kind === 'drawer') {
        if (!item.drawer_id) return { error: `Wybierz szufladę w pozycji ${position}` }
        items.push({ kind: 'drawer', drawer_id: item.drawer_id })
      } else {
        if (!inRange(item.shelf_count, SHELVES)) return { error: `Liczba półek w pozycji ${position} musi być od ${SHELVES.min} do ${SHELVES.max}` }
        items.push({ kind: 'shelf', shelf_count: Number(item.shelf_count) })
      }
    }
    sections.push({ kind: 'door', leaf_count: s.leaf_count, items })
  }
  const mounting = MOUNTING[draft.cabinet_type]
  if (mounting && !draft.mount.accessory_id) return { error: mounting.code === 'legs' ? 'Wybierz nogi szafki' : 'Wybierz zawieszki szafki' }
  const seen = new Set<string>()
  const accessories: NewCabinet['accessories'] = []
  for (const row of dishwasher ? [] : draft.rows) {
    if (!row.accessory_id) return { error: 'Wybierz akcesorium' }
    if (!isInt(row.quantity) || Number(row.quantity) < 1) return { error: 'Ilość musi być liczbą całkowitą ≥ 1' }
    if (seen.has(row.accessory_id)) return { error: 'To akcesorium jest już na liście' }
    seen.add(row.accessory_id)
    accessories.push({ accessory_id: row.accessory_id, quantity: Number(row.quantity) })
  }
  if (mounting) accessories.push({ accessory_id: draft.mount.accessory_id, quantity: Number(draft.mount.quantity) })
  return {
    value: {
      name,
      cabinet_type: draft.cabinet_type,
      width_mm: Number(draft.width),
      depth_mm: dishwasher ? Number(DEFAULT_DEPTH.dishwasher) : Number(draft.depth),
      sink: draft.cabinet_type === 'lower' && draft.sink,
      ...(hung && { hanger_setback_mm: Number(draft.hanger_setback) }),
      sections,
      accessories,
      edge_banding: changedEdges(draft.cabinet_type, dishwasher ? modelEdges(draft) : draft.edges),
      labels: draft.labels,
      assembly_minutes: Number(draft.assembly_minutes),
    },
  }
}

function modelEdges(draft: Draft): EdgeOverrides {
  const spec = draftSpec(draft, [])
  const keys = new Set(spec ? bandingRows(buildCabinetModel(spec)).map((r) => r.key) : [])
  return Object.fromEntries(Object.entries(draft.edges).filter(([key]) => keys.has(key as EdgeKey)))
}

function changedEdges(type: CabinetType, edges: EdgeOverrides): EdgeOverrides {
  const defaults = (key: EdgeKey) => defaultEdges(type, key)
  return Object.fromEntries(Object.entries(edges).filter(([key, e]) => e.some((n, i) => n !== defaults(key as EdgeKey)[i])))
}

function draftSpec(draft: Draft, drawers: Drawer[]): CabinetSpec | null {
  if (draft.cabinet_type === 'dishwasher') return inRange(draft.width, WIDTH) ? { cabinet_type: 'dishwasher', width_mm: Number(draft.width), depth_mm: Number(DEFAULT_DEPTH.dishwasher), sections: [] } : null
  if (!inRange(draft.width, WIDTH) || !inRange(draft.depth, DEPTH)) return null
  const drawer = (id: string) => drawers.flatMap((d) => (d.id === id ? [drawerSpec({ back_height_mm: d.back_height_mm, ...woodenOf(d) })] : []))
  const sections = draft.sections.flatMap((s): SectionSpec[] => {
    if (s.kind === 'drawer') return drawer(s.drawer_id).map((d) => ({ ...d, ...(inRange(s.front_height, FRONT) && { front_height_mm: Number(s.front_height) }) }))
    if (s.kind === 'niche') return inRange(s.height, NICHE) ? [{ kind: 'niche', appliance: s.appliance, height_mm: Number(s.height), front: s.has_front }] : []
    const items = s.items.flatMap((i): DoorItemSpec[] => {
      if (i.kind === 'shelf') return inRange(i.shelf_count, SHELVES) ? [{ kind: 'shelf', count: Number(i.shelf_count) }] : []
      return drawer(i.drawer_id)
    })
    return [{ kind: 'door', leaf_count: s.leaf_count, items }]
  })
  return {
    cabinet_type: draft.cabinet_type,
    width_mm: Number(draft.width),
    depth_mm: Number(draft.depth),
    sink: draft.cabinet_type === 'lower' && draft.sink,
    ...(isHung(draft.cabinet_type) && inRange(draft.hanger_setback, SETBACK) && { hanger_setback_mm: Number(draft.hanger_setback) }),
    sections,
  }
}

function RowControls({ label, index, count, onMove, onDuplicate, onRemove }: {
  label: string
  index: number
  count: number
  onMove: (to: number) => void
  onDuplicate: () => void
  onRemove: () => void
}) {
  return (
    <div className="ml-auto flex gap-1">
      <button type="button" aria-label={`Przesuń w górę ${label}`} disabled={index === 0} onClick={() => onMove(index - 1)} className={iconButton}>↑</button>
      <button type="button" aria-label={`Przesuń w dół ${label}`} disabled={index === count - 1} onClick={() => onMove(index + 1)} className={iconButton}>↓</button>
      <button type="button" aria-label={`Duplikuj ${label}`} onClick={onDuplicate} className={iconButton}>⧉</button>
      <button type="button" aria-label={`Usuń ${label}`} onClick={onRemove} className={iconButton}>✕</button>
    </div>
  )
}

function DrawerSelect({ label, value, onChange, drawers }: { label: string; value: string; onChange: (id: string) => void; drawers: Drawer[] }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={`${smallInput} min-w-40 flex-1`}>
      <option value="">— wybierz szufladę —</option>
      {drawers.map((d) => (
        <option key={d.id} value={d.id}>{d.name}</option>
      ))}
    </select>
  )
}

function DoorItems({ section, n, drawers, onChange }: {
  section: Extract<DraftSection, { kind: 'door' }>
  n: number
  drawers: Drawer[]
  onChange: (items: DraftItem[]) => void
}) {
  const items = section.items
  const update = (j: number, patch: Partial<DraftItem>) => onChange(items.map((it, k) => (k === j ? ({ ...it, ...patch } as DraftItem) : it)))
  return (
    <div className="ml-8 flex flex-col gap-1 border-l border-slad pl-3">
      {items.map((item, j) => {
        const position = `${n}.${j + 1}`
        return (
          <div key={item.key} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-8 text-right tabular-nums text-drewno-jasne">{position}</span>
            {item.kind === 'shelf' ? (
              <label className="flex items-center gap-1">
                półki ×
                <input
                  aria-label={`Półki w pozycji ${position}`}
                  inputMode="numeric"
                  value={item.shelf_count}
                  onChange={(e) => update(j, { shelf_count: e.target.value })}
                  className={`${smallInput} w-14`}
                />
              </label>
            ) : (
              <>
                <DrawerSelect label={`Szuflada w pozycji ${position}`} value={item.drawer_id} onChange={(drawer_id) => update(j, { drawer_id })} drawers={drawers} />
                <span className="text-xs text-drewno-jasne">za drzwiami</span>
              </>
            )}
            <RowControls
              label={`pozycję ${position}`}
              index={j}
              count={items.length}
              onMove={(to) => onChange(swapped(items, j, to))}
              onDuplicate={() => onChange([...items.slice(0, j + 1), { ...item, key: key() }, ...items.slice(j + 1)])}
              onRemove={() => onChange(items.filter((_, k) => k !== j))}
            />
          </div>
        )
      })}
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-label={`Dodaj półki do elementu ${n}`} onClick={() => onChange([...items, shelfItem()])} className={secondaryButton}>
          + półki
        </button>
        <button
          type="button"
          aria-label={`Dodaj szufladę za drzwiami do elementu ${n}`}
          onClick={() => onChange([...items, { key: key(), kind: 'drawer', drawer_id: '' }])}
          className={secondaryButton}
        >
          + szuflada za drzwiami
        </button>
      </div>
    </div>
  )
}

function SectionsEditor({ draft, setDraft, drawers }: { draft: Draft; setDraft: (update: (d: Draft) => Draft) => void; drawers: Drawer[] }) {
  const active = drawers.filter((d) => d.is_active).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  const sections = draft.sections
  const set = (next: DraftSection[]) => setDraft((d) => ({ ...d, sections: next }))
  const update = (i: number, patch: Partial<DraftSection>) => set(sections.map((s, j) => (j === i ? ({ ...s, ...patch } as DraftSection) : s)))
  const cloneSection = (s: DraftSection): DraftSection => (s.kind === 'door' ? { ...s, key: key(), items: s.items.map((it) => ({ ...it, key: key() })) } : { ...s, key: key() })

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm text-drewno-jasne">Układ od góry</legend>
      {sections.map((s, i) => {
        const n = i + 1
        return (
          <div key={s.key} className="flex flex-col gap-2 rounded-md border border-slad/70 bg-pole/50 p-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-6 text-right text-sm tabular-nums text-drewno-jasne">{n}.</span>
              {s.kind === 'drawer' ? (
                <>
                  <DrawerSelect label={`Szuflada w elemencie ${n}`} value={s.drawer_id} onChange={(drawer_id) => update(i, { drawer_id })} drawers={active} />
                  <label className="flex items-center gap-1 text-sm">
                    Wysokość frontu (mm)
                    <input
                      aria-label={`Wysokość frontu (mm) w elemencie ${n}`}
                      aria-describedby={`front-height-hint-${s.key}`}
                      inputMode="numeric"
                      placeholder="auto"
                      value={s.front_height}
                      onChange={(e) => update(i, { front_height: e.target.value })}
                      className={`${smallInput} w-20`}
                    />
                  </label>
                  <span id={`front-height-hint-${s.key}`} className="text-xs text-drewno-jasne">Puste = z wysokości szuflady.</span>
                </>
              ) : s.kind === 'niche' ? (
                <div className="flex flex-1 flex-wrap items-center gap-2 text-sm">
                  <span>Nisza AGD</span>
                  <select
                    aria-label={`Urządzenie w elemencie ${n}`}
                    value={s.appliance}
                    onChange={(e) => {
                      const appliance = e.target.value as Appliance
                      update(i, { appliance, height: String(APPLIANCES[appliance].height_mm), has_front: APPLIANCES[appliance].front })
                    }}
                    className={smallInput}
                  >
                    {(Object.keys(APPLIANCES) as Appliance[]).map((a) => (
                      <option key={a} value={a}>{APPLIANCES[a].label}</option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1">
                    wysokość
                    <input aria-label={`Wysokość niszy w elemencie ${n}`} inputMode="numeric" value={s.height} onChange={(e) => update(i, { height: e.target.value })} className={`${smallInput} w-20`} />
                    mm
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="checkbox" aria-label={`Front w elemencie ${n}`} checked={s.has_front} onChange={(e) => update(i, { has_front: e.target.checked })} />
                    front
                  </label>
                </div>
              ) : (
                <div className="flex flex-1 flex-wrap items-center gap-2 text-sm">
                  <span>Drzwi</span>
                  <label className="flex items-center gap-1">
                    skrzydła
                    <select
                      aria-label={`Skrzydła w elemencie ${n}`}
                      value={s.leaf_count}
                      onChange={(e) => update(i, { leaf_count: Number(e.target.value) as 1 | 2 })}
                      className={smallInput}
                    >
                      <option value="1">1</option>
                      <option value="2">2</option>
                    </select>
                  </label>
                </div>
              )}
              <RowControls
                label={`element ${n}`}
                index={i}
                count={sections.length}
                onMove={(to) => set(swapped(sections, i, to))}
                onDuplicate={() => set([...sections.slice(0, i + 1), cloneSection(s), ...sections.slice(i + 1)])}
                onRemove={() => set(sections.filter((_, j) => j !== i))}
              />
            </div>
            {s.kind === 'door' && <DoorItems section={s} n={n} drawers={active.filter((d) => d.kind !== 'wooden')} onChange={(items) => update(i, { items })} />}
          </div>
        )
      })}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => set([...sections, drawerSection()])} className={secondaryButton}>
          Dodaj szufladę
        </button>
        <button type="button" onClick={() => set([...sections, door()])} className={secondaryButton}>Dodaj drzwi z półkami</button>
        <button type="button" onClick={() => set([...sections, niche()])} className={secondaryButton}>Dodaj niszę AGD</button>
      </div>
    </fieldset>
  )
}

function MountingEditor({ draft, setMount, accessories }: { draft: Draft; setMount: (mount: Mount) => void; accessories: Accessory[] }) {
  const rule = MOUNTING[draft.cabinet_type]
  if (!rule) return null
  const options = accessories.filter((a) => a.is_active && a.type_code === rule.code).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  const legs = rule.code === 'legs'
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-48 flex-1">
        <label htmlFor="cabinet-mount" className="mb-1 block text-sm text-drewno-jasne">{legs ? 'Nogi' : 'Zawieszki'}</label>
        <select id="cabinet-mount" value={draft.mount.accessory_id} onChange={(e) => setMount({ ...draft.mount, accessory_id: e.target.value })} className={inputClass}>
          <option value="">— wybierz —</option>
          {options.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
      </div>
      {legs ? (
        <div className="w-28">
          <label htmlFor="cabinet-mount-qty" className="mb-1 block text-sm text-drewno-jasne">Liczba nóg</label>
          <select id="cabinet-mount-qty" value={draft.mount.quantity} onChange={(e) => setMount({ ...draft.mount, quantity: e.target.value })} className={inputClass}>
            {rule.quantities.map((q) => (
              <option key={q} value={q}>{q}</option>
            ))}
          </select>
        </div>
      ) : (
        <p className="pb-2 text-sm text-drewno-jasne">× 1 komplet</p>
      )}
      {options.length === 0 && (
        <p className="w-full text-sm text-blad">{`Brak ${legs ? 'nóg' : 'zawieszek'} w słowniku akcesoriów — dodaj je w Słownikach → Akcesoria.`}</p>
      )}
    </div>
  )
}

function AccessoriesEditor({ rows, setRows, accessories }: { rows: AccessoryRow[]; setRows: (rows: AccessoryRow[]) => void; accessories: Accessory[] }) {
  const active = accessories.filter((a) => a.is_active && !isMounting(a)).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  const update = (i: number, patch: Partial<AccessoryRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm text-drewno-jasne">Akcesoria szafki (bez akcesoriów szuflad)</legend>
      {rows.map((row, i) => (
        <div key={i} className="flex flex-wrap items-end gap-3">
          <div className="min-w-72 flex-1">
            <span className="mb-1 block text-sm text-drewno-jasne">{`Akcesorium ${i + 1}`}</span>
            <div className="flex gap-2">
              <AccessoryPicker n={i + 1} accessories={active} value={{ type_id: row.type_id ?? '', accessory_id: row.accessory_id }} onChange={(v) => update(i, v)} className={`${inputClass} min-w-0 flex-1`} />
            </div>
          </div>
          <div className="w-24">
            <label htmlFor={`cabinet-qty-${i}`} className="mb-1 block text-sm text-drewno-jasne">{`Ilość ${i + 1}`}</label>
            <input id={`cabinet-qty-${i}`} inputMode="numeric" value={row.quantity} onChange={(e) => update(i, { quantity: e.target.value })} className={inputClass} />
          </div>
          <button type="button" aria-label={`Usuń akcesorium ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))} className={secondaryButton}>
            ✕
          </button>
        </div>
      ))}
      <div>
        <button type="button" onClick={() => setRows([...rows, { accessory_id: '', quantity: '1' }])} className={secondaryButton}>
          Dodaj akcesorium
        </button>
      </div>
    </fieldset>
  )
}

function draftCabinet(draft: Draft, drawers: Drawer[], accessories: Accessory[]): Pick<Cabinet, 'accessories' | 'sections'> {
  const drawer = (id: string) => drawers.find((d) => d.id === id)
  const asDrawer = (id: string): CabinetDrawer[] => {
    const d = drawer(id)
    return d ? [{ drawer_id: d.id, drawer_name: d.name, back_height_mm: d.back_height_mm, ...woodenOf(d), accessories: d.accessories }] : []
  }
  if (draft.cabinet_type === 'dishwasher') return { accessories: [], sections: [] }
  const mount = MOUNTING[draft.cabinet_type] ? [{ accessory_id: draft.mount.accessory_id, quantity: draft.mount.quantity }] : []
  return {
    accessories: [...draft.rows, ...mount].flatMap((r) => {
      const a = accessories.find((x) => x.id === r.accessory_id)
      return a && isInt(r.quantity) && Number(r.quantity) > 0 ? [{ accessory_id: a.id, name: a.name, price: a.price, quantity: Number(r.quantity) }] : []
    }),
    sections: draft.sections.flatMap((s): CabinetSection[] =>
      s.kind === 'drawer'
        ? asDrawer(s.drawer_id).map((d) => ({ kind: 'drawer', ...d }))
        : s.kind === 'niche'
          ? [{ kind: 'niche', appliance: s.appliance, niche_height_mm: Number(s.height) || APPLIANCES[s.appliance].height_mm, has_front: s.has_front }]
          : [{ kind: 'door', leaf_count: s.leaf_count, items: s.items.flatMap((i) => (i.kind === 'drawer' ? asDrawer(i.drawer_id).map((d) => ({ kind: 'drawer' as const, ...d })) : [])) }],
    ),
  }
}

export function CabinetForm({
  initial,
  notice,
  takenNames,
  drawers,
  accessories,
  plate,
  offerUnlisted = false,
  types = CABINET_TYPES,
  heightOf,
  onSave,
  onCancel,
}: {
  initial?: Draft
  notice?: string
  takenNames: Set<string>
  drawers: Drawer[]
  accessories: Accessory[]
  plate?: { name: string; price: number } | null
  offerUnlisted?: boolean
  types?: typeof CABINET_TYPES
  heightOf?: (type: CabinetType) => number
  onSave: (cabinet: NewCabinet) => Promise<void>
  onCancel: () => void
}) {
  const [draft, setDraftState] = useState<Draft>(() => initial ?? emptyDraft(accessories))
  const [listed, setListed] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const setDraft = (update: (d: Draft) => Draft) => setDraftState(update)
  const spec = draftSpec(draft, drawers)
  const model = spec ? buildCabinetModel(spec, heightOf?.(spec.cabinet_type)) : null
  const previewCabinet = draftCabinet(draft, drawers, accessories)
  const nameTaken = listed && takenNames.has(nameKey(draft.name))
  const dishwasher = draft.cabinet_type === 'dishwasher'

  function changeType(cabinet_type: CabinetType) {
    setDraft((d) => ({
      ...d,
      cabinet_type,
      depth: cabinet_type === 'dishwasher' || d.depth === DEFAULT_DEPTH[d.cabinet_type] ? DEFAULT_DEPTH[cabinet_type] : d.depth,
      mount: defaultMount(cabinet_type, accessories, d.mount),
      sink: cabinet_type === 'lower' && d.sink,
    }))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const result = validate(draft, listed ? takenNames : new Set())
    if ('error' in result) return setError(result.error)
    setSaving(true)
    setError(null)
    try {
      await onSave({ ...result.value, listed })
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mb-6 grid gap-6 rounded-xl bg-bez-jasny p-4 shadow-sm lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex min-w-0 flex-col gap-4">
        {notice && <p className="text-sm text-drewno-jasne">{notice}</p>}
        <div className="flex flex-wrap items-start gap-3">
          <div className="w-40">
            <label htmlFor="cabinet-type" className="mb-1 block text-sm text-drewno-jasne">Typ</label>
            <select id="cabinet-type" value={draft.cabinet_type} onChange={(e) => changeType(e.target.value as CabinetType)} className={inputClass}>
              {types.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
          <div className="min-w-48 flex-1">
          <label htmlFor="cabinet-name" className="mb-1 block text-sm text-drewno-jasne">Nazwa</label>
          <input
            id="cabinet-name"
            value={draft.name}
            aria-invalid={nameTaken}
            aria-describedby={nameTaken ? 'cabinet-name-taken' : undefined}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            className={inputClass}
          />
          {nameTaken && <p id="cabinet-name-taken" className="mt-1 text-sm text-blad">Taka nazwa już jest w słowniku</p>}
          </div>
        </div>
        {offerUnlisted && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={listed} onChange={(e) => setListed(e.target.checked)} />
              Zapisz do słownika
            </label>
            <span className="text-drewno-jasne">{listed ? '— będzie dostępna w kolejnych projektach' : '— tylko w tym projekcie'}</span>
          </div>
        )}
        {draft.cabinet_type === 'lower' && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.sink} onChange={(e) => setDraft((d) => ({ ...d, sink: e.target.checked }))} />
            Pod zlewozmywak
          </label>
        )}
        {isHung(draft.cabinet_type) && (
          <div>
            <label htmlFor="cabinet-setback" className="mb-1 block text-sm text-drewno-jasne">Odsunięcie wieńców od tyłu (mm)</label>
            <input id="cabinet-setback" inputMode="numeric" aria-describedby="cabinet-setback-hint" value={draft.hanger_setback} onChange={(e) => setDraft((d) => ({ ...d, hanger_setback: e.target.value }))} className={`${inputClass} max-w-40`} />
            <p id="cabinet-setback-hint" className={`mt-1 text-sm ${DIM}`}>Miejsce na zawieszkę, zwykle 15–25 mm.</p>
          </div>
        )}
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="cabinet-width" className="mb-1 block text-sm text-drewno-jasne">Szerokość (mm)</label>
            <input id="cabinet-width" inputMode="numeric" value={draft.width} onChange={(e) => setDraft((d) => ({ ...d, width: e.target.value }))} className={inputClass} />
          </div>
          {!dishwasher && (
            <div>
              <label htmlFor="cabinet-depth" className="mb-1 block text-sm text-drewno-jasne">Głębokość (mm)</label>
              <input id="cabinet-depth" inputMode="numeric" value={draft.depth} onChange={(e) => setDraft((d) => ({ ...d, depth: e.target.value }))} className={inputClass} />
            </div>
          )}
          <div>
            <label htmlFor="cabinet-assembly" className="mb-1 block text-sm text-drewno-jasne">Czas skręcania (min)</label>
            <input id="cabinet-assembly" inputMode="numeric" value={draft.assembly_minutes} onChange={(e) => setDraft((d) => ({ ...d, assembly_minutes: e.target.value }))} className={inputClass} />
          </div>
        </div>
        {!dishwasher && (
          <>
            <SectionsEditor draft={draft} setDraft={setDraft} drawers={drawers} />
            <MountingEditor draft={draft} setMount={(mount) => setDraft((d) => ({ ...d, mount }))} accessories={accessories} />
            <AccessoriesEditor rows={draft.rows} setRows={(rows) => setDraft((d) => ({ ...d, rows }))} accessories={accessories} />
          </>
        )}
        {model && <EdgesEditor model={model} edges={draft.edges} setEdges={(edges) => setDraft((d) => ({ ...d, edges }))} />}
        <LabelPicker value={draft.labels} onChange={(labels) => setDraft((d) => ({ ...d, labels }))} />
        {error && <p role="alert" className="text-sm text-blad">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={saving} className={primaryButton}>Zapisz</button>
          <button type="button" onClick={onCancel} className={secondaryButton}>Anuluj</button>
        </div>
      </div>
      <div className="order-first lg:order-last">
        <div className="lg:sticky lg:top-4">
          {model ? (
            <>
              {model.warnings.length > 0 && (
                <p role="status" className="mb-2 text-sm text-blad">{model.warnings.map((w) => WARNINGS[w]).join(' ')}</p>
              )}
              {!dishwasher && hasUnselectedDrawer(draft.sections) && <p className="mb-2 text-sm text-drewno-jasne">Wybierz szufladę, aby pokazać ją w podglądzie.</p>}
              <CabinetPreview model={model} label="Podgląd szafki" inQuote={!!heightOf} plate={plate} cabinet={previewCabinet} vatOf={accessoryVatOf(accessories)} legs={spec && legsOf({ ...spec, ...previewCabinet }, legAccessoryIds(accessories))} />
            </>
          ) : (
            <p className="rounded-lg border border-dashed border-slad p-6 text-center text-sm text-drewno-jasne">Podaj wymiary, aby zobaczyć podgląd</p>
          )}
        </div>
      </div>
    </form>
  )
}

const emptyDraft = (accessories: Accessory[]): Draft => ({
  name: '',
  cabinet_type: 'lower',
  width: '600',
  depth: DEFAULT_DEPTH.lower,
  sections: [door()],
  labels: [],
  assembly_minutes: '15',
  rows: [],
  mount: defaultMount('lower', accessories),
  edges: {},
  sink: false,
  hanger_setback: '15',
})

function copyOf(c: Cabinet, drawers: Drawer[], accessories: Accessory[]): { draft: Draft; notice?: string } {
  const activeDrawers = new Set(drawers.filter((d) => d.is_active).map((d) => d.id))
  const activeAccessories = new Set(accessories.filter((a) => a.is_active).map((a) => a.id))
  const skipped: string[] = []
  const sections: DraftSection[] = []
  const skip = (name: string) => !skipped.includes(name) && skipped.push(name)
  for (const s of c.sections) {
    if (s.kind === 'niche') {
      sections.push({ key: key(), kind: 'niche', appliance: s.appliance, height: String(s.niche_height_mm), has_front: s.has_front })
      continue
    }
    if (s.kind === 'door') {
      const items: DraftItem[] = []
      for (const i of s.items) {
        if (i.kind === 'shelf') items.push(shelfItem(String(i.shelf_count)))
        else if (activeDrawers.has(i.drawer_id)) items.push({ key: key(), kind: 'drawer', drawer_id: i.drawer_id })
        else skip(i.drawer_name)
      }
      sections.push(door(items, s.leaf_count))
    } else if (activeDrawers.has(s.drawer_id)) sections.push(drawerSection(s.drawer_id, s.front_height_mm == null ? '' : String(s.front_height_mm)))
    else skip(s.drawer_name)
  }
  const rows: AccessoryRow[] = []
  let mount: Mount | undefined
  for (const a of c.accessories) {
    const active = activeAccessories.has(a.accessory_id)
    if (!active) skipped.push(a.name)
    if (isMounting(accessories.find((x) => x.id === a.accessory_id))) mount = { accessory_id: active ? a.accessory_id : '', quantity: String(a.quantity) }
    else if (active) rows.push({ accessory_id: a.accessory_id, quantity: String(a.quantity) })
  }
  return {
    draft: {
      name: `${c.name} (kopia)`,
      cabinet_type: c.cabinet_type,
      width: String(c.width_mm),
      depth: String(c.depth_mm),
      sections,
      rows,
      mount: defaultMount(c.cabinet_type, accessories, mount),
      edges: c.edge_banding ?? {},
      labels: c.labels ?? [],
      assembly_minutes: String(c.assembly_minutes ?? 15),
      sink: c.sink ?? false,
      hanger_setback: String(c.hanger_setback_mm ?? 15),
    },
    notice: skipped.length ? `Pominięto wycofane: ${skipped.join(', ')}` : undefined,
  }
}

export default function CabinetsPage() {
  const [items, setItems] = useState<Cabinet[] | null>(null)
  const [drawers, setDrawers] = useState<Drawer[] | null>(null)
  const [accessories, setAccessories] = useState<Accessory[] | null>(null)
  const vatOf = useMemo(() => accessoryVatOf(accessories ?? []), [accessories])
  const legIds = useMemo(() => legAccessoryIds(accessories ?? []), [accessories])
  const [loadError, setLoadError] = useState(false)
  const [referenceError, setReferenceError] = useState(false)
  const [search, setSearch] = useState('')
  const [hideInactive, setHideInactive] = useState(false)
  const [typeFilter, setTypeFilter] = useState('')
  const [labelFilter, setLabelFilter] = useState('')
  const [labelling, setLabelling] = useState<Cabinet | null>(null)
  const [form, setForm] = useState<{ key: number; draft: Draft; notice?: string } | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<ConfirmWordRequest | null>(null)

  useEffect(() => {
    listCabinets().then(setItems, () => setLoadError(true))
    listDrawers().then(setDrawers, () => setReferenceError(true))
    listAccessories().then(setAccessories, () => setReferenceError(true))
  }, [])

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return (items ?? [])
      .filter((c) => c.listed && (!hideInactive || c.is_active))
      .filter((c) => !typeFilter || c.cabinet_type === typeFilter)
      .filter((c) => !labelFilter || (c.labels ?? []).includes(labelFilter))
      .filter((c) => c.name.toLowerCase().includes(query))
      .sort(byActiveThenName)
  }, [items, search, hideInactive, typeFilter, labelFilter])

  const pagination = usePagination(visible, 'cabinets.pageSize', JSON.stringify([search, hideInactive, typeFilter, labelFilter]))

  const takenNames = useMemo(() => new Set((items ?? []).filter((c) => c.listed).map((c) => nameKey(c.name))), [items])
  const formBlocked = form !== null || drawers === null || accessories === null
  const openForm = (draft: Draft, notice?: string) => setForm({ key: Date.now(), draft, notice })
  const replace = (saved: Cabinet) => setItems((list) => (list ?? []).map((c) => (c.id === saved.id ? saved : c)))

  async function save(input: NewCabinet) {
    const saved = await createCabinet(input)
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

  function toggleActive(c: Cabinet) {
    const setActive = (value: boolean) => runRowAction(async () => replace(await setCabinetActive(c.id, value)))
    if (!c.is_active) return setActive(true)
    setConfirmation({
      title: 'Wycofać szafkę?',
      message: `Aby wycofać „${c.name}”, wpisz`,
      warning: 'Wycofanej szafki nie da się dodać do nowych projektów. Tam, gdzie już jest użyta, działa dalej.',
      word: 'Wycofaj',
      onConfirm: () => setActive(false),
    })
  }

  function remove(c: Cabinet) {
    setConfirmation({
      title: 'Przenieść do kosza?',
      message: `Aby przenieść „${c.name}” do kosza, wpisz`,
      warning: 'Pozycję można przywrócić w koszu.',
      danger: false,
      word: 'Usuń',
      onConfirm: () =>
        runRowAction(async () => {
          await deleteCabinet(c.id)
          setItems((list) => (list ?? []).filter((x) => x.id !== c.id))
        }),
    })
  }

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto font-serif text-2xl font-bold">Słownik szafek</h1>
        <button onClick={() => openForm(emptyDraft(accessories ?? []))} disabled={formBlocked} className={primaryButton}>
          Dodaj szafkę
        </button>
      </div>
      {referenceError && <p role="alert" className="mb-3 text-sm text-blad">Nie udało się wczytać szuflad lub akcesoriów. Odśwież stronę.</p>}
      {form && drawers && accessories && (
        <CabinetForm
          key={form.key}
          initial={form.draft}
          notice={form.notice}
          takenNames={takenNames}
          drawers={drawers}
          accessories={accessories}
          onSave={save}
          onCancel={() => setForm(null)}
        />
      )}
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <input type="search" placeholder="Szukaj po nazwie" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputClass} max-w-xs`} />
        <select aria-label="Filtruj po typie" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={`${inputClass} max-w-48`}>
          <option value="">Wszystkie typy</option>
          {CABINET_TYPES.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
        <select aria-label="Filtruj po etykiecie" value={labelFilter} onChange={(e) => setLabelFilter(e.target.value)} className={`${inputClass} max-w-48`}>
          <option value="">Wszystkie etykiety</option>
          {CABINET_LABELS.map((l) => (
            <option key={l} value={l}>{l}</option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={hideInactive} onChange={(e) => setHideInactive(e.target.checked)} />
          Ukryj wycofane
        </label>
      </div>
      {rowError && <p role="alert" className="mb-3 text-sm text-blad">{rowError}</p>}
      {loadError ? (
        <p className="text-blad">Nie udało się wczytać szafek. Spróbuj ponownie.</p>
      ) : items === null ? (
        <p className="text-drewno-jasne">Ładowanie…</p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-bez-jasny shadow-sm">
          <table className="block w-full text-left md:table">
            <thead className="hidden border-b border-slad text-sm text-drewno-jasne md:table-header-group">
              <tr>
                <th className="p-3 font-normal">Nazwa</th>
                <th className="p-3 font-normal">Typ</th>
                <th className="p-3 font-normal">Wymiary (mm)</th>
                <th className="p-3 font-normal">Układ od góry</th>
                <th className="p-3 font-normal">Akcesoria i materiał</th>
                <th className="p-3 font-normal">Status</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {pagination.pageItems.map((c) => {
                const dim = c.is_active ? '' : DIM
                const open = previewId === c.id
                return (
                  <Fragment key={c.id}>
                    <tr data-inactive={!c.is_active} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slad/50 p-3 last:border-0 md:table-row md:p-0">
                      <td className={`w-full font-medium md:w-auto md:p-3 md:font-normal ${dim}`}>
                        {c.name}
                        <LabelChips labels={c.labels ?? []} />
                      </td>
                      <td className={`text-sm md:p-3 ${dim}`}>
                        {typeLabel(c.cabinet_type)}
                        {c.sink && <span className="ml-1 rounded bg-bez px-1.5 py-0.5 text-xs font-normal text-drewno-jasne">zlew</span>}
                      </td>
                      <td className={`text-sm tabular-nums md:p-3 ${dim}`}>{`${c.width_mm} × ${c.depth_mm}`}
                        <span className="block text-xs text-drewno-jasne">{`${c.assembly_minutes ?? 15} min`}</span>
                      </td>
                      <td className={`w-full text-sm md:w-auto md:p-3 ${dim}`}>{layoutSummary(c.sections)}</td>
                      <td data-testid="cabinet-cost" className={`text-sm tabular-nums md:p-3 ${dim}`}>
                        {(() => {
                          const m = materialSummary(buildCabinetModel(cabinetSpec(c)), c.edge_banding ?? {})
                          const m2 = (v: number) => `${v.toFixed(2).replace('.', ',')} m²`
                          return (
                            <>
                              <span className="font-medium">{`akcesoria ${formatPrice(cabinetAccessoriesGross(c, vatOf))} brutto`}</span>{' '}
                              <span className="block text-xs text-drewno-jasne">{`netto ${formatPrice(cabinetAccessoriesCost(c))}`}</span>
                              {c.cabinet_type === 'dishwasher' ? (
                                <span className="block text-xs text-drewno-jasne">{DISHWASHER_FRONT_HINT}</span>
                              ) : (
                                <>
                                  <span className="block text-xs text-drewno-jasne">{`korpus ${m2(m.carcass_m2)} · plecy ${m2(m.back_m2)} · fronty ${m2(m.front_m2)}`}</span>
                                  <span className="block text-xs text-drewno-jasne">{`${m.cut_count} formatek · okleina ${m.banding_m.toFixed(2).replace('.', ',')} mb`}</span>
                                </>
                              )}
                            </>
                          )
                        })()}
                      </td>
                      <td className={`text-sm md:p-3 ${dim}`}>{c.is_active ? 'Aktywne' : 'Wycofane'}</td>
                      <td className="w-full pt-2 md:w-auto md:p-3">
                        <div className="flex flex-wrap gap-2 md:justify-end 2xl:flex-nowrap">
                          <button onClick={() => setPreviewId(open ? null : c.id)} aria-expanded={open} className={`${secondaryButton} ${open ? 'bg-bez' : ''}`}>
                            {open ? 'Ukryj podgląd' : 'Podgląd'}
                          </button>
                          <button
                            onClick={() => {
                              const copy = copyOf(c, drawers ?? [], accessories ?? [])
                              openForm(copy.draft, copy.notice)
                            }}
                            disabled={formBlocked}
                            className={secondaryButton}
                          >
                            Duplikuj
                          </button>
                          <button onClick={() => setLabelling(c)} className={secondaryButton}>Etykiety</button>
                          <button onClick={() => toggleActive(c)} className={secondaryButton}>{c.is_active ? 'Wycofaj' : 'Przywróć'}</button>
                          <button onClick={() => remove(c)} className={secondaryButton}>Usuń</button>
                        </div>
                      </td>
                    </tr>
                    {open && (
                      <tr className="block border-b border-slad/50 md:table-row">
                        <td colSpan={7} className="block bg-bez/40 p-3 md:table-cell">
                          <div className="mx-auto max-w-xl">
                            <CabinetPreview model={buildCabinetModel(cabinetSpec(c))} label={`Podgląd: ${c.name}`} cabinet={c} vatOf={vatOf} legs={legsOf(c, legIds)} />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
              {visible.length === 0 && (
                <tr className="block md:table-row">
                  <td colSpan={7} className="block p-6 text-center text-drewno-jasne md:table-cell">Brak szafek</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {items !== null && !loadError && <Pagination pagination={pagination} />}
      {confirmation && <ConfirmWordDialog request={confirmation} onClose={() => setConfirmation(null)} />}
      {labelling && (
        <LabelsDialog
          name={labelling.name}
          initial={labelling.labels ?? []}
          onSave={async (labels) => {
            const saved = await updateCabinetLabels(labelling.id, labels)
            setItems((list) => (list ?? []).map((c) => (c.id === saved.id ? saved : c)))
            setLabelling(null)
          }}
          onClose={() => setLabelling(null)}
        />
      )}
    </section>
  )
}

