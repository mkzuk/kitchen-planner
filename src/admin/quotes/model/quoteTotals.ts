import { accessoryBreakdown, cabinetDrawers, type AccessoryLine, type Cabinet } from '../../cabinets/cabinetLib'
import { BOARD, cutList, DRAWER_BOARD, HDF, type CutRow, type Part } from '../../cabinets/model/cabinetModel'
import { bandingMetres } from '../../cabinets/model/edgeBanding'
import type { ServiceUnit } from '../../services/api'
import { partKeys, partMaterial, roleOf, type MaterialRole, type ResolvedMaterials } from './materials'
import { cabinetModelFor } from './panelOverrides'

export type Heights = { lower_height_mm: number; upper_height_mm: number; plinth_height_mm?: number | null }
export type Priced = { price: number; vat_rate: number }
export type PlatePrice = Priced & { kind?: string; no_banding?: boolean }

export type VisibleSides = 'left' | 'right' | 'both'
export type QuoteCabinet = Cabinet & { item_height_mm?: number | null; materials?: ResolvedMaterials; visible_sides?: VisibleSides | null }

export const DEFAULT_TALL_HEIGHT_MM = 2100
export const DEFAULT_TOPPER_HEIGHT_MM = 360
export const DEFAULT_OVERHEAD_HEIGHT_MM = 400

export type CustomPanel = { plate_id: string; length_mm: number; width_mm: number; quantity: number; edges_length?: number; edges_width?: number; plate: Priced }
type ManualService = { quantity: number; price: number }
export type ServicePrices = { banding_price: number; pvc_price: number; cutting_price: number; vat_rate: number; thick_banding?: ManualService; gluing?: ManualService; worktop_joints?: ManualService }
export type PricedCustomCabinet = { cabinet: Pick<Cabinet, 'accessories' | 'sections'>; panels: CustomPanel[] }
export type GroupTotals = {
  cabinets: number
  cut_count: number
  plate_m2: number
  accessories_net: number
  plate_net: number
  banding_net: number
  cutting_net: number
  net: number
  plates: GroupPlate[]
}
export type GroupPlate = { plate_id: string; m2: number; net: number }
export type CustomPlateTotals = { plate_id: string; cut_count: number; plate_m2: number; net: number; gross: number }
export type MaterialLine = { role: MaterialRole; plate_id: string | null; cut_count: number; m2: number; net: number; gross: number; extra_count?: number }
export type ExtraServiceInput = { service_id: string; name: string; unit: ServiceUnit; quantity: number; price: number; vat_rate: number; note: string }
export type ExtraServiceLine = ExtraServiceInput & { net: number; gross: number }
export type ExtraPanel = { name: string; length_mm: number; width_mm: number; quantity: number; edges_length: number; edges_width: number; role: MaterialRole; plate_id: string | null }

export type QuoteTotalsInput = Heights & {
  cabinets: QuoteCabinet[]
  custom?: PricedCustomCabinet[]
  coefficient: number
  plate: Priced | null
  plates?: Record<string, PlatePrice>
  worktop: Priced | null
  worktop_m: number
  accessoryVat: (accessoryId: string) => number
  services?: ServicePrices
  extra_services?: ExtraServiceInput[]
  extra_panels?: ExtraPanel[]
  plinth?: { height_mm: number; plate: Priced | null }
  plate_waste_pct?: number
}

export type QuoteTotals = {
  cut_count: number
  plate_m2: number
  accessories_net: number
  drawer_accessories_net: number
  plate_net: number
  worktop_net: number
  banding_m: number
  banding_net: number
  banding_gross: number
  cutting_count: number
  cutting_net: number
  cutting_gross: number
  base_net: number
  accessories_gross: number
  plate_gross: number
  worktop_gross: number
  base_gross: number
  net: number
  gross: number
  custom_plates: CustomPlateTotals[]
  materials: MaterialLine[]
  thick_banding_net: number
  gluing_net: number
  worktop_joints_net: number
  plinth_length_m: number
  plinth_m2: number
  plinth_net: number
  plinth_gross: number
  extra_services: ExtraServiceLine[]
  extra_services_net: number
  extra_services_gross: number
  groups: { standard: GroupTotals; custom: GroupTotals }
}

