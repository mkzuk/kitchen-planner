export type CabinetType = 'upper' | 'lower' | 'tall' | 'topper' | 'overhead' | 'dishwasher'

export type DrawerSlide = 'tandem' | 'movento' | 'ball' | 'roller'
// A wooden drawer keeps its front size class in back_height_mm: 84 low, 199 high.
export type DrawerSpec = { kind: 'drawer'; back_height_mm: number; wooden?: DrawerSlide }
export type DoorItemSpec = { kind: 'shelf'; count: number } | DrawerSpec

export type Appliance = 'oven' | 'microwave' | 'fridge'
export type NicheSpec = { kind: 'niche'; appliance: Appliance; height_mm: number; front: boolean }
export type DrawerSectionSpec = DrawerSpec & { front_height_mm?: number }
export type SectionSpec = DrawerSectionSpec | { kind: 'door'; leaf_count: 1 | 2; items: DoorItemSpec[] } | NicheSpec

export type CabinetBack = 'hdf' | 'overlay' | 'inset'
export type CabinetSpec = { cabinet_type: CabinetType; width_mm: number; depth_mm: number; sink?: boolean; hanger_setback_mm?: number; back?: CabinetBack; max_slide_mm?: number; sections: SectionSpec[] }

export type PartRole = 'carcass' | 'back' | 'front' | 'shelf' | 'drawer' | 'drawer_side'

export type Part = {
  name: string
  role: PartRole
  size: [number, number, number]
  origin: [number, number, number]
  cut: boolean
  cutSize?: [number, number, number]
  key?: string
}

export type Zone = { kind: SectionSpec['kind']; y0: number; height: number }
export type Warning = 'doors_too_small' | 'drawers_too_small' | 'interior_too_full' | 'niches_too_tall' | 'too_shallow_for_drawers'
export type CabinetModel = { cabinet_type: CabinetType; height_mm: number; parts: Part[]; zones: Zone[]; warnings: Warning[]; slide_mm?: number }

export const PREVIEW_HEIGHT_MM: Record<CabinetType, number> = { lower: 720, upper: 720, tall: 2100, topper: 360, overhead: 400, dishwasher: 720 }
// Upper and overhead cabinets hang on the wall: back in a groove, full top panel.
export const isHung = (type: CabinetType) => type === 'upper' || type === 'overhead'

export const BOARD = 18
export const PLATE_MIN_THICKNESS = 16
export const DRAWER_BOARD = 16
export const HDF = 3
const GAP = 4
const MIN_DOOR = 200
const LOW_DRAWER_MAX_BACK = 100
export const SLIDE_LENGTHS = [600, 550, 500, 450, 400, 350, 300]
const SLIDE_CLEARANCE = 10
const SLIDE_TO_BOTTOM = 24
const RAIL_DEPTH = 100
const SINK_RAIL_DEPTH = 80
const SIDE_METAL = 13
const DRAWER_BOX_CLEARANCE = 40
const WOODEN_FRONT_MARGIN = 40
const WOODEN_SIDE_DROP = 12
const UNDERMOUNT_CLEARANCE: Partial<Record<DrawerSlide, number>> = { tandem: 13, movento: 10 }
const SIDE_MOUNT_CLEARANCE = 26

export const drawerFrontHeight = (backHeightMm: number) => (backHeightMm <= LOW_DRAWER_MAX_BACK ? 140 : 280)
const drawerMinHeight = (backHeightMm: number) => backHeightMm + DRAWER_BOX_CLEARANCE
const WOODEN_MIN_ZONE = 120
const sectionMinHeight = (s: DrawerSectionSpec) => (s.wooden ? WOODEN_MIN_ZONE : drawerMinHeight(s.back_height_mm))
const drawerZoneHeight = (s: DrawerSectionSpec) => (s.front_height_mm == null ? drawerFrontHeight(s.back_height_mm) : s.front_height_mm + GAP)

// A niche keeps its clear height between two boards: fixed shelves, or the carcass top and bottom.
const nicheHeight = (s: NicheSpec) => s.height_mm + 2 * BOARD

const rearOf = (spec: CabinetSpec) => (spec.back === 'inset' ? BOARD : 0)

const slideFor = (spec: CabinetSpec) => SLIDE_LENGTHS.find((length) => length + SLIDE_CLEARANCE <= spec.depth_mm - rearOf(spec) && length <= (spec.max_slide_mm ?? length))
export const longestSlide = (spec: CabinetSpec) => slideFor({ ...spec, max_slide_mm: undefined })
const hasDrawer = (sections: SectionSpec[]) => sections.some((s) => s.kind === 'drawer' || (s.kind === 'door' && s.items.some((i) => i.kind === 'drawer')))

