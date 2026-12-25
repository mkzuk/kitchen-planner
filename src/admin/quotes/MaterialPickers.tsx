import { useEffect, useRef, useState, type FormEvent } from 'react'
import { recentColors, rememberColor, STANDARD_COLORS } from './colorSwatches'
import { GROUPS } from './model/groups'
import type { CabinetType, Part } from '../cabinets/model/cabinetModel'
import EdgesEditor from '../cabinets/EdgesEditor'
import { edgesFor, type EdgeKey, type EdgeOverrides } from '../cabinets/model/edgeBanding'
import { SIDE_KEYS, visibleSideKeys, type VisibleSides } from './model/quoteTotals'
import { BACK_KEY, type BackMount, DEFAULT_ROLE_COLORS, fitsPart, fitsRole, materialName, MATERIAL_ROLES, partKeys, plateOrder, ROLE_LABELS, roleOf, withoutStaleMounts, type GroupEntry, type GroupMaterials, type ItemMaterials, withColor, type ColorRole, type MaterialColors, type MaterialRole, type ProjectMaterials } from './model/materials'
import DisclosureSummary from '../DisclosureSummary'

type Option = { id: string; name: string; is_active: boolean; kind?: string }

const GROUP_LABELS = { lower: 'Dolne', upper: 'Górne', tall: 'Słupki', topper: 'Nadstawki', overhead: 'Pawlacze' } as const

const selectClass = 'w-full rounded-md border border-slad bg-pole px-2 py-1 text-sm focus:outline-2 focus:outline-akcent disabled:opacity-70'
const buttonClass = 'rounded-md px-3 py-1 text-sm'

const MOUNT_LABELS: Record<BackMount, string> = { overlay: 'Nakładane', inset: 'Wpuszczane' }

function MountSelect({ label, id, value, inherit, title, disabled, onChange }: {
  label?: string
  id?: string
  value: BackMount | undefined
  inherit: string
  title?: string
  disabled?: boolean
  onChange: (mount: BackMount | undefined) => void
}) {
  return (
    <select id={id} aria-label={label} title={title} value={value ?? ''} disabled={disabled} onChange={(e) => onChange((e.target.value || undefined) as BackMount | undefined)} className={selectClass}>
      <option value="">{inherit}</option>
      {(Object.keys(MOUNT_LABELS) as BackMount[]).map((m) => (
        <option key={m} value={m}>{MOUNT_LABELS[m]}</option>
      ))}
    </select>
  )
}

function PlateSelect({ label, role, value, inherit, title, plates, disabled, onChange }: {
  label: string
  role: MaterialRole
  title?: string
  value: string | undefined
  inherit: string
  plates: Option[]
  disabled?: boolean
  onChange: (id: string | undefined) => void
}) {
  const offered = plates.filter((p) => p.is_active || p.id === value).sort(plateOrder(role))
  return (
    <select aria-label={label} title={title} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || undefined)} className={selectClass}>
      <option value="">{inherit}</option>
      {offered.map((p) => (
        <option key={p.id} value={p.id}>{p.name}</option>
      ))}
    </select>
  )
}

function Swatch({ name, hex, onPick }: { name: string; hex: string; onPick: (hex: string) => void }) {
  return <button type="button" aria-label={name} title={name} onClick={() => onPick(hex)} style={{ backgroundColor: hex }} className="h-6 w-6 rounded border border-slad hover:outline-2 hover:outline-akcent" />
}

