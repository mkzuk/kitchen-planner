import { useEffect, useState } from 'react'
import { listAccessories, type Accessory } from '../accessories/api'
import { listCabinets } from '../cabinets/api'
import { effectiveCabinet, withDrawerAccessories, woodenOf, type Cabinet, type CabinetSection } from '../cabinets/cabinetLib'
import type { CabinetType } from '../cabinets/model/cabinetModel'
import { accessoryVatOf as vatByAccessory, type DrawerAccessory } from '../drawers/cost'
import { listPrices, priceOn, type PriceEntry } from '../dictionary/prices'
import { listDrawers, type Drawer } from '../drawers/api'
import { listOfferFronts, type OfferFrontItem } from '../offerFronts/api'
import { listServices, UNIT_LABELS, type Service } from '../services/api'
import type { PreviewPanel } from '../cabinets/preview/CabinetPreview'
import { frontAreas, frontOffer, type FrontOffer } from './model/frontOffer'
import { listPlateCategories, type PlateCategory } from '../plates/api'
import { listWorktopCategories, type WorktopCategory } from '../worktops/api'
import type { CustomCabinet, ExtraAccessory, FrozenPrices, Quote, QuoteFields, QuoteItem, QuotePanel, QuoteService } from './api'
import {
  customPanelLines,
  extraPanelLines,
  type ExtraPanel,
  type ExtraServiceInput,
  quoteAccessories,
  quotePanels,
  quoteTotals,
  type PlatePrice,
  type PricedCustomCabinet,
  type QuoteAccessoryLine,
  type QuoteCabinet,
  type QuotePanelLine,
  type QuoteTotals,
  type QuoteTotalsInput,
} from './model/quoteTotals'
import { cabinetBack, projectRole, resolveMaterials, type GroupEntry, type ItemMaterials, type ResolvedMaterials } from './model/materials'
import type { Layer } from './model/room'

export type QuoteRefs = {
  cabinets: Cabinet[]
  drawers: Drawer[]
  accessories: Accessory[]
  plates: PlateCategory[]
  worktops: WorktopCategory[]
  offerFronts?: OfferFrontItem[]
  services?: Service[]
  prices: { accessories: PriceEntry[]; plates: PriceEntry[]; worktops: PriceEntry[]; offer_fronts?: PriceEntry[]; services?: PriceEntry[] }
}

export function useQuoteRefs(): { refs: QuoteRefs | null; error: boolean; addCabinet: (c: Cabinet) => void } {
  const [refs, setRefs] = useState<QuoteRefs | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    Promise.all([
      listCabinets(),
      listDrawers(),
      listAccessories(),
      listPlateCategories(),
      listWorktopCategories(),
      listPrices('accessories'),
      listPrices('plates'),
      listPrices('worktops'),
      listOfferFronts().catch(() => []),
      listPrices('offer_fronts').catch(() => []),
      listServices().catch(() => []),
      listPrices('services').catch(() => []),
    ]).then(
      ([cabinets, drawers, accessories, plates, worktops, accessoryPrices, platePrices, worktopPrices, offerFronts, offerFrontPrices, services, servicePrices]) =>
        setRefs({
          cabinets,
          drawers,
          accessories,
          plates,
          worktops,
          offerFronts,
          services,
          prices: { accessories: accessoryPrices, plates: platePrices, worktops: worktopPrices, offer_fronts: offerFrontPrices, services: servicePrices },
        }),
      () => setError(true),
    )
  }, [])
  const addCabinet = (c: Cabinet) => setRefs((r) => (r ? { ...r, cabinets: [...r.cabinets, c] } : r))
  return { refs, error, addCabinet }
}

const LAYERS: Record<CabinetType, Layer> = { lower: 'floor', dishwasher: 'floor', upper: 'upper', tall: 'tall', topper: 'topper', overhead: 'overhead' }
export const layerOf = (c: Pick<Cabinet, 'cabinet_type'>): Layer => LAYERS[c.cabinet_type]

