import { accessoriesGross, type DrawerAccessory, type VatOf } from '../drawers/cost'
import { isHung, type Appliance, type CabinetBack, type CabinetSpec, type CabinetType, type DrawerSlide, type DrawerSpec, type SectionSpec } from './model/cabinetModel'
import type { EdgeOverrides } from './model/edgeBanding'

export const CABINET_TYPES: { value: CabinetType; label: string }[] = [
  { value: 'lower', label: 'Dolna' },
  { value: 'upper', label: 'Górna' },
  { value: 'tall', label: 'Słupek' },
  { value: 'topper', label: 'Nadstawka' },
  { value: 'overhead', label: 'Pawlacz' },
  { value: 'dishwasher', label: 'Zmywarka' },
]

export const APPLIANCES: Record<Appliance, { label: string; height_mm: number; front: boolean }> = {
  oven: { label: 'Piekarnik', height_mm: 595, front: false },
  microwave: { label: 'Mikrofala', height_mm: 380, front: false },
  fridge: { label: 'Lodówka do zabudowy', height_mm: 1780, front: true },
}

export const CABINET_LABELS = ['Zlew', 'Zmywarka', 'AGD', 'Lodówka', 'Piekarnik', 'Mikrofala', 'Okapowa', 'Narożna', 'Cargo', 'Szuflady', 'Otwarta', 'Witryna', 'Fronty podnoszone', 'Końcowa']

export const typeLabel = (type: CabinetType) => CABINET_TYPES.find((t) => t.value === type)?.label ?? type

export type CabinetDrawer = { drawer_id: string; drawer_name: string; back_height_mm: number; wooden?: DrawerSlide; accessories: DrawerAccessory[] }
export type DoorItem = { kind: 'shelf'; shelf_count: number } | ({ kind: 'drawer' } & CabinetDrawer)

export type NicheSection = { kind: 'niche'; appliance: Appliance; niche_height_mm: number; has_front: boolean }
export type CabinetSection = ({ kind: 'drawer'; front_height_mm?: number } & CabinetDrawer) | { kind: 'door'; leaf_count: 1 | 2; items: DoorItem[] } | NicheSection

export type Cabinet = {
  id: string
  name: string
  cabinet_type: CabinetType
  width_mm: number
  depth_mm: number
  sink: boolean
  hanger_setback_mm?: number
  is_active: boolean
  listed: boolean
  sections: CabinetSection[]
  accessories: DrawerAccessory[]
  edge_banding?: EdgeOverrides
  labels?: string[]
  assembly_minutes?: number
  back?: CabinetBack
  max_slide_mm?: number
}

export const CABINET_WIDTH = { min: 150, max: 1200 }
export const CABINET_DEPTH = { min: 200, max: 800 }
export const DRAWER_FRONT_HEIGHT = { min: 60, max: 1200 }

export const effectiveCabinet = <C extends Pick<Cabinet, 'width_mm' | 'depth_mm' | 'back' | 'max_slide_mm'>>(c: C, item: { width_mm?: number | null; depth_mm?: number | null; back?: CabinetBack; slide_mm?: number | null }): C => ({
  ...c,
  width_mm: item.width_mm ?? c.width_mm,
  depth_mm: item.depth_mm ?? c.depth_mm,
  ...(item.back && { back: item.back }),
  ...(item.slide_mm != null && { max_slide_mm: item.slide_mm }),
})

export type NewDoorItem = { kind: 'shelf'; shelf_count: number } | { kind: 'drawer'; drawer_id: string }
export type NewSection = { kind: 'drawer'; drawer_id: string; front_height_mm?: number } | { kind: 'door'; leaf_count: 1 | 2; items: NewDoorItem[] } | NicheSection

export type NewCabinet = Pick<Cabinet, 'name' | 'cabinet_type' | 'width_mm' | 'depth_mm'> & {
  sections: NewSection[]
  accessories: { accessory_id: string; quantity: number }[]
  listed?: boolean
  edge_banding?: EdgeOverrides
  labels?: string[]
  assembly_minutes?: number
  sink?: boolean
  hanger_setback_mm?: number
}

const grosze = (items: Pick<DrawerAccessory, 'price' | 'quantity'>[]) =>
  items.reduce((sum, a) => sum + Math.round(a.price * 100) * a.quantity, 0)

export const cabinetDrawers = (sections: CabinetSection[]): CabinetDrawer[] =>
  sections.flatMap((s) => (s.kind === 'drawer' ? [s] : s.kind === 'door' ? s.items.flatMap((i) => (i.kind === 'drawer' ? [i] : [])) : []))

export function withDrawerAccessories(sections: CabinetSection[], lines: DrawerAccessory[]): CabinetSection[] {
  let first = true
  const take = () => {
    const accessories = first ? lines : []
    first = false
    return accessories
  }
  return sections.map((s): CabinetSection =>
    s.kind === 'drawer' ? { ...s, accessories: take() } : s.kind === 'door' ? { ...s, items: s.items.map((i) => (i.kind === 'drawer' ? { ...i, accessories: take() } : i)) } : s,
  )
}