export function ColorPick({ label, role, value, inherited, disabled, onChange }: { label: string; role: ColorRole; value: string | undefined; inherited?: string; disabled?: boolean; onChange: (color: string | undefined) => void }) {
  const [open, setOpen] = useState(false)
  const [recent, setRecent] = useState<string[]>([])
  const box = useRef<HTMLSpanElement>(null)
  const picked = useRef<string | null>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  function toggle() {
    if (!open) setRecent(recentColors())
    setOpen(!open)
  }

  function pick(hex: string) {
    onChange(hex)
    setOpen(false)
  }

  return (
    <span ref={box} className="relative mt-1 flex items-center gap-2 text-xs text-drewno-jasne">
      <input
        type="color"
        aria-label={`Kolor: ${label}`}
        value={value ?? inherited ?? DEFAULT_ROLE_COLORS[role]}
        disabled={disabled}
        onChange={(e) => {
          picked.current = e.target.value
          onChange(e.target.value)
        }}
        onBlur={() => {
          if (picked.current) rememberColor(picked.current)
          picked.current = null
        }}
        className={`h-6 w-8 cursor-pointer rounded border border-slad bg-pole p-0 ${value ? '' : 'opacity-60'}`}
      />
      <button type="button" aria-label={`Próbki kolorów: ${label}`} aria-expanded={open} disabled={disabled} onClick={toggle} className="rounded border border-slad px-1.5 py-0.5 hover:border-akcent hover:text-akcent">
        próbki ▾
      </button>
      {open && (
        <span role="group" aria-label={`Próbki kolorów: ${label}`} className="absolute top-full left-0 z-30 mt-1 flex w-56 flex-col gap-2 rounded-lg border border-slad bg-bez-jasny p-2 shadow-lg">
          <span className="flex flex-wrap gap-1">
            {STANDARD_COLORS.map((c) => (
              <Swatch key={c.hex} name={c.name} hex={c.hex} onPick={pick} />
            ))}
          </span>
          {recent.length > 0 && (
            <span role="group" aria-label="Ostatnio użyte" className="flex flex-col gap-1">
              <span>Ostatnio użyte</span>
              <span className="flex flex-wrap gap-1">
                {recent.map((hex) => (
                  <Swatch key={hex} name={hex} hex={hex} onPick={pick} />
                ))}
              </span>
            </span>
          )}
        </span>
      )}
      {value ? (
        <button type="button" aria-label={`Wyczyść kolor: ${label}`} disabled={disabled} onClick={() => onChange(undefined)} className="hover:text-akcent">
          kolor ✕
        </button>
      ) : (
        <span>{inherited ? 'kolor dziedziczony' : 'kolor domyślny'}</span>
      )}
    </span>
  )
}

const withRole = <K extends keyof GroupEntry>(m: GroupEntry, key: K, value: GroupEntry[K]): GroupEntry => {
  const { [key]: _dropped, ...rest } = m
  return value ? { ...rest, [key]: value } : rest
}