const money = (value: number) => Math.round(value * 100) / 100
export const withWaste = (m2: number, wastePct = 0) => Math.round(m2 * (1 + wastePct / 100) * 100) / 100
const PROJECT_PLATE = 'project'

type MaterialPart = { part: Part; role: MaterialRole; plate_id: string | null }

export const SIDE_KEYS: Record<string, 'left' | 'right'> = { 'Bok#1': 'left', 'Bok#2': 'right' }
export const visibleSideKeys = (visible: VisibleSides | null | undefined) => Object.keys(SIDE_KEYS).filter((k) => isVisibleSide(k, visible))
const isVisibleSide = (key: string, visible: VisibleSides | null | undefined) => !!visible && !!SIDE_KEYS[key] && (visible === 'both' || visible === SIDE_KEYS[key])

export function partColors(parts: Part[], colors: Partial<Record<MaterialRole, string>>, visible?: VisibleSides | null, sideColor?: string): (string | undefined)[] {
  const keys = partKeys(parts)
  return parts.map((part, i) => {
    if (isVisibleSide(keys[i], visible)) return sideColor ?? colors.front
    if (part.role === 'drawer' || part.role === 'drawer_side') return undefined
    const role = roleOf(part)
    return role ? colors[role] : undefined
  })
}

// Fronts are cut from a plate only when they have a material; otherwise they are bought ready.
// A visible side is the carcass side made from the front material.
// Drawer bottoms and backs count as carcass until a drawer plate is chosen.
function materialParts(parts: Part[], materials: ResolvedMaterials, visible?: VisibleSides | null): MaterialPart[] {
  const keys = partKeys(parts)
  return parts.flatMap((part, i): MaterialPart[] => {
    if (isVisibleSide(keys[i], visible)) return [{ part, role: 'front', plate_id: materials.parts[keys[i]] ?? materials.front }]
    const own = roleOf(part)
    if (!own) return []
    const role = own === 'drawer' && !materials.drawer ? 'carcass' : own
    const plate_id = partMaterial(materials, part, keys[i])
    if (!part.cut && !(role === 'front' && plate_id)) return role === 'front' ? [{ part, role, plate_id }] : []
    return [{ part: { ...part, cut: true }, role, plate_id }]
  })
}

const legacyMaterials = (plate: Priced | null): ResolvedMaterials => ({ carcass: plate ? PROJECT_PLATE : null, back: null, front: null, parts: {} })
const partArea = (part: Part) => {
  const [row] = cutList([{ ...part, cut: true }])
  return (row.a * row.b) / 1_000_000
}

export function cabinetHeight(cabinet: Pick<QuoteCabinet, 'cabinet_type' | 'item_height_mm'>, heights: Heights): number {
  if (cabinet.cabinet_type === 'tall') return cabinet.item_height_mm ?? DEFAULT_TALL_HEIGHT_MM
  if (cabinet.cabinet_type === 'topper') return cabinet.item_height_mm ?? DEFAULT_TOPPER_HEIGHT_MM
  if (cabinet.cabinet_type === 'overhead') return cabinet.item_height_mm ?? DEFAULT_OVERHEAD_HEIGHT_MM
  if (cabinet.cabinet_type === 'dishwasher') return cabinet.item_height_mm ?? heights.lower_height_mm + (heights.plinth_height_mm ?? 0)
  return cabinet.item_height_mm ?? (cabinet.cabinet_type === 'upper' ? heights.upper_height_mm : heights.lower_height_mm)
}