function layoutZones(sections: SectionSpec[], cabinetHeight: number): { zones: Zone[]; warnings: Warning[] } {
  const drawers = sections.filter((s) => s.kind === 'drawer')
  const doors = sections.filter((s) => s.kind === 'door').length
  const nominal = drawers.reduce((sum, s) => sum + drawerZoneHeight(s), 0)
  const minimum = drawers.reduce((sum, s) => sum + sectionMinHeight(s), 0)
  const warnings: Warning[] = []
  const niches = sections.reduce((sum, s) => sum + (s.kind === 'niche' ? nicheHeight(s) : 0), 0)
  const nicheScale = niches > cabinetHeight ? cabinetHeight / niches : 1
  if (nicheScale < 1) warnings.push('niches_too_tall')
  const height = Math.max(0, cabinetHeight - niches)
  let doorHeight = 0
  if (doors > 0) {
    doorHeight = (height - nominal) / doors
    if (doorHeight < MIN_DOOR) {
      warnings.push('doors_too_small')
      doorHeight = Math.max(0, Math.min(MIN_DOOR, (height - minimum) / doors))
    }
  }
  const drawerScale = nominal ? (height - doorHeight * doors) / nominal : 1
  if (drawers.some((s) => drawerZoneHeight(s) * drawerScale < sectionMinHeight(s) - 0.001)) warnings.push('drawers_too_small')
  let top = cabinetHeight
  const zones = sections.map((s) => {
    const h = s.kind === 'door' ? doorHeight : s.kind === 'niche' ? nicheHeight(s) * nicheScale : drawerZoneHeight(s) * drawerScale
    top -= h
    return { kind: s.kind, y0: top, height: h }
  })
  return { zones, warnings }
}

function carcass(spec: CabinetSpec, H: number): Part[] {
  const W = spec.width_mm
  const D = spec.depth_mm
  const rear = rearOf(spec)
  const inner = W - 2 * BOARD
  const panel = (name: string, size: Part['size'], origin: Part['origin']): Part => ({ name, role: 'carcass', size, origin, cut: true })
  const hung = isHung(spec.cabinet_type)
  const setback = Math.max(spec.hanger_setback_mm ?? 15, rear)
  const bottom = hung ? setback : rear
  const parts = [panel('Bok', [BOARD, H, D], [0, 0, 0]), panel('Bok', [BOARD, H, D], [W - BOARD, 0, 0]), panel('Wieniec dolny', [inner, BOARD, D - bottom], [BOARD, 0, bottom])]
  if (hung) {
    parts.push(panel('Wieniec górny', [inner, BOARD, D - setback], [BOARD, H - BOARD, setback]))
  } else if (spec.cabinet_type === 'tall') parts.push(panel('Wieniec górny', [inner, BOARD, D - rear], [BOARD, H - BOARD, rear]))
  else if (spec.cabinet_type === 'topper') parts.push(panel('Szpros', [inner, BOARD, RAIL_DEPTH], [BOARD, H - BOARD, D - RAIL_DEPTH]))
  else if (spec.sink) parts.push(panel('Szpros pod zlew', [inner, BOARD, SINK_RAIL_DEPTH], [BOARD, H - BOARD, D - SINK_RAIL_DEPTH]))
  else {
    parts.push(panel('Szpros', [inner, BOARD, RAIL_DEPTH], [BOARD, H - BOARD, rear]))
    parts.push(panel('Szpros', [inner, BOARD, RAIL_DEPTH], [BOARD, H - BOARD, D - RAIL_DEPTH]))
  }
  const back = (size: Part['size'], origin: Part['origin']): Part => ({ name: 'Plecy', role: 'back', size, origin, cut: true })
  if (spec.back === 'overlay') parts.push(back([W, H, BOARD], [0, 0, -BOARD]))
  else if (spec.back === 'inset') parts.push(back([inner, H, BOARD], [BOARD, 0, 0]))
  else parts.push(hung ? back([W - 18, H - 12, HDF], [9, 6, -HDF]) : back([W - 5, H - 5, HDF], [2.5, 2.5, -HDF]))
  return parts
}