export function GroupMaterialsTable({ groups, project, plates, disabled, onChange, colors = {}, onColorsChange }: {
  groups: GroupMaterials
  project: ProjectMaterials
  plates: Option[]
  disabled: boolean
  onChange: (groups: GroupMaterials) => void
  colors?: MaterialColors
  onColorsChange?: (colors: MaterialColors) => void
}) {
  const isBoard = (id: string | null | undefined) => plates.some((p) => p.id === id && p.kind !== 'hdf')
  const change = <K extends keyof GroupEntry>(type: keyof GroupMaterials, key: K, value: GroupEntry[K]) => {
    const next = withRole(groups[type] ?? {}, key, value)
    const { [type]: _dropped, ...rest } = groups
    onChange(withoutStaleMounts(Object.keys(next).length ? { ...rest, [type]: next } : rest, project.back, plates))
  }
  return (
    <table aria-label="Materiały według grup" className="w-full text-left text-sm">
      <thead className="text-xs text-drewno-jasne">
        <tr>
          <th className="py-1 font-normal">Grupa</th>
          {MATERIAL_ROLES.map((r) => (
            <th key={r} className="px-1 py-1 font-normal">{ROLE_LABELS[r]}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {GROUPS.map(([type]) => (
          <tr key={type} className="border-t border-slad/40">
            <th scope="row" className="py-2 pr-2 align-top font-normal">{GROUP_LABELS[type]}</th>
            {MATERIAL_ROLES.map((role) => (
              <td key={role} className="px-1 py-1 align-top">
                <PlateSelect
                  label={`${GROUP_LABELS[type]} — ${ROLE_LABELS[role]}`}
                  role={role}
                  value={groups[type]?.[role]}
                  inherit={`z projektu: ${materialName(plates, role, project[role])}`}
                  plates={plates.filter((p) => fitsRole(p, role) || p.id === groups[type]?.[role])}
                  disabled={disabled}
                  onChange={(id) => change(type, role, id)}
                />
                {role === 'back' && isBoard(groups[type]?.back ?? project.back) && (
                  <span className="mt-1 block">
                    <MountSelect
                      label={`${GROUP_LABELS[type]} — Montaż pleców`}
                      value={groups[type]?.back_mount}
                      inherit={`z projektu: ${MOUNT_LABELS[project.back_mount ?? 'overlay']}`}
                      disabled={disabled}
                      onChange={(m) => change(type, 'back_mount', m)}
                    />
                  </span>
                )}
                {onColorsChange && role !== 'drawer' && (
                  <ColorPick
                    label={`${GROUP_LABELS[type]} — ${ROLE_LABELS[role]}`}
                    role={role}
                    value={colors[type]?.[role]}
                    inherited={colors.project?.[role]}
                    disabled={disabled}
                    onChange={(c) => onColorsChange(withColor(colors, type, role, c))}
                  />
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const FROZEN_BACK_HINT = 'Formatki edytowane ręcznie — przywróć, aby zmienić plecy'

export function CabinetMaterialsDialog({ name, cabinetType, parts, cabinetEdges = {}, initial, visibleSides = null, frontColor, frozenBack = false, inherited, group, plates, onSave, onClose }: {
  name: string
  cabinetType: CabinetType
  parts: Part[]
  cabinetEdges?: EdgeOverrides
  initial: ItemMaterials
  visibleSides?: VisibleSides | null
  frontColor?: string
  frozenBack?: boolean
  inherited: ProjectMaterials
  group: GroupEntry
  plates: Option[]
  onSave: (materials: ItemMaterials, visibleSides: VisibleSides | null) => void
  onClose: () => void
}) {
  const [visible, setVisible] = useState<VisibleSides | null>(visibleSides)
  const [roles, setRoles] = useState<GroupEntry>({ carcass: initial.carcass, back: initial.back, front: initial.front, drawer: initial.drawer })
  const [own, setOwn] = useState<Record<string, string>>(initial.parts ?? {})
  const [edges, setEdges] = useState<EdgeOverrides>({ ...cabinetEdges, ...initial.edges })
  const [mount, setMount] = useState<BackMount | undefined>(initial.back_mount)
  const firstSide = visibleSideKeys(visibleSides)[0]
  const [side, setSide] = useState({ plate: firstSide ? initial.parts?.[firstSide] : undefined, color: initial.side_color })
  const sideKeys = visibleSideKeys(visible)
  const toggle = (key: string, id: string | undefined) =>
    setOwn((o) => {
      const { [key]: _dropped, ...rest } = o
      return id ? { ...rest, [key]: id } : rest
    })
  const source = (role: MaterialRole) => (roles[role] ? 'z szafki' : group[role] ? 'z grupy' : 'z projektu')
  const keys = partKeys(parts)
  const backPlate = plates.find((p) => p.id === (own[BACK_KEY] ?? roles.back ?? inherited.back))
  const boardBack = !!backPlate && backPlate.kind !== 'hdf'
  const hasSides = keys.some((k) => SIDE_KEYS[k])
  const shownRoles = MATERIAL_ROLES.filter((r) => r !== 'drawer' || parts.some((part) => roleOf(part) === 'drawer'))
  const counts = new Map<string, number>()
  for (const p of parts) counts.set(p.name, (counts.get(p.name) ?? 0) + 1)
  const elements = parts.flatMap((part, i) => {
    const role = roleOf(part)
    return role && !sideKeys.includes(keys[i]) ? [{ key: keys[i], role, label: (counts.get(part.name) ?? 0) > 1 ? `${part.name} ${keys[i].split('#')[1]}` : part.name }] : []
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    const chosen = Object.fromEntries(MATERIAL_ROLES.flatMap((r) => (roles[r] ? [[r, roles[r]]] : [])))
    const wasSide = visibleSideKeys(visibleSides)
    const sideFree = Object.fromEntries(Object.entries(own).filter(([k]) => !SIDE_KEYS[k] || (!sideKeys.includes(k) && !wasSide.includes(k))))
    const ownParts = { ...sideFree, ...Object.fromEntries(side.plate ? sideKeys.map((k) => [k, side.plate!]) : []) }
    const ownEdges = Object.fromEntries(Object.entries(edges).filter(([k, e]) => e.some((n, i) => n !== edgesFor(cabinetType, k as EdgeKey, cabinetEdges)[i])))
    onSave(
      {
        ...chosen,
        ...(Object.keys(ownParts).length ? { parts: ownParts } : {}),
        ...(sideKeys.length && side.color ? { side_color: side.color } : {}),
        ...(Object.keys(ownEdges).length ? { edges: ownEdges } : {}),
        ...(boardBack && mount ? { back_mount: mount } : {}),
      },
      visible,
    )
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="cabinet-materials-title" className="mx-auto max-w-xl rounded-xl bg-bez-jasny p-4 shadow-lg">
        <h2 id="cabinet-materials-title" className="mb-1 font-serif text-xl font-bold">{`Materiały: ${name}`}</h2>
        <p className="mb-4 text-sm text-drewno-jasne">Puste pole oznacza materiał z grupy szafek albo z projektu.</p>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-center gap-x-3 gap-y-2 text-sm">
            {shownRoles.map((role) => {
              const label = ROLE_LABELS[role]
              return (
                <div key={role} className="contents">
                  <span className="font-medium">{label}</span>
                  <PlateSelect
                    label={label}
                    role={role}
                    value={roles[role]}
                    inherit={`${group[role] ? 'z grupy' : 'z projektu'}: ${materialName(plates, role, inherited[role])}`}
                    plates={plates.filter((p) => fitsRole(p, role) || p.id === roles[role])}
                    disabled={frozenBack && role === 'back'}
                    title={frozenBack && role === 'back' ? FROZEN_BACK_HINT : undefined}
                    onChange={(id) => setRoles((r) => withRole(r, role, id))}
                  />
                </div>
              )
            })}
          </div>
          {frozenBack && <p className="text-xs text-drewno-jasne">{FROZEN_BACK_HINT}</p>}
          {boardBack && (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-center gap-x-3 text-sm">
              <label htmlFor="back-mount" className="font-medium">Montaż pleców</label>
              <MountSelect
                id="back-mount"
                value={mount}
                inherit={`${group.back_mount ? 'z grupy' : 'z projektu'}: ${MOUNT_LABELS[inherited.back_mount ?? 'overlay']}`}
                disabled={frozenBack}
                title={frozenBack ? FROZEN_BACK_HINT : undefined}
                onChange={setMount}
              />
            </div>
          )}
          {hasSides && (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-center gap-x-3 text-sm">
              <label htmlFor="visible-sides" className="font-medium">Widoczny bok</label>
              <select id="visible-sides" value={visible ?? ''} onChange={(e) => setVisible((e.target.value || null) as VisibleSides | null)} className={selectClass}>
                <option value="">brak</option>
                <option value="left">Lewy</option>
                <option value="right">Prawy</option>
                <option value="both">Oba</option>
              </select>
              <p className="col-span-2 mt-1 text-xs text-drewno-jasne">Widoczny bok jest z płyty frontów zamiast płyty korpusu, chyba że wybierzesz dla niego inne.</p>
              {sideKeys.length > 0 && (
                <>
                  <span className="mt-2 pl-3">płyta boku</span>
                  <PlateSelect
                    label="Płyta widocznego boku"
                    role="front"
                    value={side.plate}
                    inherit={`z frontów: ${materialName(plates, 'front', roles.front ?? inherited.front)}`}
                    plates={plates.filter((p) => fitsRole(p, 'front') || p.id === side.plate)}
                    onChange={(id) => setSide((s) => ({ ...s, plate: id }))}
                  />
                  <span className="pl-3">kolor boku</span>
                  <ColorPick label="Widoczny bok" role="front" value={side.color} inherited={frontColor} onChange={(color) => setSide((s) => ({ ...s, color }))} />
                </>
              )}
            </div>
          )}
          <details>
            <DisclosureSummary className="text-sm text-akcent">Elementy szafki (zaawansowane)</DisclosureSummary>
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-center gap-x-3 gap-y-1 text-sm">
              {elements.map((e) => (
                <div key={e.key} className="contents">
                  <span>{e.label}</span>
                  <PlateSelect
                    label={`Element: ${e.label}`}
                    role={e.role}
                    value={own[e.key]}
                    inherit={`${source(e.role)}: ${materialName(plates, e.role, roles[e.role] ?? inherited[e.role])}`}
                    plates={plates.filter((p) => fitsPart(p, e.role) || p.id === own[e.key])}
                    disabled={frozenBack && e.key === BACK_KEY}
                    title={frozenBack && e.key === BACK_KEY ? FROZEN_BACK_HINT : undefined}
                    onChange={(id) => toggle(e.key, id)}
                  />
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-drewno-jasne">Wymiary elementów wynikają z wymiarów szafki.</p>
            <div className="mt-3">
              <EdgesEditor model={{ cabinet_type: cabinetType, parts }} edges={edges} setEdges={setEdges} defaultsHint="Domyślnie jak w słowniku szafek." />
            </div>
          </details>
          <div className="flex gap-2">
            <button type="submit" className={`${buttonClass} bg-akcent text-na-akcencie hover:brightness-110`}>Zapisz</button>
            <button type="button" onClick={onClose} className={`${buttonClass} border border-slad hover:bg-bez`}>Anuluj</button>
          </div>
        </form>
      </div>
    </div>
  )
}