export function pricedCabinet(c: Cabinet, refs: QuoteRefs, date: string, frozen?: FrozenPrices | null, overrides: Record<string, number> = {}): Cabinet {
  const reprice = (list: DrawerAccessory[]) =>
    list.map((a) => ({ ...a, price: overrides[a.accessory_id] ?? frozen?.accessories[a.accessory_id] ?? priceOn(refs.prices.accessories, a.accessory_id, date) ?? a.price }))
  return {
    ...c,
    accessories: reprice(c.accessories),
    sections: c.sections.map(
      (s): CabinetSection =>
        s.kind === 'drawer'
          ? { ...s, accessories: reprice(s.accessories) }
          : s.kind === 'door'
            ? { ...s, items: s.items.map((i) => (i.kind === 'drawer' ? { ...i, accessories: reprice(i.accessories) } : i)) }
            : s,
    ),
  }
}

const plateM2Price = (plate: PlateCategory, refs: QuoteRefs, date: string, frozen: number | undefined | null) =>
  frozen ?? priceOn(refs.prices.plates, plate.id, date) ?? plate.price

export function pricedPlate(fields: Pick<QuoteFields, 'plate_category_id' | 'price_date'>, refs: QuoteRefs, frozen?: FrozenPrices | null) {
  const plate = refs.plates.find((p) => p.id === fields.plate_category_id)
  if (!plate) return null
  return { ...plate, price: plateM2Price(plate, refs, fields.price_date, frozen?.plate) }
}

export function platePricesFor(fields: Pick<QuoteFields, 'plate_category_id' | 'price_date'>, refs: QuoteRefs, frozen?: FrozenPrices | null): Record<string, PlatePrice> {
  return Object.fromEntries(
    refs.plates.map((p) => {
      const kept = frozen ? ((p.id === fields.plate_category_id ? frozen.plate : null) ?? frozen.plates?.[p.id]) : null
      return [p.id, { price: plateM2Price(p, refs, fields.price_date, kept), vat_rate: p.vat_rate, kind: p.kind, no_banding: !!p.no_banding }]
    }),
  )
}

export function cabinetMaterials(fields: QuoteFields, type: CabinetType, item: ItemMaterials = {}, refs: QuoteRefs): ResolvedMaterials {
  const known = new Set(refs.plates.map((p) => p.id))
  const keep = (id: string | null | undefined) => (id && known.has(id) ? id : undefined)
  const roles = (m: GroupEntry = {}): GroupEntry => ({ carcass: keep(m.carcass), back: keep(m.back), front: keep(m.front), drawer: keep(m.drawer), back_mount: m.back_mount })
  const groups = Object.fromEntries(Object.entries(fields.group_materials ?? {}).map(([k, v]) => [k, roles(v)]))
  const parts = Object.fromEntries(Object.entries(item.parts ?? {}).filter(([, id]) => known.has(id)))
  return resolveMaterials(
    {
      carcass: keep(fields.plate_category_id) ?? null,
      back: keep(fields.back_plate_id) ?? null,
      front: keep(fields.front_plate_id) ?? null,
      drawer: keep(fields.drawer_plate_id) ?? null,
      back_mount: fields.back_mount,
    },
    groups,
    type,
    { ...roles(item), parts, ...(item.edges ? { edges: item.edges } : {}), ...(item.panels ? { panels: item.panels } : {}), ...(item.panels_frozen ? { panels_frozen: true } : {}) },
  )
}

export function pricedWorktop(fields: Pick<QuoteFields, 'worktop_category_id' | 'price_date'>, refs: QuoteRefs, frozen?: FrozenPrices | null) {
  const worktop = refs.worktops.find((w) => w.id === fields.worktop_category_id)
  return worktop ? { ...worktop, price: frozen?.worktop ?? priceOn(refs.prices.worktops, worktop.id, fields.price_date) ?? worktop.price } : null
}

type ItemRef = Pick<QuoteItem, 'cabinet_id'> &
  Partial<Pick<QuoteItem, 'height_mm' | 'width_mm' | 'depth_mm' | 'slide_mm' | 'materials' | 'extra_accessories' | 'own_accessories' | 'drawer_accessories' | 'own_drawer_accessories' | 'visible_sides'>>