export function quoteTotals(input: QuoteTotalsInput): QuoteTotals {
  const custom = input.custom ?? []
  const bought = (m2: number) => withWaste(m2, input.plate_waste_pct)
  let cutCount = 0
  let plateM2 = 0
  let accessoriesNet = 0
  let drawerAccessoriesNet = 0
  let accessoriesGross = 0
  const addAccessories = (cabinet: Pick<Cabinet, 'accessories' | 'sections'>) => {
    let sum = 0
    const drawerLines = cabinetDrawers(cabinet.sections).flatMap((d) => d.accessories)
    for (const [line, inDrawer] of [...cabinet.accessories.map((a) => [a, false] as const), ...drawerLines.map((a) => [a, true] as const)]) {
      const net = money(line.price * line.quantity)
      sum += net
      if (inDrawer) drawerAccessoriesNet += net
      accessoriesGross += net * (1 + input.accessoryVat(line.accessory_id) / 100)
    }
    accessoriesNet += sum
    return sum
  }
  let standardAccessories = 0
  let standardBanding = 0
  const prices: Record<string, PlatePrice> = { ...input.plates, ...(input.plate ? { [PROJECT_PLATE]: input.plate } : {}) }
  const lines = new Map<string, Omit<MaterialLine, 'net' | 'gross'>>()
  const toSize = (id: string | null) => !!id && !!prices[id]?.no_banding
  for (const cabinet of input.cabinets) {
    const model = cabinetModelFor(cabinet, cabinetHeight(cabinet, { ...input, plinth_height_mm: input.plinth?.height_mm }))
    const parts = materialParts(model.parts, cabinet.materials ?? legacyMaterials(input.plate), cabinet.visible_sides)
    const banded = parts.filter((p) => p.part.cut && !toSize(p.plate_id))
    standardBanding += bandingMetres({ ...model, parts: banded.map((p) => p.part) }, { ...cabinet.edge_banding, ...cabinet.materials?.edges })
    for (const { part, role, plate_id } of parts) {
      const priced = plate_id && prices[plate_id] ? plate_id : null
      const key = `${role}|${priced}`
      const line = lines.get(key) ?? { role, plate_id: priced, cut_count: 0, m2: 0 }
      line.cut_count += 1
      line.m2 += partArea(part)
      lines.set(key, line)
      if (part.cut && !toSize(plate_id)) cutCount += 1
      if (role === 'carcass') plateM2 += partArea(part)
    }
    standardAccessories += addAccessories(cabinet)
  }
  for (const p of input.extra_panels ?? []) {
    const priced = p.plate_id && prices[p.plate_id] ? p.plate_id : null
    const key = `${p.role}|${priced}`
    const line = lines.get(key) ?? { role: p.role, plate_id: priced, cut_count: 0, m2: 0 }
    const m2 = (p.length_mm * p.width_mm * p.quantity) / 1_000_000
    line.cut_count += p.quantity
    line.extra_count = (line.extra_count ?? 0) + p.quantity
    line.m2 += m2
    lines.set(key, line)
    if (p.role === 'carcass') plateM2 += m2
    if (toSize(p.plate_id)) continue
    cutCount += p.quantity
    standardBanding += ((p.edges_length * p.length_mm + p.edges_width * p.width_mm) * p.quantity) / 1000
  }
  const materialLines = [...lines.values()].map((l): MaterialLine => {
    const m2 = Math.round(l.m2 * 100) / 100
    const plate = l.plate_id ? prices[l.plate_id] : null
    const net = plate ? money((plate.no_banding ? m2 : bought(m2)) * plate.price) : 0
    return { ...l, m2, net, gross: plate ? money(net * (1 + plate.vat_rate / 100)) : 0 }
  })
  let customAccessories = 0
  let customBanding = 0
  const plates = new Map<string, { plate: Priced; m2: number; cut_count: number }>()
  for (const c of custom) {
    customAccessories += addAccessories(c.cabinet)
    for (const p of c.panels) {
      customBanding += (((p.edges_length ?? 0) * p.length_mm + (p.edges_width ?? 0) * p.width_mm) * p.quantity) / 1000
      const seen = plates.get(p.plate_id) ?? { plate: p.plate, m2: 0, cut_count: 0 }
      plates.set(p.plate_id, { ...seen, m2: seen.m2 + (p.length_mm * p.width_mm * p.quantity) / 1_000_000, cut_count: seen.cut_count + p.quantity })
    }
  }
  const customPlates = [...plates].map(([plate_id, { plate, m2, cut_count }]) => {
    const area = Math.round(m2 * 100) / 100
    const net = money(bought(area) * plate.price)
    return { plate_id, cut_count, plate_m2: area, net, gross: money(net * (1 + plate.vat_rate / 100)) }
  })
  const customPlateNet = money(customPlates.reduce((s, p) => s + p.net, 0))
  const plateArea = Math.round(plateM2 * 100) / 100
  const standardPlateNet = money(materialLines.reduce((s, l) => s + l.net, 0))
  const plateNet = money(standardPlateNet + customPlateNet)
  const worktopNet = input.worktop ? money(input.worktop_m * input.worktop.price) : 0
  const services = input.services ?? { banding_price: 0, pvc_price: 0, cutting_price: 0, vat_rate: 0 }
  const bandingRate = services.banding_price + services.pvc_price
  const customCuts = customPlates.reduce((s, p) => s + p.cut_count, 0)
  const standardBandingNet = money(standardBanding * bandingRate)
  const customBandingNet = money(customBanding * bandingRate)
  const standardCuttingNet = money(cutCount * services.cutting_price)
  const customCuttingNet = money(customCuts * services.cutting_price)
  const bandingNet = money(standardBandingNet + customBandingNet)
  const cuttingNet = money(standardCuttingNet + customCuttingNet)
  const servicesVat = 1 + services.vat_rate / 100
  const manual = (m?: ManualService) => (m ? money(m.quantity * m.price) : 0)
  const thickBandingNet = manual(services.thick_banding)
  const gluingNet = manual(services.gluing)
  const jointsNet = manual(services.worktop_joints)
  const plinthLength = input.cabinets.reduce((s, c) => s + (c.cabinet_type === 'lower' || c.cabinet_type === 'tall' ? c.width_mm : 0), 0) / 1000
  const plinthM2 = input.plinth ? Math.round(plinthLength * input.plinth.height_mm / 10) / 100 : 0
  const plinthNet = input.plinth?.plate ? money(bought(plinthM2) * input.plinth.plate.price) : 0
  const plinthGross = money(plinthNet * (1 + (input.plinth?.plate?.vat_rate ?? 0) / 100))
  const extraLines = (input.extra_services ?? []).map((s): ExtraServiceLine => {
    const net = money(s.quantity * s.price)
    return { ...s, net, gross: money(net * (1 + s.vat_rate / 100)) }
  })
  const extrasNet = money(extraLines.reduce((s, l) => s + l.net, 0))
  const extrasGross = extraLines.reduce((s, l) => s + l.net * (1 + l.vat_rate / 100), 0)
  const baseNet = money(accessoriesNet + plateNet + worktopNet + bandingNet + cuttingNet + thickBandingNet + gluingNet + jointsNet + plinthNet + extrasNet)
  const plateGross = materialLines.reduce((s, l) => s + (l.plate_id ? l.net * (1 + prices[l.plate_id].vat_rate / 100) : 0), 0) + customPlates.reduce((s, p) => s + p.net * (1 + plates.get(p.plate_id)!.plate.vat_rate / 100), 0)
  const worktopGross = worktopNet * (1 + (input.worktop?.vat_rate ?? 0) / 100)
  const baseGross = accessoriesGross + plateGross + worktopGross + (bandingNet + cuttingNet + thickBandingNet + gluingNet + jointsNet) * servicesVat + plinthGross + extrasGross
  const standardPlates = [...materialLines.reduce((acc, l) => {
    if (!l.plate_id || !prices[l.plate_id]) return acc
    const seen = acc.get(l.plate_id) ?? { plate_id: l.plate_id, m2: 0, net: 0 }
    return acc.set(l.plate_id, { plate_id: l.plate_id, m2: Math.round((seen.m2 + l.m2) * 100) / 100, net: money(seen.net + l.net) })
  }, new Map<string, GroupPlate>()).values()]
  const group = (cabinets: number, cut_count: number, plates: GroupPlate[], accessories: number, plate: number, banding: number, cutting: number, other = 0): GroupTotals => ({
    cabinets,
    cut_count,
    plate_m2: Math.round(plates.reduce((s, p) => s + p.m2, 0) * 100) / 100,
    plates,
    accessories_net: money(accessories),
    plate_net: plate,
    banding_net: banding,
    cutting_net: cutting,
    net: money(accessories + plate + banding + cutting + other),
  })
  return {
    cut_count: cutCount,
    plate_m2: plateArea,
    accessories_net: money(accessoriesNet),
    drawer_accessories_net: money(drawerAccessoriesNet),
    plate_net: plateNet,
    worktop_net: worktopNet,
    banding_m: Math.round((standardBanding + customBanding) * 100) / 100,
    banding_net: bandingNet,
    banding_gross: money(bandingNet * servicesVat),
    cutting_count: cutCount + customCuts,
    cutting_net: cuttingNet,
    cutting_gross: money(cuttingNet * servicesVat),
    base_net: baseNet,
    accessories_gross: money(accessoriesGross),
    plate_gross: money(plateGross),
    worktop_gross: money(worktopGross),
    base_gross: money(baseGross),
    net: money(baseNet * input.coefficient),
    gross: money(baseGross * input.coefficient),
    custom_plates: customPlates,
    materials: materialLines,
    thick_banding_net: thickBandingNet,
    gluing_net: gluingNet,
    worktop_joints_net: jointsNet,
    plinth_length_m: Math.round(plinthLength * 1000) / 1000,
    plinth_m2: plinthM2,
    plinth_net: plinthNet,
    plinth_gross: plinthGross,
    extra_services: extraLines,
    extra_services_net: extrasNet,
    extra_services_gross: money(extrasGross),
    groups: {
      standard: group(input.cabinets.length, cutCount, standardPlates, standardAccessories, standardPlateNet, standardBandingNet, standardCuttingNet, plinthNet),
      custom: group(
        custom.length,
        customCuts,
        customPlates.map((p) => ({ plate_id: p.plate_id, m2: p.plate_m2, net: p.net })),
        customAccessories,
        customPlateNet,
        customBandingNet,
        customCuttingNet,
      ),
    },
  }
}