function fronts(section: SectionSpec, zone: Zone, W: number, D: number): Part[] {
  const height = Math.max(0, zone.height - GAP)
  const y = zone.y0 + GAP / 2
  if (section.kind === 'niche') {
    return section.front ? [{ name: 'Drzwi', role: 'front', size: [W - GAP, height, BOARD], origin: [GAP / 2, y, D], cut: false }] : []
  }
  if (section.kind === 'drawer') {
    return [{ name: 'Front szuflady', role: 'front', size: [W - GAP, height, BOARD], origin: [GAP / 2, y, D], cut: false }]
  }
  const leafWidth = (W - GAP * section.leaf_count) / section.leaf_count
  return Array.from({ length: section.leaf_count }, (_, i) => ({
    name: 'Drzwi',
    role: 'front' as const,
    size: [leafWidth, height, BOARD] as Part['size'],
    origin: [GAP / 2 + i * (leafWidth + GAP), y, D] as Part['origin'],
    cut: false,
  }))
}

function drawerBox(spec: CabinetSpec, bottom: number, top: number, backHeight: number): Part[] {
  const W = spec.width_mm
  const D = spec.depth_mm
  const space = Math.max(0, top - bottom)
  const depth = (slideFor(spec) ?? SLIDE_LENGTHS[SLIDE_LENGTHS.length - 1]) - SLIDE_TO_BOTTOM
  const z = D - depth
  const boxBottom = bottom + Math.min(15, space / 4)
  const visibleBack = Math.max(0, Math.min(backHeight, top - boxBottom - DRAWER_BOARD))
  const sideHeight = Math.max(0, Math.min(backHeight + DRAWER_BOARD + 20, space - 20))
  const bottomWidth = W - 111
  const sideX = (W - bottomWidth) / 2 - SIDE_METAL
  return [
    { name: 'Dno szuflady', role: 'drawer', size: [bottomWidth, DRAWER_BOARD, depth], origin: [(W - bottomWidth) / 2, boxBottom, z], cut: true },
    {
      name: 'Plecy szuflady',
      role: 'drawer',
      size: [W - 123, visibleBack, DRAWER_BOARD],
      origin: [(W - (W - 123)) / 2, boxBottom + DRAWER_BOARD, z],
      cut: true,
      ...(visibleBack < backHeight && { cutSize: [W - 123, backHeight, DRAWER_BOARD] as Part['size'] }),
    },
    { name: 'Bok szuflady', role: 'drawer_side', size: [SIDE_METAL, sideHeight, depth], origin: [sideX, boxBottom, z], cut: false },
    { name: 'Bok szuflady', role: 'drawer_side', size: [SIDE_METAL, sideHeight, depth], origin: [W - sideX - SIDE_METAL, boxBottom, z], cut: false },
  ]
}

function woodenBox(spec: CabinetSpec, frontBottom: number, frontHeight: number, slide: DrawerSlide): Part[] {
  const D = spec.depth_mm
  const length = slideFor(spec) ?? SLIDE_LENGTHS[SLIDE_LENGTHS.length - 1]
  const undermount = UNDERMOUNT_CLEARANCE[slide]
  const clearance = undermount ?? SIDE_MOUNT_CLEARANCE
  const width = Math.max(0, spec.width_mm - 2 * BOARD - clearance - 2 * BOARD)
  const sideX = BOARD + clearance / 2
  const x = sideX + BOARD
  const sideHeight = Math.max(0, frontHeight - 2 * WOODEN_FRONT_MARGIN)
  const sideLength = undermount ? length - SLIDE_CLEARANCE : length
  const y = frontBottom + Math.min(WOODEN_FRONT_MARGIN, frontHeight / 2)
  const z = D - sideLength
  const lift = undermount ? Math.min(WOODEN_SIDE_DROP + BOARD, sideHeight) : 0
  const panel = (name: string, size: Part['size'], origin: Part['origin']): Part => ({ name, role: 'drawer', size, origin, cut: true })
  return [
    panel('Bok skrzynki', [BOARD, sideHeight, sideLength], [sideX, y, z]),
    panel('Bok skrzynki', [BOARD, sideHeight, sideLength], [x + width, y, z]),
    panel('Przód skrzynki', [width, sideHeight - lift, BOARD], [x, y + lift, D - BOARD]),
    panel('Tył skrzynki', [width, sideHeight - lift, BOARD], [x, y + lift, z]),
    undermount
      ? panel('Dno skrzynki', [width, BOARD, sideLength], [x, y + Math.max(0, lift - BOARD), z])
      : panel('Dno skrzynki', [width, BOARD, sideLength - 2 * BOARD], [x, y, z + BOARD]),
  ]
}