function withItemAccessories(c: Cabinet, item: ItemRef, refs: QuoteRefs): Cabinet {
  const byId = new Map(refs.accessories.map((a) => [a.id, a]))
  const lines = (list: ExtraAccessory[] | undefined) =>
    (list ?? []).flatMap((e) => {
      const a = byId.get(e.accessory_id)
      return a ? [{ accessory_id: a.id, name: a.name, price: a.price, quantity: e.quantity }] : []
    })
  const accessories = [...(item.own_accessories ? [] : c.accessories), ...lines(item.extra_accessories)]
  const sections = item.own_drawer_accessories ? withDrawerAccessories(c.sections, lines(item.drawer_accessories)) : c.sections
  return { ...c, accessories, sections }
}

function quoteCabinets(fields: QuoteFields, items: ItemRef[], refs: QuoteRefs, frozen?: FrozenPrices | null): QuoteCabinet[] {
  const byId = new Map(refs.cabinets.map((c) => [c.id, c]))
  return items.flatMap((i) => {
    const c = byId.get(i.cabinet_id)
    if (!c) return []
    const materials = cabinetMaterials(fields, c.cabinet_type, i.materials, refs)
    const sized = effectiveCabinet(c, { ...i, back: cabinetBack(materials, refs.plates) })
    return [{ ...pricedCabinet(withItemAccessories(sized, i, refs), refs, fields.price_date, frozen, fields.accessory_prices), item_height_mm: i.height_mm ?? null, materials, visible_sides: i.visible_sides ?? null }]
  })
}

export const itemCabinet = (fields: QuoteFields, item: ItemRef, refs: QuoteRefs, frozen?: FrozenPrices | null): QuoteCabinet | null => quoteCabinets(fields, [item], refs, frozen)[0] ?? null

const accessoryVatOf = (refs: QuoteRefs) => vatByAccessory(refs.accessories)

type PricedCustom = PricedCustomCabinet & { panels: (PricedCustomCabinet['panels'][number] & { plate_name: string })[] }

export function customFor(custom: CustomCabinet[], refs: QuoteRefs, date: string, frozen?: FrozenPrices | null, overrides?: Record<string, number>): PricedCustom[] {
  const accessory = new Map(refs.accessories.map((a) => [a.id, a]))
  const drawer = new Map(refs.drawers.map((d) => [d.id, d]))
  const plate = new Map(refs.plates.map((p) => [p.id, p]))
  return custom.map((c) => {
    const cabinet = pricedCabinet(
      {
        accessories: c.accessories.flatMap((a) => {
          const found = accessory.get(a.accessory_id)
          return found ? [{ accessory_id: found.id, name: found.name, price: found.price, quantity: a.quantity }] : []
        }),
        sections: c.drawers.flatMap((d) => {
          const found = drawer.get(d.drawer_id)
          if (!found) return []
          const section = { kind: 'drawer' as const, drawer_id: found.id, drawer_name: found.name, back_height_mm: found.back_height_mm, ...woodenOf(found), accessories: found.accessories }
          return Array.from({ length: d.quantity }, () => section)
        }),
      } as Cabinet,
      refs,
      date,
      frozen,
      overrides,
    )
    return {
      cabinet,
      panels: c.panels.flatMap((p) => {
        const found = plate.get(p.plate_category_id)
        if (!found) return []
        const price = plateM2Price(found, refs, date, frozen?.plates?.[found.id])
        return [
          {
            plate_id: found.id,
            plate_name: found.name,
            length_mm: p.length_mm,
            width_mm: p.width_mm,
            quantity: p.quantity,
            edges_length: p.edges_length ?? 0,
            edges_width: p.edges_width ?? 0,
            plate: { price, vat_rate: found.vat_rate },
          },
        ]
      }),
    }
  })
}

function plinthFor(fields: QuoteFields, refs: QuoteRefs, frozen?: FrozenPrices | null): QuoteTotalsInput['plinth'] {
  if (!fields.plinth_height_mm) return undefined
  const plate = fields.front_plate_id ? (platePricesFor(fields, refs, frozen)[fields.front_plate_id] ?? null) : null
  return { height_mm: fields.plinth_height_mm, plate }
}