export type QuoteAccessoryLine = Omit<AccessoryLine, 'total'> & { drawer: boolean; net: number; gross: number; cabinets: string[] }

export function quoteAccessories(cabinets: Cabinet[], accessoryVat: (accessoryId: string) => number, labels: string[] = []): QuoteAccessoryLine[] {
  const merged = new Map<string, QuoteAccessoryLine>()
  const add = (lines: AccessoryLine[], drawer: boolean, label: string | undefined) => {
    for (const { total, ...line } of lines) {
      const key = `${drawer}:${line.accessory_id}`
      const seen = merged.get(key)
      const next = seen ? { ...seen, quantity: seen.quantity + line.quantity, net: money(seen.net + total) } : { ...line, drawer, net: total, gross: 0, cabinets: [] }
      merged.set(key, label === undefined || next.cabinets.includes(label) ? next : { ...next, cabinets: [...next.cabinets, label] })
    }
  }
  cabinets.forEach((cabinet, i) => {
    const { own, drawers } = accessoryBreakdown(cabinet)
    add(own, false, labels[i])
    add(drawers, true, labels[i])
  })
  return [...merged.values()]
    .map((l) => ({ ...l, gross: money(l.net * (1 + accessoryVat(l.accessory_id) / 100)) }))
    .sort((a, b) => Number(a.drawer) - Number(b.drawer) || a.name.localeCompare(b.name, 'pl'))
}