export function cabinetAccessoriesCost(cabinet: Pick<Cabinet, 'accessories' | 'sections'>): number {
  const drawers = cabinetDrawers(cabinet.sections).reduce((sum, d) => sum + grosze(d.accessories), 0)
  return (grosze(cabinet.accessories) + drawers) / 100
}

export function cabinetAccessoriesGross(cabinet: Pick<Cabinet, 'accessories' | 'sections'>, vatOf: VatOf): number {
  return accessoriesGross([...cabinet.accessories, ...cabinetDrawers(cabinet.sections).flatMap((d) => d.accessories)], vatOf)
}

export type AccessoryLine = DrawerAccessory & { total: number }

function lines(items: DrawerAccessory[]): AccessoryLine[] {
  const byId = new Map<string, DrawerAccessory>()
  for (const a of items) {
    const seen = byId.get(a.accessory_id)
    byId.set(a.accessory_id, seen ? { ...seen, quantity: seen.quantity + a.quantity } : { ...a })
  }
  return [...byId.values()].map((a) => ({ ...a, total: grosze([a]) / 100 }))
}

export function accessoryBreakdown(cabinet: Pick<Cabinet, 'accessories' | 'sections'>) {
  const own = lines(cabinet.accessories)
  const drawers = lines(cabinetDrawers(cabinet.sections).flatMap((d) => d.accessories))
  const sum = (l: AccessoryLine[]) => Math.round(l.reduce((s, a) => s + a.total * 100, 0)) / 100
  return { own, drawers, ownTotal: sum(own), drawersTotal: sum(drawers) }
}

export function shelvesLabel(n: number): string {
  if (n === 0) return 'bez półek'
  if (n === 1) return '1 półka'
  const lastTwo = n % 100
  return n % 10 >= 2 && n % 10 <= 4 && (lastTwo < 12 || lastTwo > 14) ? `${n} półki` : `${n} półek`
}

function doorLabel(section: Extract<CabinetSection, { kind: 'door' }>): string {
  const inside = section.items.map((i) => (i.kind === 'shelf' ? shelvesLabel(i.shelf_count) : `${i.drawer_name} za drzwiami`)).join(', ')
  return `drzwi${section.leaf_count === 2 ? ' 2-skrz.' : ''} (${inside || shelvesLabel(0)})`
}

export function layoutSummary(sections: CabinetSection[]): string {
  const parts: string[] = []
  let i = 0
  while (i < sections.length) {
    const s = sections[i]
    if (s.kind === 'niche') {
      parts.push(`nisza: ${APPLIANCES[s.appliance].label.toLocaleLowerCase('pl')} ${s.niche_height_mm} mm${s.has_front ? ' z frontem' : ''}`)
      i++
      continue
    }
    if (s.kind === 'door') {
      parts.push(doorLabel(s))
      i++
      continue
    }
    let run = 1
    const same = (o: CabinetSection | undefined) => o?.kind === 'drawer' && o.drawer_id === s.drawer_id && o.front_height_mm === s.front_height_mm
    while (same(sections[i + run])) run++
    parts.push(`${run > 1 ? `${run}× ` : ''}${s.drawer_name}${s.front_height_mm == null ? '' : ` (front ${s.front_height_mm})`}`)
    i += run
  }
  return parts.join(', ')
}

export const woodenOf = (d: { kind?: 'box' | 'wooden'; slide?: DrawerSlide | null }): { wooden?: DrawerSlide } => (d.kind === 'wooden' && d.slide ? { wooden: d.slide } : {})

export const drawerSpec = (d: Pick<CabinetDrawer, 'back_height_mm' | 'wooden'>): DrawerSpec => ({ kind: 'drawer', back_height_mm: d.back_height_mm, ...(d.wooden && { wooden: d.wooden }) })

export const cabinetSpec = (c: Cabinet): CabinetSpec => ({
  cabinet_type: c.cabinet_type,
  width_mm: c.width_mm,
  depth_mm: c.depth_mm,
  sink: c.sink,
  ...(isHung(c.cabinet_type) && { hanger_setback_mm: c.hanger_setback_mm ?? 15 }),
  ...(c.back && c.back !== 'hdf' && { back: c.back }),
  ...(c.max_slide_mm != null && { max_slide_mm: c.max_slide_mm }),
  sections: c.sections.map(
    (s): SectionSpec =>
      s.kind === 'drawer'
        ? { ...drawerSpec(s), ...(s.front_height_mm != null && { front_height_mm: s.front_height_mm }) }
        : s.kind === 'niche'
          ? { kind: 'niche', appliance: s.appliance, height_mm: s.niche_height_mm, front: s.has_front }
          : {
            kind: 'door',
            leaf_count: s.leaf_count,
            items: s.items.map((i) => (i.kind === 'shelf' ? { kind: 'shelf', count: i.shelf_count } : drawerSpec(i))),
          },
  ),
})

export const DISHWASHER_FRONT_HINT = 'Front zmywarki — wymiar i płyta wynikają z projektu (płyta frontów).'