function doorInterior(items: DoorItemSpec[], bottom: number, top: number, spec: CabinetSpec): { parts: Part[]; overfull: boolean } {
  const W = spec.width_mm
  const rear = rearOf(spec)
  const shelfDepth = spec.depth_mm - rear - (isHung(spec.cabinet_type) ? 25 : 10)
  type Unit = { kind: 'shelf'; height: number } | (DrawerSpec & { height: number })
  const units = items.flatMap((item): Unit[] =>
    item.kind === 'shelf'
      ? Array.from({ length: item.count }, () => ({ kind: 'shelf', height: BOARD }))
      : [{ ...item, height: drawerMinHeight(item.back_height_mm) }],
  )
  const space = Math.max(0, top - bottom)
  const fixed = units.reduce((sum, u) => sum + u.height, 0)
  const overfull = fixed > space
  const squeeze = overfull ? space / fixed : 1
  const gap = overfull ? 0 : (space - fixed) / (units.length + 1)
  const parts: Part[] = []
  let y = top
  for (const unit of units) {
    y -= gap
    const height = unit.height * squeeze
    if (unit.kind === 'shelf') {
      parts.push({ name: 'Półka', role: 'shelf', size: [W - 2 * BOARD, height, shelfDepth], origin: [BOARD, y - height, rear], cut: true, ...(squeeze < 1 && { cutSize: [W - 2 * BOARD, BOARD, shelfDepth] as Part['size'] }) })
    } else if (unit.wooden) parts.push(...woodenBox(spec, y - height, height, unit.wooden))
    else parts.push(...drawerBox(spec, y - height, y, unit.back_height_mm))
    y -= height
  }
  return { parts, overfull }
}

function nicheShelves(zone: Zone, spec: CabinetSpec, below: boolean, above: boolean): Part[] {
  const board = Math.min(BOARD, zone.height / 2)
  const rear = rearOf(spec)
  const shelf = (y: number): Part => ({ name: 'Półka stała', role: 'carcass', size: [spec.width_mm - 2 * BOARD, board, spec.depth_mm - rear], origin: [BOARD, y, rear], cut: true })
  return [...(below ? [shelf(zone.y0)] : []), ...(above ? [shelf(zone.y0 + zone.height - board)] : [])]
}

function interior(section: SectionSpec, zone: Zone, spec: CabinetSpec, H: number): { parts: Part[]; overfull: boolean } {
  const bottom = Math.max(zone.y0, BOARD)
  const top = Math.min(zone.y0 + zone.height, H - BOARD)
  if (section.kind === 'niche') return { parts: [], overfull: false }
  if (section.kind === 'door') return doorInterior(section.items, bottom, top, spec)
  if (section.wooden) return { parts: woodenBox(spec, zone.y0 + GAP / 2, Math.max(0, zone.height - GAP), section.wooden), overfull: false }
  return { parts: drawerBox(spec, bottom, top, section.back_height_mm), overfull: false }
}

export function buildCabinetModel(spec: CabinetSpec, height_mm = PREVIEW_HEIGHT_MM[spec.cabinet_type]): CabinetModel {
  if (spec.cabinet_type === 'dishwasher') {
    const front: Part = { name: 'Front', role: 'front', size: [spec.width_mm - GAP, height_mm - GAP, BOARD], origin: [GAP / 2, GAP / 2, spec.depth_mm], cut: false }
    return { cabinet_type: spec.cabinet_type, height_mm, parts: [front], zones: [{ kind: 'door', y0: 0, height: height_mm }], warnings: [] }
  }
  const { zones, warnings } = layoutZones(spec.sections, height_mm)
  const parts = [...carcass(spec, height_mm)]
  let overfull = false
  spec.sections.forEach((section, i) => {
    const inside = interior(section, zones[i], spec, height_mm)
    overfull ||= inside.overfull
    parts.push(...inside.parts)
    if (section.kind === 'niche') parts.push(...nicheShelves(zones[i], spec, i < spec.sections.length - 1, i > 0))
    parts.push(...fronts(section, zones[i], spec.width_mm, spec.depth_mm))
  })
  if (overfull) warnings.push('interior_too_full')
  const slide = hasDrawer(spec.sections) ? slideFor(spec) : undefined
  if (hasDrawer(spec.sections) && !slide) warnings.push('too_shallow_for_drawers')
  return { cabinet_type: spec.cabinet_type, height_mm, parts, zones, warnings, ...(slide && { slide_mm: slide }) }
}

export type CutRow = { name: string; a: number; b: number; thickness: number; quantity: number }

export function cutList(parts: Part[]): CutRow[] {
  const rows = new Map<string, CutRow>()
  for (const part of parts.filter((p) => p.cut)) {
    const [thickness, b, a] = [...(part.cutSize ?? part.size)].map((v) => Math.round(v * 10) / 10).sort((x, y) => x - y)
    const key = `${part.name}|${a}|${b}|${thickness}`
    const row = rows.get(key)
    if (row) row.quantity += 1
    else rows.set(key, { name: part.name, a, b, thickness, quantity: 1 })
  }
  return [...rows.values()]
}