export function pruneAccessoryPrices(prices: Record<string, number>, usedIds: Iterable<string>): Record<string, number> {
  const used = new Set(usedIds)
  return Object.fromEntries(Object.entries(prices).filter(([id]) => used.has(id)))
}

export type QuotePanelLine = Omit<CutRow, 'thickness'> & {
  thickness: number | null
  m2: number
  plate: boolean
  plate_id?: string | null
  cabinets: (number | string)[]
  net: number | null
  gross: number | null
}

export function quotePanels(cabinets: { number: number; cabinet: QuoteCabinet }[], heights: Heights, plate: Priced | null, plates: Record<string, PlatePrice> = {}): QuotePanelLine[] {
  const prices: Record<string, PlatePrice> = { ...plates, ...(plate ? { [PROJECT_PLATE]: plate } : {}) }
  const merged = new Map<string, QuotePanelLine>()
  for (const { number, cabinet } of cabinets) {
    const model = cabinetModelFor(cabinet, cabinetHeight(cabinet, heights))
    for (const { part, plate_id } of materialParts(model.parts, cabinet.materials ?? legacyMaterials(plate), cabinet.visible_sides)) {
      if (!part.cut || (plate_id && prices[plate_id]?.no_banding)) continue
      const [row] = cutList([part])
      const priced = plate_id && prices[plate_id] ? plate_id : null
      const key = `${row.name}|${row.a}|${row.b}|${row.thickness}|${priced}`
      const seen = merged.get(key)
      if (seen) {
        seen.quantity += 1
        if (!seen.cabinets.includes(number)) seen.cabinets.push(number)
      } else merged.set(key, { ...row, m2: 0, plate: !!priced, plate_id: priced === PROJECT_PLATE ? null : priced, cabinets: [number], net: null, gross: null })
    }
  }
  return [...merged.entries()]
    .map(([key, l]) => {
      const m2 = (l.a * l.b * l.quantity) / 1_000_000
      const price = l.plate ? prices[key.slice(key.lastIndexOf('|') + 1)] : null
      const net = price ? money(m2 * price.price) : null
      return { ...l, m2, net, gross: net === null ? null : money(net * (1 + price!.vat_rate / 100)) }
    })
    .sort((x, y) => Number(y.plate) - Number(x.plate) || x.name.localeCompare(y.name, 'pl') || y.a - x.a || y.b - x.b)
}