export function extraServicesFor(services: QuoteService[], refs: QuoteRefs): ExtraServiceInput[] {
  const byId = new Map((refs.services ?? []).map((s) => [s.id, s]))
  return services.map((s) => ({ ...s, name: byId.get(s.service_id)?.name ?? 'Usługa dodatkowa', unit: byId.get(s.service_id)?.unit ?? 'szt' }))
}

export function extraPanelsFor(fields: QuoteFields, panels: QuotePanel[], refs: QuoteRefs): ExtraPanel[] {
  const known = new Set(refs.plates.map((p) => p.id))
  const keep = (id: string | null | undefined) => (id && known.has(id) ? id : null)
  const project = { carcass: keep(fields.plate_category_id), back: keep(fields.back_plate_id), front: keep(fields.front_plate_id), drawer: keep(fields.drawer_plate_id) }
  return panels.map((p) => ({ ...p, ...projectRole(project, p.role) }))
}

export const serviceQuantity = (s: Pick<ExtraServiceInput, 'quantity' | 'unit'>) => `${s.quantity.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} ${UNIT_LABELS[s.unit]}`

export function totalsFor(fields: QuoteFields, items: ItemRef[], refs: QuoteRefs, frozen?: FrozenPrices | null, custom: CustomCabinet[] = [], services: QuoteService[] = [], panels: QuotePanel[] = []): QuoteTotals {
  return quoteTotals({
    cabinets: quoteCabinets(fields, items, refs, frozen),
    custom: customFor(custom, refs, fields.price_date, frozen, fields.accessory_prices),
    lower_height_mm: fields.lower_height_mm,
    upper_height_mm: fields.upper_height_mm,
    coefficient: fields.coefficient,
    plate: pricedPlate(fields, refs, frozen),
    plates: platePricesFor(fields, refs, frozen),
    worktop: pricedWorktop(fields, refs, frozen),
    worktop_m: fields.worktop_m,
    plinth: plinthFor(fields, refs, frozen),
    plate_waste_pct: fields.plate_waste_pct ?? 0,
    accessoryVat: accessoryVatOf(refs),
    extra_services: extraServicesFor(services, refs),
    extra_panels: extraPanelsFor(fields, panels, refs),
    services: {
      banding_price: fields.edge_banding_price ?? 0,
      pvc_price: fields.pvc_edge_price ?? 0,
      cutting_price: fields.panel_cutting_price ?? 0,
      vat_rate: fields.services_vat_rate ?? 23,
      thick_banding: { quantity: fields.thick_banding_m ?? 0, price: fields.thick_banding_price ?? 0 },
      gluing: { quantity: fields.panel_gluing_m2 ?? 0, price: fields.panel_gluing_price ?? 0 },
      worktop_joints: { quantity: fields.worktop_joints ?? 0, price: fields.worktop_joint_price ?? 0 },
    },
  })
}

export function accessoriesFor(fields: QuoteFields, items: ItemRef[], refs: QuoteRefs, frozen?: FrozenPrices | null, custom: CustomCabinet[] = []): QuoteAccessoryLine[] {
  const known = new Set(refs.cabinets.map((c) => c.id))
  const numbers = items.flatMap((i, index) => (known.has(i.cabinet_id) ? [String(index + 1)] : []))
  return quoteAccessories(
    [...quoteCabinets(fields, items, refs, frozen), ...customFor(custom, refs, fields.price_date, frozen, fields.accessory_prices).map((c) => c.cabinet as Cabinet)],
    accessoryVatOf(refs),
    [...numbers, ...custom.map((_, i) => `N${i + 1}`)],
  )
}