const extraThickness = (p: ExtraPanel, plate: PlatePrice | undefined) => (plate?.kind === 'hdf' ? HDF : p.role === 'drawer' ? DRAWER_BOARD : BOARD)

export function extraPanelLines(panels: ExtraPanel[], plates: Record<string, PlatePrice>): QuotePanelLine[] {
  const merged = new Map<string, QuotePanelLine>()
  for (const p of panels) {
    const plate = p.plate_id ? plates[p.plate_id] : undefined
    if (plate?.no_banding) continue
    const a = Math.max(p.length_mm, p.width_mm)
    const b = Math.min(p.length_mm, p.width_mm)
    const thickness = extraThickness(p, plate)
    const plate_id = plate ? p.plate_id : null
    const key = `${p.name}|${a}|${b}|${thickness}|${plate_id}`
    const seen = merged.get(key)
    if (seen) seen.quantity += p.quantity
    else merged.set(key, { name: p.name, a, b, thickness, quantity: p.quantity, m2: 0, plate: !!plate, plate_id, cabinets: [], net: null, gross: null })
  }
  return [...merged.values()].map((l) => {
    const m2 = (l.a * l.b * l.quantity) / 1_000_000
    const price = l.plate_id ? plates[l.plate_id] : null
    const net = price ? money(m2 * price.price) : null
    return { ...l, m2, net, gross: net === null ? null : money(net * (1 + price!.vat_rate / 100)) }
  })
}

export function customPanelLines(custom: { label: string; panels: (CustomPanel & { plate_name: string })[] }[]): QuotePanelLine[] {
  const merged = new Map<string, QuotePanelLine & { price: Priced }>()
  for (const { label, panels } of custom) {
    for (const p of panels) {
      const a = Math.max(p.length_mm, p.width_mm)
      const b = Math.min(p.length_mm, p.width_mm)
      const key = `${p.plate_id}|${a}|${b}`
      const seen = merged.get(key)
      if (seen) {
        seen.quantity += p.quantity
        if (!seen.cabinets.includes(label)) seen.cabinets.push(label)
      } else merged.set(key, { name: `Formatka · ${p.plate_name}`, a, b, thickness: null, quantity: p.quantity, m2: 0, plate: true, cabinets: [label], net: null, gross: null, price: p.plate })
    }
  }
  return [...merged.values()].map(({ price, ...l }) => {
    const m2 = (l.a * l.b * l.quantity) / 1_000_000
    const net = money(m2 * price.price)
    return { ...l, m2, net, gross: money(net * (1 + price.vat_rate / 100)) }
  })
}

export type ClientPrice = { discount_net: number; discount_gross: number; commission_net: number; commission_gross: number; net: number; gross: number }

export function clientPrice(totals: Pick<QuoteTotals, 'net' | 'gross'>, discountPct: number, commissionPct = 0): ClientPrice {
  const netAfter = money(totals.net * (1 - discountPct / 100))
  const grossAfter = money(totals.gross * (1 - discountPct / 100))
  const commission_net = money(netAfter * (commissionPct / 100))
  const commission_gross = money(grossAfter * (commissionPct / 100))
  return {
    discount_net: money(totals.net - netAfter),
    discount_gross: money(totals.gross - grossAfter),
    commission_net,
    commission_gross,
    net: money(netAfter + commission_net),
    gross: money(grossAfter + commission_gross),
  }
}

export type SharePercentages = { factory_discount_pct: number; installation_pct: number; customer_service_pct: number }
export type PriceShares = { factory_net: number; factory_gross: number; installation_net: number; installation_gross: number; customer_service_net: number; customer_service_gross: number }