export function panelsFor(fields: QuoteFields, items: ItemRef[], refs: QuoteRefs, frozen?: FrozenPrices | null, custom: CustomCabinet[] = [], panels: QuotePanel[] = []): QuotePanelLine[] {
  const cabinets = quoteCabinets(fields, items, refs, frozen)
  const known = new Set(refs.cabinets.map((c) => c.id))
  const numbers = items.flatMap((i, index) => (known.has(i.cabinet_id) ? [index + 1] : []))
  const plates = platePricesFor(fields, refs, frozen)
  const standard = quotePanels(
    cabinets.map((cabinet, i) => ({ number: numbers[i], cabinet })),
    fields,
    pricedPlate(fields, refs, frozen),
    plates,
  )
  const customLines = customPanelLines(customFor(custom, refs, fields.price_date, frozen, fields.accessory_prices).map((c, i) => ({ label: `N${i + 1}`, panels: c.panels })))
  const extra = extraPanelLines(extraPanelsFor(fields, panels, refs), plates)
  return [...standard.filter((l) => l.plate), ...customLines, ...extra.filter((l) => l.plate), ...standard.filter((l) => !l.plate), ...extra.filter((l) => !l.plate)]
}

export const quoteTotalsOf = (q: Quote, refs: QuoteRefs) => totalsFor(q, q.items, refs, q.frozen_prices, q.custom_cabinets ?? [], q.services ?? [], q.panels ?? [])

function worktopOther(totals: QuoteTotals, label: string, worktopVat: number, servicesVat: number) {
  const net = totals.worktop_net + totals.worktop_joints_net
  const gross = totals.worktop_net * (1 + worktopVat / 100) + totals.worktop_joints_net * (1 + servicesVat / 100)
  return { label, net, vat_rate: net > 0 ? (gross / net - 1) * 100 : worktopVat }
}

export function frontOfferFor(fields: QuoteFields, items: ItemRef[], refs: QuoteRefs, frozen?: FrozenPrices | null, custom: CustomCabinet[] = [], services: QuoteService[] = [], panels: QuotePanel[] = []): FrontOffer {
  const totals = totalsFor(fields, items, refs, frozen, custom, services, panels)
  const worktop = pricedWorktop(fields, refs, frozen)
  const fronts = Object.fromEntries(
    (refs.offerFronts ?? []).map((f) => [f.id, { name: f.name, vat_rate: f.vat_rate, price: frozen?.offer_fronts?.[f.id] ?? priceOn(refs.prices.offer_fronts ?? [], f.id, fields.price_date) ?? f.price }]),
  )
  const vatOf = (net: number, gross: number) => (net > 0 ? Math.round((gross / net - 1) * 10000) / 100 : 23)
  const blended = vatOf(totals.base_net - totals.extra_services_net, totals.base_gross - totals.extra_services_gross)
  return frontOffer({
    areas: frontAreas(quoteCabinets(fields, items, refs, frozen), fields),
    projectFront: fields.offer_front_id ?? null,
    groupFronts: fields.offer_group_fronts ?? {},
    fronts,
    coefficient: fields.coefficient,
    others: [
      worktopOther(totals, worktop?.name ?? 'Blat', worktop?.vat_rate ?? 23, fields.services_vat_rate ?? 23),
      { label: 'Cokół', net: totals.plinth_net, vat_rate: blended },
      { label: 'Elementy dodatkowe', net: totals.groups.custom.net, vat_rate: blended },
      ...totals.extra_services.map((s) => ({ label: s.name, net: s.net, vat_rate: s.vat_rate, quantity: serviceQuantity(s) })),
    ],
    discountPct: fields.discount_pct ?? 0,
  })
}

export function cabinetPanelsFor(fields: QuoteFields, item: ItemRef, refs: QuoteRefs, frozen?: FrozenPrices | null): PreviewPanel[] {
  const nameOf = (id: string | null | undefined) => refs.plates.find((p) => p.id === id)?.name
  const lines = quotePanels(
    quoteCabinets(fields, [item], refs, frozen).map((cabinet) => ({ number: 1, cabinet })),
    fields,
    pricedPlate(fields, refs, frozen),
    platePricesFor(fields, refs, frozen),
  )
  return lines.map((l) => ({
    name: l.name,
    a: l.a,
    b: l.b,
    thickness: l.thickness,
    quantity: l.quantity,
    m2: l.m2,
    plate_name: (l.plate ? nameOf(l.plate_id ?? fields.plate_category_id) : null) ?? 'nie liczone',
    net: l.net,
  }))
}

