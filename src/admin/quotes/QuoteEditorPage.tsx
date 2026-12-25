import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useGrants } from '../../permissions/grants'
import { usePermission } from '../../permissions/usePermission'
import { formatPrice, parsePrice } from '../accessories/price'
import { createCabinet } from '../cabinets/api'
import { moduleOn } from '../menu'
import RowMenu from '../RowMenu'
import ExpandablePanel from '../ExpandablePanel'
import { ChevronDownIcon } from '../menuIcons'
import { CABINET_DEPTH, CABINET_TYPES, CABINET_WIDTH, cabinetDrawers, cabinetSpec, effectiveCabinet, typeLabel, type Cabinet, type NewCabinet } from '../cabinets/cabinetLib'
import { CabinetForm, nameKey } from '../cabinets/CabinetsPage'
import { longestSlide, SLIDE_LENGTHS, type CabinetType } from '../cabinets/model/cabinetModel'
import { legAccessoryIds, legHeightOf, legsOf } from '../cabinets/model/legs'
import { cabinetModelFor, oversizePanels } from './model/panelOverrides'
import CabinetPanelsDialog from './CabinetPanelsDialog'
import CabinetPreview from '../cabinets/preview/CabinetPreview'
import { hasWebGL, SceneBoundary } from '../cabinets/preview/webgl'
import ConfirmWordDialog, { type ConfirmWordRequest } from '../dictionary/ConfirmWordDialog'
import { parseCoefficient } from '../settings/coefficient'
import { parseDiscount } from './discount'
import { grossFromInput, parseVat } from '../dictionary/vat'
import { accessoryVatOf } from '../drawers/cost'
import { parseHeight } from '../settings/heights'
import { archiveQuote, completeQuote, copyQuote, getQuote, reopenQuote, saveQuote, type CustomCabinet, type Quote, type QuoteFields, type QuoteItem } from './api'
import CustomCabinetDialog from './CustomCabinetDialog'
import ExtraServicesPanel from './ExtraServicesPanel'
import { liveServices, newServiceKey, serviceRowFields, validateServices, withoutKeys, type ServiceRow } from './model/extraServices'
import ExtraPanelsPanel from './ExtraPanelsPanel'
import { livePanels, panelRowFields, panelRowOf, validatePanels, withoutPanelKeys, type PanelRow } from './model/extraPanels'
import CabinetAccessoriesDialog from './CabinetAccessoriesDialog'
import OfferSettings, { type OfferState } from './OfferSettings'
import { cabinetAccessoryList, drawerAccessoryList, drawerDictionary, extrasLabel, replaceAccessory, splitAccessories, splitDrawerAccessories } from './model/extras'
import { formatDate, formatDateTime } from './dates'
import { OPEN_STATUSES } from './states'
import { cabinetHeight, DEFAULT_OVERHEAD_HEIGHT_MM, DEFAULT_TALL_HEIGHT_MM, DEFAULT_TOPPER_HEIGHT_MM, partColors, pruneAccessoryPrices } from './model/quoteTotals'
import { clampIsland, ISLAND_SIDES, islandLayout, islandOf, nearestSide, SIDE_LABELS, type Island, type IslandSide } from './model/island'
import {
  autoPlace,
  clampToRoom,
  footprint,
  footprintAt,
  narrowestPassage,
  narrowPassages,
  type Passage,
  overlappingRects,
  snapToNeighbours,
  snapToWall,
  WALL_LABELS,
  type Placed,
} from './model/room'
import { priceOn } from '../dictionary/prices'
import { accessoriesFor, cabinetMaterials, cabinetPanelsFor, itemCabinet, layerOf, pricedCabinet, pricedPlate, pricedWorktop, totalsFor, useQuoteRefs, type QuoteRefs } from './quoteRefs'
import { CabinetMaterialsDialog, ColorPick, GroupMaterialsTable } from './MaterialPickers'
import { BACK_KEY, cabinetBack, colorsFor, fitsRole, plateOrder, resolveMaterials, ROLE_LABELS, withColor, withoutStaleMounts, type BackMount, type GroupMaterials, type ItemMaterials, type MaterialColors, type PanelSizes } from './model/materials'
import { groupOf } from './model/groups'
import { listClients, type Client } from '../clients/api'
import NewClientDialog from './NewClientDialog'
import Summary from './QuoteSummary'
import PanelTitle from './PanelTitle'
import { panelBodyId, useCollapsedPanels } from './useCollapsedPanels'
import EstimateHint from '../production/EstimateHint'
import StartProductionDialog from '../production/StartProductionDialog'
import RoomPlan, { type PlanItem, type PlanTarget } from './room/RoomPlan'
import { overheadBottomOf, sceneItemFor } from './room/sceneItems'

const RoomScene = lazy(() => import('./room/RoomScene'))

type IslandKey = 'island_x_mm' | 'island_y_mm' | 'island_rotation'

type Draft = { [K in Exclude<keyof QuoteFields, IslandKey | 'services_vat_rate' | 'group_materials' | 'material_colors' | 'accessory_prices' | 'offer_mode' | 'offer_front_id' | 'offer_group_fronts' | 'save_client' | 'factory_discount_pct' | 'installation_pct' | 'customer_service_pct'>]-?: string }
type Item = QuoteItem & { key: number; height_text: string; width_text: string; depth_text: string; host_key: number | null }

const ROOM = {
  room_width_mm: { min: 1000, max: 20000, label: 'Szerokość pomieszczenia' },
  room_length_mm: { min: 1000, max: 20000, label: 'Długość pomieszczenia' },
  room_height_mm: { min: 2000, max: 4000, label: 'Wysokość pomieszczenia' },
} as const
const MAX_WORKTOP_M = 1000
const BOTTOM_ACTIONS = 'Akcje projektu (dół)'
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const MIN_PRICE_DATE = '2000-01-01'
const MAX_PRICE_DATE = '2100-12-31'

const inputClass = 'w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent disabled:opacity-70'
const buttonClass = 'rounded-md px-3 py-1 text-sm'
const primaryButton = `${buttonClass} bg-akcent text-na-akcencie hover:brightness-110 disabled:opacity-50`
const secondaryButton = `${buttonClass} border border-slad hover:bg-bez disabled:opacity-40`
const iconButton = 'rounded-md border border-slad px-2 py-1 text-sm hover:bg-bez disabled:opacity-30'
const card = 'rounded-xl bg-bez-jasny p-4 shadow-sm'

let nextKey = 1
const key = () => nextKey++
const decimal = (v: number) => String(v).replace('.', ',')
const money2 = (v: number) => v.toFixed(2).replace('.', ',')
const SERVICE_PRICES = [
  ['edge_banding_price', 'Oklejanie – usługa'],
  ['pvc_edge_price', 'Obrzeże PCV'],
  ['panel_cutting_price', 'Cięcie'],
  ['thick_banding_price', 'Oklejanie 36 mm'],
  ['panel_gluing_price', 'Sklejanie formatek'],
  ['worktop_joint_price', 'Łączenie blatów — pasówka'],
] as const
const SERVICE_QUANTITIES = [
  ['thick_banding_m', 'Oklejanie 36 mm — ilość'],
  ['panel_gluing_m2', 'Sklejanie formatek — ilość'],
] as const
const quantityInput = (v: number | undefined) => (v ? decimal(v) : '')
const parseQuantity = (s: string) => (s.trim() === '' ? 0 : parsePrice(s))
const isInt = (s: string) => /^\d+$/.test(s.trim())
const SIDE_NAMES = { left: 'lewy', right: 'prawy', both: 'oba' } as const
const searchable = (s: string) => s.trim().toLocaleLowerCase('pl').replace(/ł/g, 'l').normalize('NFD').replace(/\p{Diacritic}/gu, '')
const parsePlinth = (s: string) => (isInt(s) && Number(s) <= 300 ? Number(s) : null)
const notesHint = (notes: string) => {
  const first = notes.trim().split('\n')[0]
  return !first ? 'Brak notatek' : first.length > 60 ? `${first.slice(0, 60).trimEnd()}…` : first
}
const parseJoints = (s: string) => (s.trim() === '' ? 0 : isInt(s) && Number(s) <= 20 ? Number(s) : null)

function toDraft(q: Quote): Draft {
  return {
    name: q.name,
    client_name: q.client_name,
    client_phone: q.client_phone,
    client_address: q.client_address,
    client_email: q.client_email ?? '',
    client_id: q.client_id ?? '',
    start_date: q.start_date ?? q.created_at.slice(0, 10),
    due_date: q.due_date ?? '',
    plate_category_id: q.plate_category_id ?? '',
    back_plate_id: q.back_plate_id ?? '',
    drawer_plate_id: q.drawer_plate_id ?? '',
    back_mount: q.back_mount ?? 'overlay',
    front_plate_id: q.front_plate_id ?? '',
    worktop_category_id: q.worktop_category_id ?? '',
    worktop_m: decimal(q.worktop_m),
    coefficient: decimal(q.coefficient),
    discount_pct: decimal(q.discount_pct ?? 0),
    architect_commission_pct: decimal(q.architect_commission_pct ?? 0),
    edge_banding_price: money2(q.edge_banding_price ?? 0),
    pvc_edge_price: money2(q.pvc_edge_price ?? 0),
    panel_cutting_price: money2(q.panel_cutting_price ?? 0),
    thick_banding_price: money2(q.thick_banding_price ?? 0),
    panel_gluing_price: money2(q.panel_gluing_price ?? 0),
    worktop_joint_price: money2(q.worktop_joint_price ?? 0),
    worktop_joints: String(q.worktop_joints ?? 0),
    thick_banding_m: quantityInput(q.thick_banding_m),
    plinth_height_mm: String(q.plinth_height_mm ?? 0),
    panel_gluing_m2: quantityInput(q.panel_gluing_m2),
    plate_waste_pct: decimal(q.plate_waste_pct ?? 0),
    lower_height_mm: String(q.lower_height_mm),
    upper_height_mm: String(q.upper_height_mm),
    room_width_mm: String(q.room_width_mm),
    room_length_mm: String(q.room_length_mm),
    room_height_mm: String(q.room_height_mm),
    price_date: q.price_date,
    notes: q.notes ?? '',
  }
}

const parseWorktop = (s: string) => {
  const v = parsePrice(s)
  return v !== null && v <= MAX_WORKTOP_M ? v : null
}
const parseRoom = (s: string, k: keyof typeof ROOM) => (isInt(s) && Number(s) >= ROOM[k].min && Number(s) <= ROOM[k].max ? Number(s) : null)

const islandFields = (island: Island | null): Pick<QuoteFields, IslandKey> => ({
  island_x_mm: island ? Math.round(island.x_mm) : null,
  island_y_mm: island ? Math.round(island.y_mm) : null,
  island_rotation: island?.rotation ?? 0,
})
const ISLAND_DOCK_MARGIN_MM = 400

const zeroIfEmpty = (s: string) => (s.trim() === '' ? '0' : s)

function validate(d: Draft, island: Island | null, servicesVat: number): { error: string } | { value: QuoteFields } {
  if (!d.name.trim()) return { error: 'Podaj nazwę projektu' }
  const email = d.client_email.trim()
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Podaj poprawny adres e-mail klienta' }
  if (!ISO_DATE.test(d.start_date)) return { error: 'Podaj datę rozpoczęcia' }
  if (d.due_date && !ISO_DATE.test(d.due_date)) return { error: 'Podaj poprawny termin ukończenia' }
  if (d.due_date && d.due_date < d.start_date) return { error: 'Termin ukończenia nie może być wcześniej niż data rozpoczęcia' }
  const coefficient = parseCoefficient(d.coefficient)
  if (coefficient === null) return { error: 'Współczynnik musi być liczbą większą od 0 (np. 2,5)' }
  const discount = parseDiscount(zeroIfEmpty(d.discount_pct))
  const commission = parseVat(zeroIfEmpty(d.architect_commission_pct))
  if (discount === null) return { error: 'Rabat: od 0 do 99,99 %' }
  if (commission === null) return { error: 'Prowizja architekta: od 0 do 100 %' }
  const waste = parseVat(zeroIfEmpty(d.plate_waste_pct))
  if (waste === null) return { error: 'Zapas płyty: od 0 do 100 %' }
  const prices = {} as Record<(typeof SERVICE_PRICES)[number][0], number>
  for (const [key, label] of SERVICE_PRICES) {
    const price = parsePrice(d[key])
    if (price === null) return { error: `${label}: podaj cenę, np. 4,00` }
    prices[key] = price
  }
  const quantities = {} as Record<(typeof SERVICE_QUANTITIES)[number][0], number>
  for (const [key, label] of SERVICE_QUANTITIES) {
    const quantity = parseQuantity(d[key])
    if (quantity === null) return { error: `${label}: podaj liczbę, np. 2,5` }
    quantities[key] = quantity
  }
  const worktop = parseWorktop(d.worktop_m)
  if (worktop === null) return { error: 'Blat: podaj liczbę metrów, np. 3,6' }
  const joints = parseJoints(d.worktop_joints)
  if (joints === null) return { error: 'Łączenia blatów: liczba całkowita od 0 do 20' }
  const lower = parseHeight(d.lower_height_mm, 'lower_height_mm')
  if (lower === null) return { error: 'Wysokość szafek dolnych: od 300 do 1200 mm' }
  const plinth = parsePlinth(d.plinth_height_mm)
  if (plinth === null) return { error: 'Cokół: od 0 do 300 mm (0 = bez cokołu)' }
  const upper = parseHeight(d.upper_height_mm, 'upper_height_mm')
  if (upper === null) return { error: 'Wysokość szafek górnych: od 200 do 1200 mm' }
  if (!ISO_DATE.test(d.price_date) || d.price_date < MIN_PRICE_DATE || d.price_date > MAX_PRICE_DATE) {
    return { error: 'Podaj datę cen materiałów z lat 2000–2100' }
  }
  const room = {} as Record<keyof typeof ROOM, number>
  for (const k of Object.keys(ROOM) as (keyof typeof ROOM)[]) {
    const v = parseRoom(d[k], k)
    if (v === null) return { error: `${ROOM[k].label}: od ${ROOM[k].min} do ${ROOM[k].max} mm` }
    room[k] = v
  }
  return {
    value: {
      name: d.name.trim(),
      client_name: d.client_name.trim(),
      client_phone: d.client_phone.trim(),
      client_address: d.client_address.trim(),
      client_email: email,
      client_id: d.client_id || null,
      start_date: d.start_date,
      due_date: d.due_date || null,
      plate_category_id: d.plate_category_id || null,
      back_plate_id: d.back_plate_id || null,
      drawer_plate_id: d.drawer_plate_id || null,
      back_mount: d.back_mount as BackMount,
      front_plate_id: d.front_plate_id || null,
      worktop_category_id: d.worktop_category_id || null,
      worktop_m: worktop,
      worktop_joints: joints,
      coefficient,
      discount_pct: discount,
      architect_commission_pct: commission,
      plate_waste_pct: waste,
      ...prices,
      ...quantities,
      services_vat_rate: servicesVat,
      lower_height_mm: lower,
      upper_height_mm: upper,
      plinth_height_mm: plinth,
      ...room,
      price_date: d.price_date,
      notes: d.notes,
      ...islandFields(island),
    },
  }
}

function liveFields(d: Draft, saved: Quote, island: Island | null): QuoteFields {
  const room = (k: keyof typeof ROOM) => parseRoom(d[k], k) ?? saved[k]
  return {
    ...saved,
    plate_category_id: d.plate_category_id || null,
    back_plate_id: d.back_plate_id || null,
    drawer_plate_id: d.drawer_plate_id || null,
    back_mount: d.back_mount as BackMount,
    front_plate_id: d.front_plate_id || null,
    worktop_category_id: d.worktop_category_id || null,
    worktop_m: parseWorktop(d.worktop_m) ?? saved.worktop_m,
    coefficient: parseCoefficient(d.coefficient) ?? saved.coefficient,
    discount_pct: parseDiscount(zeroIfEmpty(d.discount_pct)) ?? saved.discount_pct ?? 0,
    architect_commission_pct: parseVat(zeroIfEmpty(d.architect_commission_pct)) ?? saved.architect_commission_pct ?? 0,
    edge_banding_price: parsePrice(d.edge_banding_price) ?? saved.edge_banding_price ?? 0,
    pvc_edge_price: parsePrice(d.pvc_edge_price) ?? saved.pvc_edge_price ?? 0,
    panel_cutting_price: parsePrice(d.panel_cutting_price) ?? saved.panel_cutting_price ?? 0,
    thick_banding_price: parsePrice(d.thick_banding_price) ?? saved.thick_banding_price ?? 0,
    panel_gluing_price: parsePrice(d.panel_gluing_price) ?? saved.panel_gluing_price ?? 0,
    worktop_joint_price: parsePrice(d.worktop_joint_price) ?? saved.worktop_joint_price ?? 0,
    worktop_joints: parseJoints(d.worktop_joints) ?? saved.worktop_joints ?? 0,
    thick_banding_m: parseQuantity(d.thick_banding_m) ?? saved.thick_banding_m ?? 0,
    panel_gluing_m2: parseQuantity(d.panel_gluing_m2) ?? saved.panel_gluing_m2 ?? 0,
    plate_waste_pct: parseVat(zeroIfEmpty(d.plate_waste_pct)) ?? saved.plate_waste_pct ?? 0,
    lower_height_mm: parseHeight(d.lower_height_mm, 'lower_height_mm') ?? saved.lower_height_mm,
    plinth_height_mm: parsePlinth(d.plinth_height_mm) ?? saved.plinth_height_mm ?? 0,
    upper_height_mm: parseHeight(d.upper_height_mm, 'upper_height_mm') ?? saved.upper_height_mm,
    room_width_mm: room('room_width_mm'),
    room_length_mm: room('room_length_mm'),
    room_height_mm: room('room_height_mm'),
    price_date: ISO_DATE.test(d.price_date) ? d.price_date : saved.price_date,
    ...islandFields(island),
  }
}

function useConfirmLeave(active: boolean) {
  useEffect(() => {
    if (!active) return
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault()
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.('a[href]')
      if (!link || link.getAttribute('target') === '_blank') return
      if (!window.confirm('Masz niezapisane zmiany w projekcie. Wyjść bez zapisywania?')) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('beforeunload', onUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [active])
}

const cabinetCount = (n: number) => {
  const few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
  return `${n} ${n === 1 ? 'szafka' : few ? 'szafki' : 'szafek'}`
}
const placementLabel = (i: Item, list: Item[]) => {
  const host = list.findIndex((x) => x.key === i.host_key)
  if (host >= 0) return `Na szafce ${host + 1}`
  return i.wall ? `Ściana ${WALL_LABELS[i.wall]}` : i.island_side ? `Wyspa, strona ${SIDE_LABELS[i.island_side]}` : 'Nieustawiona'
}
const OWN_HEIGHT = {
  tall: { min: 1200, max: 2800, label: 'słupka' },
  topper: { min: 150, max: 1200, label: 'nadstawki' },
  lower: { min: 300, max: 1200, label: 'szafki dolnej' },
  dishwasher: { min: 300, max: 1200, label: 'zmywarki' },
  upper: { min: 200, max: 1200, label: 'szafki górnej' },
  overhead: { min: 150, max: 1200, label: 'pawlacza' },
} as const
const LOWER_LIKE: CabinetType[] = ['lower', 'dishwasher']
const projectHeight = (type: CabinetType | undefined) => !!type && (LOWER_LIKE.includes(type) || type === 'upper')
const itemHeight = (i: Pick<Item, 'height_text'>) => (/^\d+$/.test(i.height_text.trim()) ? Number(i.height_text) : null)
const typedMm = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : null)
const sizeIn = (text: string, range: { min: number; max: number }) => {
  const v = typedMm(text)
  return v !== null && v >= range.min && v <= range.max ? v : undefined
}
const sizeTexts = (i: Pick<Item, 'width_text' | 'depth_text'>) => [i.width_text.trim(), i.depth_text.trim()]
const savedSizeTexts = (i: Pick<QuoteItem, 'width_mm' | 'depth_mm'>) => [i.width_mm != null ? String(i.width_mm) : '', i.depth_mm != null ? String(i.depth_mm) : '']
const ownSize = (i: Pick<QuoteItem, 'width_mm' | 'depth_mm' | 'slide_mm'>) => ({ ...(i.width_mm != null ? { width_mm: i.width_mm } : {}), ...(i.depth_mm != null ? { depth_mm: i.depth_mm } : {}), ...(i.slide_mm != null ? { slide_mm: i.slide_mm } : {}) })
const sortedKeys = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, v && typeof v === 'object' && !Array.isArray(v) ? sortedKeys(v) : v])) as T
const panelsOf = ({ panels, panels_frozen }: ItemMaterials = {}): ItemMaterials => ({ ...(panels ? { panels } : {}), ...(panels_frozen ? { panels_frozen } : {}) })
const withoutPanels = ({ panels: _panels, panels_frozen: _frozen, ...rest }: ItemMaterials = {}): ItemMaterials => rest
const OWN_MATERIAL_KEYS: (keyof ItemMaterials)[] = ['edges', 'panels', 'panels_frozen']
const FROZEN_HINT = 'Formatki edytowane ręcznie — przywróć, aby zmienić wymiary szafki'
const ownMaterials = (m: ItemMaterials | undefined) => (m && Object.keys(m).length ? { materials: sortedKeys(m) } : {})
const offerOf = (q: Quote): OfferState => ({ offer_mode: q.offer_mode ?? 'cost', offer_front_id: q.offer_front_id ?? null, offer_group_fronts: q.offer_group_fronts ?? {} })
const ownExtras = (i: Pick<QuoteItem, 'extra_accessories' | 'own_accessories' | 'drawer_accessories' | 'own_drawer_accessories'>) => ({
  ...(i.extra_accessories?.length ? { extra_accessories: i.extra_accessories } : {}),
  ...(i.own_accessories ? { own_accessories: true } : {}),
  ...(i.own_drawer_accessories ? { own_drawer_accessories: true, drawer_accessories: i.drawer_accessories ?? [] } : {}),
})
const normalized = (items: QuoteItem[]): QuoteItem[] =>
  items.map((i) => ({ cabinet_id: i.cabinet_id, wall: i.wall, offset_mm: i.offset_mm, island_side: i.island_side, height_mm: i.height_mm, ...ownSize(i), host_position: i.host_position ?? null, ...ownMaterials(i.materials), ...ownExtras(i), ...(i.visible_sides ? { visible_sides: i.visible_sides } : {}) }))
const dictionaryAccessories = (c: Cabinet) => c.accessories.map(({ accessory_id, quantity }) => ({ accessory_id, quantity }))
const stripKeys = (items: Item[]): QuoteItem[] =>
  items.map((i) => {
    const host = items.findIndex((x) => x.key === i.host_key)
    return { cabinet_id: i.cabinet_id, wall: i.wall, offset_mm: i.offset_mm, island_side: i.island_side, height_mm: itemHeight(i), ...ownSize(i), host_position: host >= 0 ? host + 1 : null, ...ownMaterials(i.materials), ...ownExtras(i), ...(i.visible_sides ? { visible_sides: i.visible_sides } : {}) }
  })

function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-t border-slad pt-4 first-of-type:border-t-0 first-of-type:pt-0">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-drewno-jasne">{title}</h3>
      {children}
    </div>
  )
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm text-drewno-jasne">{label}</label>
      {children}
    </div>
  )
}

function MmField({ id, label, value, readOnly, onChange }: { id: string; label: string; value: number; readOnly: boolean; onChange: (mm: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <Field id={id} label={label}>
      <input
        id={id}
        value={typed ?? String(Math.round(value))}
        inputMode="numeric"
        readOnly={readOnly}
        onFocus={() => !readOnly && setTyped(String(Math.round(value)))}
        onBlur={() => setTyped(null)}
        onChange={(e) => {
          setTyped(e.target.value)
          if (isInt(e.target.value)) onChange(Number(e.target.value))
        }}
        className={inputClass.replace('w-full', 'w-28')}
      />
    </Field>
  )
}

function SlideLimit({ auto, value, disabled, title, onChange }: { auto: number | undefined; value: number | null; disabled: boolean; title?: string; onChange: (mm: number | null) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-drewno-jasne">Prowadnice szuflad</span>
      <select value={value ?? ''} disabled={disabled} title={title} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} className="rounded-md border border-slad bg-pole px-1 py-0.5 text-sm">
        <option value="">{auto ? `auto (${auto} mm)` : 'auto'}</option>
        {/* A saved limit stays listed when it no longer shortens the drawers, so it can be cleared. */}
        {SLIDE_LENGTHS.filter((length) => (auto !== undefined && length < auto) || length === value).map((length) => (
          <option key={length} value={length}>{`${length} mm`}</option>
        ))}
      </select>
    </label>
  )
}

function NewCabinetDialog({ refs, plate, priceDate, heightOf, onSaved, onClose }: {
  refs: QuoteRefs
  heightOf: (type: CabinetType) => number
  priceDate: string
  plate: { name: string; price: number } | null
  onSaved: (c: Cabinet) => void
  onClose: () => void
}) {
  const takenNames = useMemo(() => new Set(refs.cabinets.filter((c) => c.listed).map((c) => nameKey(c.name))), [refs.cabinets])
  async function save(input: NewCabinet) {
    onSaved(await createCabinet(input))
  }
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-label="Nowa szafka" className="mx-auto max-w-6xl">
        <div className="mb-2 rounded-t-xl bg-bez-jasny px-4 pt-4">
          <h2 className="font-serif text-xl font-bold">Nowa szafka</h2>
          <p className="text-sm text-drewno-jasne">Szafka trafi do tego projektu, a jeśli zostawisz zaznaczone „Zapisz do słownika” — także do słownika „Meble”.</p>
        </div>
        <CabinetForm
          takenNames={takenNames}
          drawers={refs.drawers}
          accessories={refs.accessories.map((a) => ({ ...a, price: priceOn(refs.prices.accessories, a.id, priceDate) ?? a.price }))}
          plate={plate}
          offerUnlisted
          heightOf={heightOf}
          onSave={save}
          onCancel={onClose}
        />
      </div>
    </div>
  )
}

function ProjectActions({ label, quote, saves, dirty, saving, readOnly, canOffer, canCopy, production, onSave, onCopy, onComplete, onReopen, onStart, onArchive }: {
  label: string
  quote: Quote
  saves: Quote['saves']
  dirty: boolean
  saving: boolean
  readOnly: boolean
  canOffer: boolean
  canCopy: boolean
  production: boolean
  onSave: () => void
  onCopy: () => void
  onComplete: () => void
  onReopen: () => void
  onStart: () => void
  onArchive: () => void
}) {
  const [showSaves, setShowSaves] = useState(false)
  const notYet = dirty ? 'Najpierw zapisz zmiany' : undefined
  return (
    <section aria-label={label} className="flex flex-wrap items-center gap-3">
      <Link to={OPEN_STATUSES.includes(quote.status) ? '/admin/projekty/aktualne' : '/admin/projekty/wszystkie'} className="text-sm text-drewno-jasne hover:underline">
        {OPEN_STATUSES.includes(quote.status) ? '← Projekty w realizacji' : '← Projekty'}
      </Link>
      <span className="text-xs text-drewno-jasne">{`Utworzono ${formatDate(quote.created_at)}${quote.author ? ` · ${quote.author}` : ''}`}</span>
      {saves[0] ? (
        <span className="text-xs text-drewno-jasne">{`Ostatnio zapisano ${formatDateTime(saves[0].saved_at)} · ${saves[0].saved_by_email}`}</span>
      ) : (
        <span className="text-xs text-drewno-jasne">Jeszcze nie zapisano</span>
      )}
      {saves.length > 0 && (
        <button onClick={() => setShowSaves((v) => !v)} aria-expanded={showSaves} className="text-xs text-akcent hover:underline">
          {showSaves ? 'Ukryj historię zapisów' : `Historia zapisów (${saves.length})`}
        </button>
      )}
      {showSaves && (
        <ul aria-label="Historia zapisów" className="order-last w-full rounded-md bg-bez/40 p-2 text-xs text-drewno-jasne">
          {saves.map((save, i) => (
            <li key={i} className="tabular-nums">{`${formatDateTime(save.saved_at)} · ${save.saved_by_email}`}</li>
          ))}
        </ul>
      )}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {canOffer && (
          <Link to={`/admin/projekty/${quote.id}/oferta`} title="Pokazuje ostatnio zapisaną wersję projektu" className={secondaryButton}>
            Oferta dla klienta
          </Link>
        )}
        {readOnly ? (
          canCopy && <button onClick={onCopy} className={primaryButton}>Kopiuj jako nowy</button>
        ) : (
          <>
            {dirty && <span className="text-sm text-blad">Niezapisane zmiany</span>}
            <button onClick={onSave} disabled={!dirty || saving} className={primaryButton}>Zapisz zmiany</button>
            {canCopy && <button onClick={onCopy} disabled={saving} className={secondaryButton}>Kopiuj jako nowy</button>}
            {quote.status === 'completed' ? (
              <>
                {production && <button onClick={onStart} disabled={dirty || saving} title={notYet} className={secondaryButton}>Rozpocznij realizację</button>}
                <button onClick={onReopen} disabled={dirty || saving} title={notYet} className={secondaryButton}>Przywróć do aktualnych</button>
              </>
            ) : (
              <button onClick={onComplete} disabled={dirty || saving} title={notYet} className={secondaryButton}>Oznacz jako gotowy do realizacji</button>
            )}
            <button onClick={onArchive} className={secondaryButton}>Wycofaj</button>
          </>
        )}
      </div>
    </section>
  )
}

export default function QuoteEditorPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { refs, error: refsError, addCabinet } = useQuoteRefs()
  const [quote, setQuote] = useState<Quote | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [island, setIsland] = useState<Island | null>(null)
  const [groupMaterials, setGroupMaterials] = useState<GroupMaterials>({})
  const [accessoryPrices, setAccessoryPrices] = useState<Record<string, number>>({})
  const [materialColors, setMaterialColors] = useState<MaterialColors>({})
  const [offer, setOffer] = useState<OfferState>({ offer_mode: 'cost', offer_front_id: null, offer_group_fronts: {} })
  const [showGroups, setShowGroups] = useState(false)
  const [clients, setClients] = useState<Client[]>([])
  const [clientQuery, setClientQuery] = useState<string | null>(null)
  const closeClientListTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [activeClient, setActiveClient] = useState(-1)
  const [addingClient, setAddingClient] = useState(false)
  const [menuKey, setMenuKey] = useState<number | null>(null)
  const closeMenu = useCallback(() => setMenuKey(null), [])
  const [materialsKey, setMaterialsKey] = useState<number | null>(null)
  const [extrasKey, setExtrasKey] = useState<number | null>(null)
  const [panelsKey, setPanelsKey] = useState<number | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string; at?: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [picked, setPicked] = useState('')
  const [pickType, setPickType] = useState('')
  const [creating, setCreating] = useState(false)
  const [params] = useSearchParams()
  const [starting, setStarting] = useState(params.get('start') === '1')
  const [custom, setCustom] = useState<CustomCabinet[]>([])
  const [serviceRows, setServiceRows] = useState<ServiceRow[]>([])
  const [panelRows, setPanelRows] = useState<PanelRow[]>([])
  const [editingCustom, setEditingCustom] = useState<number | 'new' | null>(null)
  const [previewKey, setPreviewKey] = useState<number | null>(null)
  const [show3d, setShow3d] = useState(false)
  const { isCollapsed, toggle } = useCollapsedPanels()
  const [hoveredKey, setHoveredKey] = useState<number | null>(null)
  const [selectedKey, setSelectedKey] = useState<number | null>(null)
  const rowRefs = useRef(new Map<number, HTMLTableRowElement>())
  const [webgl] = useState(hasWebGL)
  const [confirmation, setConfirmation] = useState<ConfirmWordRequest | null>(null)
  const canCopy = usePermission('quotes.from_existing')
  const canPrice = usePermission('quotes.margin_discount')
  const canPrintOwn = usePermission('quotes.print_own')
  const canViewAll = usePermission('quotes.view_all')
  const canCustom = usePermission('quotes.custom_cabinet')
  const canExtras = usePermission('quotes.extra_accessories')
  const canServices = usePermission('quotes.extra_services')
  const canOverridePrices = usePermission('quotes.override_accessory_price')
  const grants = useGrants()
  const me = grants.email
  const production = moduleOn(grants, 'production')

  function load(q: Quote) {
    setQuote(q)
    setDraft(toDraft(q))
    setIsland(islandOf(q))
    setGroupMaterials(q.group_materials ?? {})
    setAccessoryPrices(q.accessory_prices ?? {})
    setOffer(offerOf(q))
    setMaterialColors(q.material_colors ?? {})
    setCustom(q.custom_cabinets ?? [])
    setServiceRows((q.services ?? []).map((s) => ({ ...serviceRowFields(s), key: newServiceKey() })))
    setPanelRows((q.panels ?? []).map(panelRowOf))
    const keys = q.items.map(() => key())
    setItems(
      q.items.map((i, n) => ({
        ...i,
        host_position: i.host_position ?? null,
        key: keys[n],
        height_text: i.height_mm === null ? '' : String(i.height_mm),
        width_text: i.width_mm != null ? String(i.width_mm) : '',
        depth_text: i.depth_mm != null ? String(i.depth_mm) : '',
        host_key: i.host_position ? (keys[i.host_position - 1] ?? null) : null,
      })),
    )
  }

  useEffect(() => {
    let ignore = false
    setQuote(null)
    setMessage(null)
    setLoadError(null)
    setPreviewKey(null)
    setShow3d(false)
    setPicked('')
    getQuote(id).then(
      (q) => !ignore && load(q),
      (e: Error) => !ignore && setLoadError(e.message),
    )
    return () => {
      ignore = true
    }
  }, [id])

  const dirty =
    !!quote &&
    !!draft &&
    JSON.stringify([draft, stripKeys(items), items.map(sizeTexts), islandFields(island), custom, groupMaterials, accessoryPrices, offer, materialColors, withoutKeys(serviceRows), withoutPanelKeys(panelRows)]) !==
      JSON.stringify([toDraft(quote), normalized(quote.items), quote.items.map(savedSizeTexts), islandFields(islandOf(quote)), quote.custom_cabinets ?? [], quote.group_materials ?? {}, quote.accessory_prices ?? {}, offerOf(quote), quote.material_colors ?? {}, (quote.services ?? []).map(serviceRowFields), (quote.panels ?? []).map(panelRowFields)])
  useConfirmLeave(dirty)

  useEffect(() => {
    listClients().then(setClients, () => setClients([]))
  }, [])

  useEffect(() => {
    const clear = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedKey(null)
    }
    window.addEventListener('keydown', clear)
    return () => window.removeEventListener('keydown', clear)
  }, [])

  if (loadError) return <p className="text-blad">{loadError}</p>
  if (refsError) return <p className="text-blad">Nie udało się wczytać słowników. Odśwież stronę.</p>
  if (!quote || !draft || !refs) return <p className="text-drewno-jasne">Ładowanie…</p>

  const readOnly = quote.status === 'archived' || quote.status === 'in_production' || quote.status === 'produced'
  const saves = quote.saves ?? []
  const locked = readOnly || saving
  const baseFields = { ...liveFields(draft, quote, null), group_materials: groupMaterials, accessory_prices: accessoryPrices, ...offer, material_colors: materialColors }
  const room = { width_mm: baseFields.room_width_mm, length_mm: baseFields.room_length_mm }
  const replaceProjectAccessory = (drawer: boolean, from: string, to: string) => {
    const result = replaceAccessory(items, custom, refs.cabinets, drawer, from, to)
    if (!result) return setMessage({ kind: 'error', text: 'Nie można zamienić akcesorium: ilość w jednej szafce przekroczyłaby 999 szt.' })
    setMessage(null)
    setItems(result.items)
    setCustom(result.custom)
    setAccessoryPrices(({ [from]: _from, [to]: _to, ...rest }) => rest)
  }
  const byId = new Map(refs.cabinets.map((c) => [c.id, c]))
  const legIds = legAccessoryIds(refs.accessories)
  const cabinetOf = (i: Item) => {
    const c = byId.get(i.cabinet_id)
    return c && effectiveCabinet(c, i)
  }
  const membersOf = (list: Item[]) =>
    list.flatMap((i) => {
      const c = cabinetOf(i)
      return c && i.island_side ? [{ key: i.key, side: i.island_side, box: c }] : []
    })
  const shownIsland = island ? clampIsland(island, islandLayout(island, membersOf(items)), room) : null
  const fields: QuoteFields = { ...baseFields, ...islandFields(shownIsland) }
  const shown = clampToRoom(items, room, byId)
  const projectMaterials = { carcass: fields.plate_category_id, back: fields.back_plate_id ?? null, front: fields.front_plate_id ?? null, drawer: fields.drawer_plate_id ?? null, back_mount: fields.back_mount }
  const materialsItem = items.find((i) => i.key === materialsKey)
  const materialsCabinet = materialsItem ? cabinetOf(materialsItem) : undefined
  const extrasItem = items.find((i) => i.key === extrasKey)
  const panelsItem = items.find((i) => i.key === panelsKey)
  const panelsCabinet = panelsItem ? cabinetOf(panelsItem) : undefined
  const frozenItem = (item: Item, c: Cabinet, panels: PanelSizes): Item => {
    const height = cabinetHeight({ ...c, item_height_mm: itemHeight(item) }, fields)
    const resolved = cabinetMaterials(fields, c.cabinet_type, item.materials, refs)
    const backPlate = resolved.parts[BACK_KEY] ?? resolved.back
    const mount = cabinetBack(resolved, refs.plates)
    const materials: ItemMaterials = {
      ...item.materials,
      ...(backPlate ? { parts: { ...item.materials?.parts, [BACK_KEY]: backPlate } } : {}),
      ...(mount !== 'hdf' ? { back_mount: mount } : {}),
      panels,
      panels_frozen: true,
    }
    const depth = c.cabinet_type === 'dishwasher' ? {} : { depth_mm: c.depth_mm, depth_text: String(c.depth_mm) }
    return { ...item, width_mm: c.width_mm, width_text: String(c.width_mm), ...depth, height_text: String(height), materials }
  }
  const restoredItem = (item: Item): Item => {
    const dictionary = byId.get(item.cabinet_id)
    if (!dictionary) return { ...item, materials: withoutPanels(item.materials) }
    const type = dictionary.cabinet_type
    let materials = withoutPanels(item.materials)
    const pinnedBack = materials.parts?.[BACK_KEY]
    if (pinnedBack) {
      const { [BACK_KEY]: _back, ...parts } = materials.parts!
      const unpinned: ItemMaterials = { ...materials, parts }
      if (!Object.keys(parts).length) delete unpinned.parts
      if (cabinetMaterials(fields, type, unpinned, refs).back === pinnedBack) materials = unpinned
    }
    if (materials.back_mount) {
      const { back_mount: _mount, ...rest } = materials
      if (cabinetBack(cabinetMaterials(fields, type, rest, refs), refs.plates) === materials.back_mount) materials = rest
    }
    const computedHeight = cabinetHeight({ ...dictionary, item_height_mm: null }, fields)
    return {
      ...item,
      materials,
      ...(item.width_mm === dictionary.width_mm ? { width_mm: undefined, width_text: '' } : {}),
      ...(item.depth_mm === dictionary.depth_mm ? { depth_mm: undefined, depth_text: '' } : {}),
      ...(projectHeight(type) && itemHeight(item) === computedHeight ? { height_text: '' } : {}),
    }
  }
  const itemModel = (item: Item, c: Cabinet) =>
    cabinetModelFor({ ...(itemCabinet(fields, item, refs, quote.frozen_prices) ?? c), materials: item.materials }, cabinetHeight({ ...c, item_height_mm: itemHeight(item) }, fields))
  const layout = shownIsland ? islandLayout(shownIsland, membersOf(shown)) : null
  const clientQueryText = draft.client_id ? '' : searchable(clientQuery ?? '')
  const clientDigits = (clientQuery ?? '').replace(/\D/g, '')
  const clientMatches = clientQueryText
    ? clients
        .filter((c) => searchable(`${c.name} ${c.phone} ${c.email}`).includes(clientQueryText) || (clientDigits.length > 0 && c.phone.replace(/\D/g, '').includes(clientDigits)))
        .slice(0, 8)
    : []
  const openClientList = (value: string) => {
    clearTimeout(closeClientListTimer.current)
    setClientQuery(draft.client_id || !value.trim() ? null : value)
    setActiveClient(-1)
  }
  const pickClient = (c: Client) => {
    set({ client_id: c.id, client_name: c.name, client_phone: c.phone, client_email: c.email, client_address: c.address })
    setClientQuery(null)
    setActiveClient(-1)
  }
  const onClientKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (clientQuery === null) {
        openClientList(draft.client_name)
        if (e.key === 'ArrowDown' && !draft.client_id && draft.client_name.trim()) setActiveClient(0)
        return
      }
      const last = clientMatches.length - 1
      setActiveClient((i) => (e.key === 'ArrowDown' ? Math.min(i + 1, last) : Math.max(i - 1, 0)))
    } else if (e.key === 'Enter' && clientMatches[activeClient]) {
      e.preventDefault()
      pickClient(clientMatches[activeClient])
    } else if (e.key === 'Escape' && clientQuery !== null) {
      e.stopPropagation()
      setClientQuery(null)
    }
  }
  const set = (patch: Partial<Draft>) => {
    setMessage(null)
    setDraft((d) => (d ? { ...d, ...patch } : d))
  }
  const setPlacement = (k: number, target: PlanTarget) =>
    setItems((list) =>
      list.map((i) =>
        i.key !== k ? i : 'island_side' in target ? { ...i, wall: null, offset_mm: null, island_side: target.island_side } : { ...i, ...target, island_side: null },
      ),
    )

  const placedOf = (list: Item[]): Placed[] =>
    list.flatMap((i) => {
      const c = cabinetOf(i)
      return c && i.wall && i.offset_mm !== null ? [{ wall: i.wall, offset_mm: i.offset_mm, width_mm: c.width_mm, depth_mm: c.depth_mm, layer: layerOf(c) }] : []
    })
  const rectOf = (i: Item) => {
    const c = cabinetOf(i)
    if (!c) return null
    if (i.wall && i.offset_mm !== null) return footprint({ wall: i.wall, offset_mm: i.offset_mm }, c, room)
    return (i.island_side && layout?.at.get(i.key)) || null
  }
  const baseRects = shown.map(rectOf)
  const hostOf = (i: Item) => shown.findIndex((x) => x.key === i.host_key)
  const rects = shown.map((i, n) => {
    const host = hostOf(i)
    const hostRect = host >= 0 ? baseRects[host] : null
    return hostRect ? footprintAt(hostRect.anchor, hostRect.rotation, cabinetOf(i)!) : baseRects[n]
  })
  const isTopper = (i: Item) => byId.get(i.cabinet_id)?.cabinet_type === 'topper'
  const overheadBottom = overheadBottomOf(shown.flatMap((i) => (byId.has(i.cabinet_id) ? [{ ...i, height_mm: itemHeight(i), cabinet: byId.get(i.cabinet_id)! }] : [])), fields, legIds)
  const overlaps = overlappingRects(shown.map((i, n) => (rects[n] && !isTopper(i) ? { rect: rects[n]!, layer: layerOf(byId.get(i.cabinet_id)!) } : null)))
  const canHost = (i: Item) => ['lower', 'upper', 'tall'].includes(byId.get(i.cabinet_id)?.cabinet_type ?? '')
  const freeHosts = (topper: Item | null, list: Item[]) => list.filter((h) => canHost(h) && !list.some((t) => t.host_key === h.key && t.key !== topper?.key))
  const islandRects = shown.flatMap((i, n) => (i.island_side && rects[n] ? [rects[n]!] : []))
  const wallFloorRects = shown.flatMap((i, n) => (i.wall && rects[n] && layerOf(byId.get(i.cabinet_id)!) !== 'upper' ? [{ ...rects[n]!, key: i.key }] : []))
  const narrow = layout && islandRects.length > 0 ? narrowPassages(layout.bounds, wallFloorRects, room) : []
  const passage = layout && islandRects.length > 0 ? narrowestPassage(layout.bounds, wallFloorRects, room) : null
  const passageTo = (b: Passage['between']) => (b.kind === 'wall' ? `ścianą ${WALL_LABELS[b.wall]}` : `szafką ${shown.findIndex((i) => i.key === b.key) + 1}`)
  const passageCm = (p: Passage) => `${Math.round(p.mm / 10)} cm — między wyspą a ${passageTo(p.between)}`
  const islandSides = new Set(shown.flatMap((i) => (i.island_side ? [i.island_side] : [])))
  const hasLowerCabinets = shown.some((i) => LOWER_LIKE.includes(byId.get(i.cabinet_id)?.cabinet_type ?? 'upper'))
  const islandHint = !shownIsland
    ? null
    : islandSides.size === 0
      ? hasLowerCabinets
        ? 'Wyspa jest pusta — w kolumnie „Miejsce” wybierz dla szafki dolnej „Wyspa – strona A” (albo B, C, D) albo przeciągnij ją na wyspę.'
        : 'Wyspa jest pusta — dodaj do projektu szafki dolne, a potem ustaw je na wyspie.'
      : islandSides.has('a') !== islandSides.has('c')
        ? `Strony A i C stoją plecami do siebie — po drugiej stronie wyspy możesz ustawić kolejny rząd (strona ${islandSides.has('a') ? 'C' : 'A'}).`
        : null
  const islandOverlap = shown.some((i, n) => i.island_side && overlaps.has(n))

  function wallSpot(c: Cabinet, others: Item[]) {
    return autoPlace({ width_mm: c.width_mm, depth_mm: c.depth_mm, layer: layerOf(c) }, placedOf(others), room, islandRects)
  }

  function newHeightText(type: CabinetType) {
    if (type !== 'tall' && type !== 'topper' && type !== 'overhead') return ''
    const lastOwn = [...shown].reverse().find((i) => byId.get(i.cabinet_id)?.cabinet_type === type)
    return lastOwn?.height_text ?? String(type === 'tall' ? DEFAULT_TALL_HEIGHT_MM : type === 'overhead' ? DEFAULT_OVERHEAD_HEIGHT_MM : DEFAULT_TOPPER_HEIGHT_MM)
  }
  const newCabinetHeight = (type: CabinetType) => cabinetHeight({ cabinet_type: type, item_height_mm: itemHeight({ height_text: newHeightText(type) }) }, fields)

  function add(cabinet: Cabinet) {
    const type = cabinet.cabinet_type
    const height_text = newHeightText(type)
    const base = { key: key(), cabinet_id: cabinet.id, island_side: null, height_mm: null, host_position: null, height_text, width_text: '', depth_text: '' }
    if (type === 'topper') {
      const hosts = freeHosts(null, shown)
      const host = hosts.find((h) => byId.get(h.cabinet_id)?.cabinet_type === 'upper') ?? hosts[0]
      setItems((list) => [...list, { ...base, wall: null, offset_mm: null, host_key: host?.key ?? null }])
    } else setItems((list) => [...list, { ...base, ...wallSpot(cabinet, shown), host_key: null }])
    setMessage(null)
  }

  function remove(k: number) {
    setItems((list) => list.filter((x) => x.key !== k).map((x) => (x.host_key === k ? { ...x, host_key: null } : x)))
  }

  function changePlace(item: Item, value: string) {
    if (isTopper(item)) {
      const host = value.startsWith('host:') ? Number(value.slice(5)) : null
      return setItems((list) => list.map((x) => (x.key === item.key ? { ...x, host_key: host } : x)))
    }
    const c = cabinetOf(item)!
    if (value === 'wall') setPlacement(item.key, wallSpot(c, shown.filter((i) => i.key !== item.key)))
    else if (ISLAND_SIDES.includes(value as IslandSide)) setPlacement(item.key, { island_side: value as IslandSide })
  }

  function addIsland() {
    setIsland({ x_mm: Math.round(room.width_mm / 2), y_mm: Math.round(room.length_mm / 2), rotation: 0 })
  }

  function removeIsland() {
    setIsland(null)
    setItems((list) => list.map((i) => (i.island_side ? { ...i, island_side: null } : i)))
  }

  const moveIsland = ([x, y]: [number, number]) =>
    setIsland((v) => (v ? clampIsland({ ...v, x_mm: x, y_mm: y }, islandLayout({ ...v, x_mm: x, y_mm: y }, membersOf(shown)), room) : v))
  const moveIslandEdge = (edge: { x?: number; y?: number }) => {
    if (!shownIsland || !layout) return
    const { bounds } = layout
    moveIsland([shownIsland.x_mm + (edge.x ?? bounds.x) - bounds.x, shownIsland.y_mm + (edge.y ?? bounds.y) - bounds.y])
  }
  const centreIsland = () => layout && moveIslandEdge({ x: (room.width_mm - layout.bounds.w) / 2, y: (room.length_mm - layout.bounds.h) / 2 })
  const turnIsland = () => setIsland((v) => (v ? { ...v, rotation: v.rotation === 90 ? 0 : 90 } : v))

  function selectFromView(key: number | null) {
    setSelectedKey(key)
    if (key !== null) rowRefs.current.get(key)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }

  function moveFrom3d(key: number, point: [number, number]) {
    const item = planItems.find((p) => p.key === key)
    if (!item || item.layer === 'topper') return
    const side = dockAt(point, item)
    setPlacement(key, side ? { island_side: side } : placeAt(point, item))
  }

  function placeAt(point: [number, number], item: PlanItem) {
    const others = planItems.flatMap((p) => (p.key !== item.key && p.rect && p.layer !== 'topper' ? [{ rect: p.rect, layer: p.layer }] : []))
    return snapToNeighbours(snapToWall(point, item.box, room), item.box, item.layer, others, room)
  }

  function dockAt(point: [number, number], item: PlanItem): IslandSide | null {
    if (!shownIsland || !LOWER_LIKE.includes(byId.get(shown.find((i) => i.key === item.key)?.cabinet_id ?? '')?.cabinet_type ?? 'upper')) return null
    const without = islandLayout(shownIsland, membersOf(shown).filter((m) => m.key !== item.key))
    const b = without.bounds
    const m = ISLAND_DOCK_MARGIN_MM
    const inside = point[0] >= b.x - m && point[0] <= b.x + b.w + m && point[1] >= b.y - m && point[1] <= b.y + b.h + m
    return inside ? nearestSide(shownIsland, without, point) : null
  }


  const reporter = (at?: string) => (m: { kind: 'ok' | 'error'; text: string }) => setMessage({ ...m, at })

  async function save(at?: string) {
    const report = reporter(at)
    for (const [n, i] of items.entries()) {
      const type = byId.get(i.cabinet_id)?.cabinet_type
      if (!type) continue
      if (i.width_text.trim() !== '' && sizeIn(i.width_text, CABINET_WIDTH) === undefined) {
        return report({ kind: 'error', text: `Szerokość szafki ${n + 1}: od ${CABINET_WIDTH.min} do ${CABINET_WIDTH.max} mm` })
      }
      if (type !== 'dishwasher' && i.depth_text.trim() !== '' && sizeIn(i.depth_text, CABINET_DEPTH) === undefined) {
        return report({ kind: 'error', text: `Głębokość szafki ${n + 1}: od ${CABINET_DEPTH.min} do ${CABINET_DEPTH.max} mm` })
      }
      const range = OWN_HEIGHT[type]
      const h = itemHeight(i)
      if (projectHeight(type) && i.height_text.trim() === '') continue
      if (h === null || h < range.min || h > range.max) {
        return report({ kind: 'error', text: `Wysokość ${range.label} nr ${n + 1}: od ${range.min} do ${range.max} mm` })
      }
    }
    const result = validate(draft!, shownIsland, quote!.services_vat_rate ?? 23)
    if ('error' in result) return report({ kind: 'error', text: result.error })
    const services = validateServices(serviceRows, (id) => refs!.services?.find((s) => s.id === id)?.name)
    if ('error' in services) return report({ kind: 'error', text: services.error })
    const panels = validatePanels(panelRows)
    if ('error' in panels) return report({ kind: 'error', text: panels.error })
    const knownAccessories = new Set(refs!.accessories.map((a) => a.id))
    const knownDrawers = new Set(refs!.drawers.map((d) => d.id))
    const resolved =
      items.every((i) => byId.has(i.cabinet_id) && [...(i.extra_accessories ?? []), ...(i.drawer_accessories ?? [])].every((x) => knownAccessories.has(x.accessory_id))) &&
      custom.every((c) => c.accessories.every((a) => knownAccessories.has(a.accessory_id)) && c.drawers.every((d) => knownDrawers.has(d.drawer_id)))
    const sentPrices = resolved ? pruneAccessoryPrices(accessoryPrices, accessoriesFor(fields, stripKeys(items), refs!, quote!.frozen_prices, custom).map((a) => a.accessory_id)) : accessoryPrices
    setSaving(true)
    try {
      load(await saveQuote(quote!.id, { ...result.value, group_materials: groupMaterials, accessory_prices: sentPrices, ...offer, material_colors: materialColors }, stripKeys(clampToRoom(items, { width_mm: result.value.room_width_mm, length_mm: result.value.room_length_mm }, byId)), custom, services.value, panels.value))
      report({ kind: 'ok', text: 'Zapisano' })
    } catch (e) {
      report({ kind: 'error', text: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  function archive(at?: string) {
    setConfirmation({
      title: 'Wycofać projekt?',
      message: `Aby wycofać „${quote!.name}”, wpisz`,
      warning: dirty ? 'Niezapisane zmiany zostaną utracone. Wycofanego projektu nie można zmieniać.' : 'Wycofanego projektu nie można zmieniać — można go tylko skopiować jako nowy.',
      word: 'Wycofaj',
      onConfirm: async () => {
        try {
          await archiveQuote(quote!.id)
          load(await getQuote(quote!.id))
        } catch (e) {
          reporter(at)({ kind: 'error', text: (e as Error).message })
        }
      },
    })
  }

  async function changeState(action: (id: string) => Promise<void>, at?: string) {
    try {
      await action(quote!.id)
      load(await getQuote(quote!.id))
    } catch (e) {
      reporter(at)({ kind: 'error', text: (e as Error).message })
    }
  }

  async function copy(at?: string) {
    if (dirty && !window.confirm('Masz niezapisane zmiany. Kopia powstanie z ostatniej zapisanej wersji projektu. Kontynuować?')) return
    try {
      navigate(`/admin/projekty/${await copyQuote(quote!.id)}`)
    } catch (e) {
      reporter(at)({ kind: 'error', text: (e as Error).message })
    }
  }

  const plate = pricedPlate(fields, refs, quote.frozen_prices)
  const activeCabinets = refs.cabinets.filter((c) => c.is_active && c.listed).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  const activeOrCurrent = <T extends { id: string; name: string; is_active: boolean }>(list: T[], current: string) =>
    list.filter((x) => x.is_active || x.id === current).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  const isBoard = (id: string) => refs.plates.some((p) => p.id === id && p.kind !== 'hdf')
  const boardBack = isBoard(draft.back_plate_id)
  const changeBack = (id: string) => {
    set(isBoard(id) ? { back_plate_id: id } : { back_plate_id: id, back_mount: 'overlay' })
    setGroupMaterials((g) => withoutStaleMounts(g, id || null, refs.plates))
  }

  const planItems: PlanItem[] = shown.flatMap((item, i) => {
    const c = cabinetOf(item)
    if (!c) return []
    return [
      {
        key: item.key,
        number: i + 1,
        label: c.name,
        box: c,
        layer: layerOf(c),
        placement: item.wall && item.offset_mm !== null ? { wall: item.wall, offset_mm: item.offset_mm } : null,
        rect: rects[i],
        overlap: overlaps.has(i),
        host_layer: hostOf(item) >= 0 ? layerOf(byId.get(shown[hostOf(item)].cabinet_id)!) : undefined,
      },
    ]
  })

  const text = (k: keyof Draft, id: string, label: string, extra: { inputMode?: 'numeric' | 'decimal'; onChange?: (v: string) => void } = {}) => (
    <Field id={id} label={label}>
      <input
        id={id}
        value={draft[k]}
        inputMode={extra.inputMode}
        disabled={locked}
        onChange={(e) => (extra.onChange ?? ((v: string) => set({ [k]: v })))(e.target.value)}
        className={inputClass}
      />
    </Field>
  )
  const servicePrice = (k: (typeof SERVICE_PRICES)[number][0], id: string, label: string) => {
    const gross = grossFromInput(draft[k], quote.services_vat_rate ?? 23)
    return (
      <div>
        {text(k, id, label, { inputMode: 'decimal' })}
        {gross !== null && <p className="mt-1 text-xs text-drewno-jasne">{`brutto ${formatPrice(gross)}`}</p>}
      </div>
    )
  }

  const notice = message && (
    <p role={message.kind === 'error' ? 'alert' : 'status'} className={`text-sm ${message.kind === 'error' ? 'text-blad' : 'text-drewno-jasne'}`}>
      {message.text}
    </p>
  )
  const actionBar = (label: string) => (
    <ProjectActions
      label={label}
      quote={quote}
      saves={saves}
      dirty={dirty}
      saving={saving}
      readOnly={readOnly}
      canOffer={canViewAll || (canPrintOwn && quote.author === me)}
      canCopy={canCopy}
      production={production}
      onSave={() => save(label)}
      onCopy={() => copy(label)}
      onComplete={() => changeState(completeQuote, label)}
      onReopen={() => changeState(reopenQuote, label)}
      onStart={() => setStarting(true)}
      onArchive={() => archive(label)}
    />
  )

  return (
    <section className="flex flex-col gap-4">
      {actionBar('Akcje projektu')}
      <div className={`${card} flex flex-wrap items-end gap-3`}>
        <Field id="quote-price-date" label="Data cen materiałów">
          <input
            id="quote-price-date"
            type="date"
            value={draft.price_date}
            disabled={locked}
            onChange={(e) => set({ price_date: e.target.value })}
            className={`${inputClass} w-44`}
          />
        </Field>
        <p className="pb-2 text-xs text-drewno-jasne">Akcesoria, płyta i blat liczą się według cen obowiązujących tego dnia — można podać datę wsteczną.</p>
      </div>
      {(quote.status === 'in_production' || quote.status === 'produced') && (
        <p className="rounded-lg border border-slad bg-bez p-3 text-sm">
          {`Projekt w realizacji od ${formatDate(quote.production_started_at ?? quote.created_at)} — edycja zablokowana. `}
          {production && <Link to={`/admin/realizacje/${quote.id}`} className="text-akcent hover:underline">Otwórz realizację</Link>}
        </p>
      )}
      {quote.status === 'archived' && (
        <p className="rounded-lg border border-slad bg-bez p-3 text-sm">
          {`Projekt wycofany (${formatDate(quote.archived_at ?? quote.created_at)}) — tylko do odczytu.${canCopy ? ' Użyj „Kopiuj jako nowy”, aby na jego podstawie przygotować nowy projekt.' : ''}`}
        </p>
      )}
      {quote.status === 'completed' && (
        <p className="rounded-lg border border-slad bg-bez p-3 text-sm">{`Projekt gotowy do realizacji od ${formatDate(quote.completed_at ?? quote.created_at)} — możesz go dalej edytować.`}</p>
      )}
      {message?.at !== BOTTOM_ACTIONS && notice}

      <div className="flex flex-col gap-4">
        <section className={`${card} flex flex-col gap-3`}>
          <PanelTitle id="project" name="Dane projektu" collapsed={isCollapsed('project')} onToggle={() => toggle('project')} hint={draft.client_name || undefined} />
          <div id={panelBodyId('project')} hidden={isCollapsed('project')} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {text('name', 'quote-name', 'Nazwa projektu')}
            <div className="relative">
              <Field id="quote-client" label="Klient">
                <input
                  id="quote-client"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={clientQuery !== null}
                  aria-controls="quote-client-options"
                  aria-activedescendant={clientMatches[activeClient] ? `quote-client-option-${activeClient}` : undefined}
                  value={draft.client_name}
                  disabled={locked}
                  autoComplete="off"
                  onChange={(e) => {
                    set({ client_name: e.target.value })
                    openClientList(e.target.value)
                  }}
                  onFocus={(e) => openClientList(e.target.value)}
                  onKeyDown={onClientKey}
                  onBlur={() => {
                    closeClientListTimer.current = setTimeout(() => setClientQuery(null), 150)
                  }}
                  className={inputClass}
                />
              </Field>
              {clientMatches.length > 0 ? (
                <ul id="quote-client-options" role="listbox" aria-label="Klienci z bazy" className="absolute z-20 mt-1 w-full rounded-md border border-slad bg-pole shadow-lg">
                  {clientMatches.map((c, n) => (
                    <li
                      key={c.id}
                      id={`quote-client-option-${n}`}
                      role="option"
                      aria-selected={n === activeClient}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveClient(n)}
                      onClick={() => pickClient(c)}
                      className={`cursor-pointer px-3 py-1.5 text-sm hover:bg-bez ${n === activeClient ? 'bg-bez' : ''}`}
                    >
                      {c.phone ? `${c.name} · ${c.phone}` : c.name}
                    </li>
                  ))}
                </ul>
              ) : (
                clientQueryText && <p className="absolute z-20 mt-1 w-full rounded-md border border-slad bg-pole px-3 py-1.5 text-sm text-drewno-jasne shadow-lg">Brak klienta w bazie</p>
              )}
              {!readOnly && (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  {draft.client_id ? (
                    <>
                      <span className="rounded bg-bez px-1.5 py-0.5 text-drewno-jasne">z bazy klientów</span>
                      <button onClick={() => set({ client_id: '' })} className="text-akcent hover:underline">Odłącz od bazy</button>
                    </>
                  ) : (
                    <button onClick={() => setAddingClient(true)} disabled={locked} className="text-akcent hover:underline disabled:opacity-60">Dodaj do bazy klientów…</button>
                  )}
                </div>
              )}
              {addingClient && !readOnly && (
                <NewClientDialog
                  initial={{ name: draft.client_name, phone: draft.client_phone, email: draft.client_email, address: draft.client_address }}
                  clients={clients}
                  onLink={(c, created) => {
                    if (created) setClients((list) => [...list, c])
                    pickClient(c)
                    setAddingClient(false)
                  }}
                  onClose={() => setAddingClient(false)}
                />
              )}
            </div>
            {text('client_phone', 'quote-phone', 'Telefon')}
            {text('client_email', 'quote-email', 'E-mail')}
            <div className="sm:col-span-2">
              <Field id="quote-address" label="Adres">
                <textarea id="quote-address" rows={3} value={draft.client_address} disabled={locked} onChange={(e) => set({ client_address: e.target.value })} className={inputClass} />
              </Field>
            </div>
            {(['start_date', 'due_date'] as const).map((k) => (
              <Field key={k} id={`quote-${k}`} label={k === 'start_date' ? 'Data rozpoczęcia' : 'Termin ukończenia'}>
                <input id={`quote-${k}`} type="date" value={draft[k]} disabled={locked} onChange={(e) => set({ [k]: e.target.value })} className={inputClass} />
              </Field>
            ))}
            {(quote.status === 'active' || quote.status === 'completed') && (
              <div className="sm:col-span-2">
                <EstimateHint quote={quote} refs={refs} startDate={draft.start_date} dueDate={draft.due_date} />
              </div>
            )}
          </div>
        </section>
        <section className={`${card} flex flex-col gap-3`}>
          <PanelTitle id="settings" name="Ustawienia projektu" collapsed={isCollapsed('settings')} onToggle={() => toggle('settings')} />
          <div id={panelBodyId('settings')} hidden={isCollapsed('settings')} className="flex flex-col gap-3">
          <SettingsGroup title="Materiały">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {([['plate_category_id', 'quote-plate', 'carcass', '— bez płyty —'], ['back_plate_id', 'quote-back', 'back', '— nie liczyć —'], ['front_plate_id', 'quote-front', 'front', '— nie liczyć —'], ['drawer_plate_id', 'quote-drawer', 'drawer', '— jak korpus —']] as const).map(([k, id, role, none]) => (
                <Field key={k} id={id} label={ROLE_LABELS[role]}>
                  <select id={id} value={draft[k]} disabled={locked} onChange={(e) => (k === 'back_plate_id' ? changeBack(e.target.value) : set({ [k]: e.target.value }))} className={inputClass}>
                    <option value="">{none}</option>
                    {activeOrCurrent(refs.plates.filter((p) => fitsRole(p, role) || p.id === draft[k]), draft[k]).sort(plateOrder(role)).map((p) => (
                      <option key={p.id} value={p.id}>{`${p.name} · ${formatPrice(pricedPlate({ plate_category_id: p.id, price_date: fields.price_date }, refs)!.price)}/m² netto`}</option>
                    ))}
                  </select>
                  {role !== 'drawer' && <ColorPick label={ROLE_LABELS[role]} role={role} value={materialColors.project?.[role]} disabled={locked} onChange={(c) => setMaterialColors((m) => withColor(m, 'project', role, c))} />}
                </Field>
              ))}
              {boardBack && (
                <Field id="quote-back-mount" label="Montaż pleców">
                  <select id="quote-back-mount" value={draft.back_mount} disabled={locked} onChange={(e) => set({ back_mount: e.target.value })} className={inputClass}>
                    <option value="overlay">Nakładane</option>
                    <option value="inset">Wpuszczane</option>
                  </select>
                </Field>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{text('plate_waste_pct', 'quote-plate-waste', 'Zapas płyty (%)', { inputMode: 'decimal' })}</div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => setShowGroups((v) => !v)}
                aria-expanded={showGroups}
                className="flex items-center gap-2 rounded-md bg-akcent px-4 py-2 font-medium text-na-akcencie shadow-sm hover:brightness-110"
              >
                <ChevronDownIcon className={`h-5 w-5 transition-transform ${showGroups ? '' : '-rotate-90'}`} />
                {showGroups ? 'Ukryj materiały według grup' : 'Materiały według grup'}
              </button>
              <span className="text-sm text-drewno-jasne">
                {Object.keys(groupMaterials).length > 0 ? 'ustawione dla części grup' : 'inne materiały dla dolnych, górnych, słupków, nadstawek lub pawlaczy'}
              </span>
            </div>
            {showGroups && <GroupMaterialsTable groups={groupMaterials} project={projectMaterials} plates={refs.plates} disabled={locked} onChange={setGroupMaterials} colors={materialColors} onColorsChange={setMaterialColors} />}
          </SettingsGroup>
          <SettingsGroup title="Wysokości">
            <div className="grid gap-3 sm:grid-cols-3">
              {text('lower_height_mm', 'quote-lower', 'Wysokość szafek dolnych (mm)', { inputMode: 'numeric' })}
              {text('upper_height_mm', 'quote-upper', 'Wysokość szafek górnych (mm)', { inputMode: 'numeric' })}
              {text('plinth_height_mm', 'quote-plinth', 'Cokół — wysokość (mm)', { inputMode: 'numeric' })}
            </div>
          </SettingsGroup>
          <SettingsGroup title="Blat">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field id="quote-worktop" label="Blat">
                <select id="quote-worktop" value={draft.worktop_category_id} disabled={locked} onChange={(e) => set({ worktop_category_id: e.target.value })} className={inputClass}>
                  <option value="">— bez blatu —</option>
                  {activeOrCurrent(refs.worktops, draft.worktop_category_id).map((w) => (
                    <option key={w.id} value={w.id}>{`${w.name} · ${formatPrice(pricedWorktop({ worktop_category_id: w.id, price_date: fields.price_date }, refs)!.price)}/mb netto`}</option>
                  ))}
                </select>
              </Field>
              {text('worktop_m', 'quote-worktop-m', 'Blat (m bieżące)', { inputMode: 'decimal' })}
              {text('worktop_joints', 'quote-worktop-joints', 'Łączenia blatów (szt.)', { inputMode: 'numeric' })}
            </div>
          </SettingsGroup>
          <SettingsGroup title="Usługi">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {servicePrice('edge_banding_price', 'quote-edge-banding', 'Oklejanie – usługa (zł/mb)')}
              {servicePrice('pvc_edge_price', 'quote-pvc-edge', 'Obrzeże PCV (zł/mb)')}
              {servicePrice('panel_cutting_price', 'quote-cutting', 'Cięcie (zł/szt.)')}
              {servicePrice('worktop_joint_price', 'quote-worktop-joint', 'Łączenie blatów — pasówka (zł/szt.)')}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {servicePrice('thick_banding_price', 'quote-thick-banding', 'Oklejanie 36 mm (zł/mb)')}
              {text('thick_banding_m', 'quote-thick-banding-m', 'Oklejanie 36 mm — ilość (mb)', { inputMode: 'decimal' })}
              {servicePrice('panel_gluing_price', 'quote-gluing', 'Sklejanie formatek (zł/m²)')}
              {text('panel_gluing_m2', 'quote-gluing-m2', 'Sklejanie formatek — ilość (m²)', { inputMode: 'decimal' })}
            </div>
          </SettingsGroup>
          <SettingsGroup title="Oferta">
            <OfferSettings value={offer} fronts={refs.offerFronts ?? []} disabled={locked} onChange={setOffer} />
          </SettingsGroup>
          </div>
        </section>
      </div>

      <section className={`${card} flex flex-col gap-3`}>
        <div className="flex flex-wrap items-end gap-3">
          <PanelTitle id="cabinets" name="Szafki" className="mr-auto self-center" collapsed={isCollapsed('cabinets')} onToggle={() => toggle('cabinets')} hint={cabinetCount(shown.length + custom.length)} />
          {!readOnly && !isCollapsed('cabinets') && (
            <>
              <Field id="quote-pick-type" label="Typ szafki">
                <select
                  id="quote-pick-type"
                  value={pickType}
                  onChange={(e) => {
                    setPickType(e.target.value)
                    if (e.target.value && byId.get(picked)?.cabinet_type !== e.target.value) setPicked('')
                  }}
                  className={inputClass}
                >
                  <option value="">Wszystkie typy</option>
                  {CABINET_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </Field>
              <Field id="quote-pick" label="Szafka ze słownika">
                <select id="quote-pick" value={picked} onChange={(e) => setPicked(e.target.value)} className={`${inputClass} min-w-56`}>
                  <option value="">— wybierz —</option>
                  {activeCabinets.filter((c) => !pickType || c.cabinet_type === pickType).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </Field>
              <button onClick={() => picked && add(byId.get(picked)!)} disabled={!picked} className={primaryButton}>Dodaj do projektu</button>
              <button onClick={() => setCreating(true)} className={secondaryButton}>Nowa szafka</button>
              {canCustom && <button onClick={() => setEditingCustom('new')} className={secondaryButton}>Element dodatkowy</button>}
            </>
          )}
        </div>
        <div id={panelBodyId('cabinets')} hidden={isCollapsed('cabinets')} className="flex flex-col gap-3">
        <div className="overflow-x-auto">
          <table aria-label="Szafki w projekcie" className="block w-full text-left md:table">
            <thead className="hidden border-b border-slad text-sm text-drewno-jasne md:table-header-group">
              <tr>
                <th className="p-2 font-normal">#</th>
                <th className="p-2 font-normal">Szafka</th>
                <th className="p-2 font-normal">Typ</th>
                <th className="p-2 font-normal">Wymiary (mm)</th>
                <th className="p-2 font-normal">Miejsce</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {shown.map((item, i) => {
                const dictionary = byId.get(item.cabinet_id)
                if (!dictionary) return null
                const c = effectiveCabinet(dictionary, item)
                const n = i + 1
                const frozenPanels = !!item.materials?.panels_frozen
                const open = previewKey === item.key
                const rowModel = frozenPanels || open ? itemModel(item, c) : null
                const sizeInput = (label: string, aria: string, k: 'width_text' | 'depth_text', placeholder: number, range: { min: number; max: number }) => (
                  <label className="flex items-center gap-1">
                    <span className="text-xs text-drewno-jasne">{label}</span>
                    <input
                      aria-label={aria}
                      inputMode="numeric"
                      value={item[k]}
                      placeholder={String(placeholder)}
                      title={frozenPanels ? FROZEN_HINT : 'Puste = wymiar ze słownika'}
                      disabled={locked || frozenPanels}
                      onChange={(e) => {
                        const v = e.target.value
                        const mm = k === 'width_text' ? 'width_mm' : 'depth_mm'
                        setItems((l) => l.map((x) => (x.key === item.key ? { ...x, [k]: v, [mm]: sizeIn(v, range) } : x)))
                      }}
                      className="w-16 rounded-md border border-slad bg-pole px-1 py-0.5 text-sm"
                    />
                  </label>
                )
                const previewCabinet = open ? (itemCabinet(fields, item, refs, quote.frozen_prices) ?? pricedCabinet(c, refs, fields.price_date, quote.frozen_prices)) : null
                const previewModel = previewCabinet && rowModel
                const hasDrawers = cabinetDrawers(c.sections).length > 0
                const slideLimit = item.slide_mm ?? null
                const autoSlide = previewCabinet && hasDrawers ? longestSlide(cabinetSpec(previewCabinet)) : undefined
                return (
                  <Fragment key={item.key}>
                    <tr
                      ref={(el) => {
                        if (el) rowRefs.current.set(item.key, el)
                        else rowRefs.current.delete(item.key)
                      }}
                      aria-selected={selectedKey === item.key}
                      data-highlighted={hoveredKey === item.key}
                      onMouseEnter={() => setHoveredKey(item.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      onClick={(e) => {
                        if (!(e.target as Element).closest('button, input, select, a')) setSelectedKey(item.key)
                      }}
                      className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slad/50 py-2 transition-colors md:table-row ${
                        selectedKey === item.key ? 'bg-akcent/15 shadow-[inset_4px_0_0_var(--color-akcent)]' : hoveredKey === item.key ? 'bg-akcent/10' : ''
                      }`}
                    >
                      <td className="text-sm tabular-nums text-drewno-jasne md:p-2">{n}</td>
                      <td className="font-medium md:p-2 md:font-normal">
                        {c.name}
                        <div className="mt-1 flex flex-wrap gap-1 empty:hidden">
                          {(item.width_mm != null || item.depth_mm != null) && <span className="rounded bg-bez px-1.5 py-0.5 text-xs text-drewno-jasne">własne wymiary</span>}
                          {!c.listed && <span className="rounded bg-bez px-1.5 py-0.5 text-xs text-drewno-jasne">tylko w projekcie</span>}
                          {Object.keys(item.materials ?? {}).some((k) => !OWN_MATERIAL_KEYS.includes(k as keyof ItemMaterials)) && <span className="rounded bg-bez px-1.5 py-0.5 text-xs text-drewno-jasne">własne materiały</span>}
                          {item.materials?.edges && <span className="rounded bg-bez px-1.5 py-0.5 text-xs text-drewno-jasne">własne okleiny</span>}
                          {frozenPanels && <span className="whitespace-nowrap rounded bg-bez px-1.5 py-0.5 text-xs text-drewno-jasne">własne formatki</span>}
                          {frozenPanels && rowModel && oversizePanels(rowModel, c).length > 0 && <span className="whitespace-nowrap rounded bg-blad/10 px-1.5 py-0.5 text-xs text-blad">formatka większa niż szafka</span>}
                          {item.visible_sides && <span className="whitespace-nowrap rounded bg-bez px-1.5 py-0.5 text-xs text-drewno-jasne">{`widoczny bok: ${SIDE_NAMES[item.visible_sides]}`}</span>}
                          {hasDrawers && slideLimit !== null && <span className="whitespace-nowrap rounded bg-bez px-1.5 py-0.5 text-xs text-drewno-jasne">{`prowadnice ${slideLimit}`}</span>}
                          {(item.own_accessories || extrasLabel(item.extra_accessories)) && (
                            <span className="whitespace-nowrap rounded bg-bez px-1.5 py-0.5 text-xs text-drewno-jasne">{item.own_accessories ? 'zmienione akcesoria' : extrasLabel(item.extra_accessories)}</span>
                          )}
                          {item.own_drawer_accessories && <span className="whitespace-nowrap rounded bg-bez px-1.5 py-0.5 text-xs text-drewno-jasne">zmienione akcesoria szuflad</span>}
                        </div>
                      </td>
                      <td className="text-sm md:p-2">{typeLabel(c.cabinet_type)}</td>
                      <td className="text-sm tabular-nums md:p-2">
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          {sizeInput('Szer.', `Szerokość szafki ${n}`, 'width_text', dictionary.width_mm, CABINET_WIDTH)}
                          {c.cabinet_type === 'dishwasher' ? (
                            <span className="flex items-center gap-1">
                              <span className="text-xs text-drewno-jasne">Gł.</span>
                              {c.depth_mm}
                            </span>
                          ) : (
                            sizeInput('Gł.', `Głębokość szafki ${n}`, 'depth_text', dictionary.depth_mm, CABINET_DEPTH)
                          )}
                          <label className="flex items-center gap-1">
                            <span className="text-xs text-drewno-jasne">Wys.</span>
                            <input
                              aria-label={`Wysokość szafki ${n}`}
                              inputMode="numeric"
                              value={item.height_text}
                              placeholder={projectHeight(c.cabinet_type) ? String(cabinetHeight(c, fields)) : undefined}
                              title={frozenPanels ? FROZEN_HINT : projectHeight(c.cabinet_type) ? 'Puste = wysokość z ustawień projektu' : undefined}
                              disabled={locked || frozenPanels}
                              onChange={(e) => setItems((l) => l.map((x) => (x.key === item.key ? { ...x, height_text: e.target.value } : x)))}
                              className="w-16 rounded-md border border-slad bg-pole px-1 py-0.5 text-sm"
                            />
                          </label>
                        </span>
                        {frozenPanels && <p className="mt-1 text-xs text-drewno-jasne">{FROZEN_HINT}</p>}
                      </td>
                      <td className="text-sm md:p-2">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 md:flex-nowrap">
                          {!readOnly && c.cabinet_type === 'topper' && (
                            <select
                              disabled={locked}
                              aria-label={`Miejsce szafki ${n}`}
                              value={item.host_key !== null && hostOf(item) >= 0 ? `host:${item.host_key}` : ''}
                              onChange={(e) => changePlace(item, e.target.value)}
                              className="w-36 shrink-0 rounded-md border border-slad bg-pole px-1 py-0.5 text-xs"
                            >
                              <option value="">— wybierz —</option>
                              {freeHosts(item, shown).map((h) => (
                                <option key={h.key} value={`host:${h.key}`}>{`Na szafce ${shown.indexOf(h) + 1}`}</option>
                              ))}
                            </select>
                          )}
                          {!readOnly && c.cabinet_type !== 'topper' && (
                            <select
                              disabled={locked}
                              aria-label={`Miejsce szafki ${n}`}
                              value={item.wall ? 'wall' : (item.island_side ?? '')}
                              onChange={(e) => changePlace(item, e.target.value)}
                              className="w-36 shrink-0 rounded-md border border-slad bg-pole px-1 py-0.5 text-xs"
                            >
                              {!item.wall && !item.island_side && <option value="">— wybierz —</option>}
                              <option value="wall">Przy ścianie</option>
                              {shownIsland &&
                                LOWER_LIKE.includes(c.cabinet_type) &&
                                ISLAND_SIDES.map((side) => (
                                  <option key={side} value={side}>{`Wyspa – strona ${SIDE_LABELS[side]}`}</option>
                                ))}
                            </select>
                          )}
                          <span data-offset-mm={item.offset_mm ?? undefined} className={`whitespace-nowrap ${overlaps.has(i) ? 'text-blad' : readOnly ? '' : 'text-xs text-drewno-jasne'}`}>{placementLabel(item, shown)}</span>
                        </div>
                      </td>
                      <td className="w-full md:w-auto md:p-2">
                        <div className="flex flex-wrap gap-1 md:flex-nowrap md:justify-end md:whitespace-nowrap">
                          <button onClick={() => setPreviewKey(open ? null : item.key)} aria-expanded={open} className={secondaryButton}>{open ? 'Ukryj podgląd' : 'Podgląd'}</button>
                          {!readOnly && (
                            <>
                              <RowMenu
                                label="Edytuj"
                                ariaLabel={`Edytuj szafkę ${n}`}
                                open={menuKey === item.key}
                                onToggle={() => setMenuKey((k) => (k === item.key ? null : item.key))}
                                onClose={closeMenu}
                                actions={[
                                  { label: 'Materiały', ariaLabel: `Materiały szafki ${n}`, run: () => setMaterialsKey(item.key) },
                                  ...(c.cabinet_type !== 'dishwasher' ? [{ label: 'Formatki', ariaLabel: `Formatki szafki ${n}`, run: () => setPanelsKey(item.key) }] : []),
                                  ...(canExtras ? [{ label: 'Akcesoria', ariaLabel: `Akcesoria szafki ${n}`, run: () => setExtrasKey(item.key) }] : []),
                                ]}
                              />
                              <button aria-label={`Przesuń w górę szafkę ${n}`} disabled={i === 0} onClick={() => setItems((l) => swap(l, i, i - 1))} className={iconButton}>↑</button>
                              <button aria-label={`Przesuń w dół szafkę ${n}`} disabled={i === items.length - 1} onClick={() => setItems((l) => swap(l, i, i + 1))} className={iconButton}>↓</button>
                              <button aria-label={`Usuń szafkę ${n}`} onClick={() => remove(item.key)} className={iconButton}>✕</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    {previewCabinet && previewModel && (
                      <tr className="block md:table-row">
                        <td colSpan={6} className="block bg-bez/40 p-3 md:table-cell">
                          <div className="mx-auto max-w-xl">
                            <CabinetPreview model={previewModel} label={`Podgląd: ${c.name}`} vatOf={accessoryVatOf(refs.accessories)} cabinet={previewCabinet} legs={legsOf(previewCabinet, legIds, legHeightOf(fields.plinth_height_mm))} plate={plate} inQuote panels={cabinetPanelsFor(fields, item, refs, quote.frozen_prices)} colors={partColors(previewModel.parts, colorsFor(materialColors, c.cabinet_type), item.visible_sides, item.materials?.side_color)}
                              slideControl={
                                hasDrawers && (autoSlide !== undefined || slideLimit !== null) ? (
                                  <SlideLimit
                                    auto={autoSlide}
                                    value={slideLimit}
                                    disabled={locked || frozenPanels}
                                    title={frozenPanels ? FROZEN_HINT : undefined}
                                    onChange={(slide_mm) => setItems((l) => l.map((x) => (x.key === item.key ? { ...x, slide_mm } : x)))}
                                  />
                                ) : undefined
                              }
                            />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
              {items.length === 0 && (
                <tr className="block md:table-row">
                  <td colSpan={6} className="block p-4 text-center text-sm text-drewno-jasne md:table-cell">Brak szafek — dodaj je ze słownika albo utwórz nową.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {overlaps.size > 0 && (
          <p className="text-sm text-blad">{`Nachodzą na siebie szafki: ${[...overlaps].sort((a, b) => a - b).map((i) => i + 1).join(', ')}`}</p>
        )}
        {custom.length > 0 && (
          <div className="overflow-x-auto">
            <h3 className="mb-1 mt-2 font-medium">Elementy dodatkowe</h3>
            <table aria-label="Elementy dodatkowe" className="w-full text-left text-sm">
              <thead className="border-b border-slad text-drewno-jasne">
                <tr>
                  <th className="p-2 font-normal">#</th>
                  <th className="p-2 font-normal">Nazwa</th>
                  <th className="p-2 font-normal">Zawartość</th>
                  <th className="p-2 text-right font-normal">Koszt brutto</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {custom.map((c, i) => (
                  <tr key={i} className="border-b border-slad/50">
                    <td className="p-2 tabular-nums text-drewno-jasne">{`N${i + 1}`}</td>
                    <td className="p-2">{c.name}</td>
                    <td className="p-2 text-drewno-jasne">
                      {`akcesoria: ${c.accessories.length} · szuflady: ${c.drawers.reduce((n, d) => n + d.quantity, 0)} · formatki: ${c.panels.reduce((n, p) => n + p.quantity, 0)}`}
                    </td>
                    <td className="p-2 text-right tabular-nums">{(() => {
                      const ct = totalsFor(fields, [], refs, quote.frozen_prices, [c])
                      const gross = ct.accessories_gross + ct.custom_plates.reduce((s, p) => s + p.gross, 0) + ct.banding_gross + ct.cutting_gross
                      return (
                        <>
                          <span className="font-semibold">{formatPrice(Math.round(gross * 100) / 100)}</span>{' '}
                          <span className="block text-xs text-drewno-jasne">{`netto ${formatPrice(ct.groups.custom.net)}`}</span>
                        </>
                      )
                    })()}</td>
                    <td className="p-2">
                      <div className="flex justify-end gap-1">
                        {!readOnly && (
                          <>
                            {canCustom && <button aria-label={`Edytuj element dodatkowy ${i + 1}`} onClick={() => setEditingCustom(i)} className={secondaryButton}>Edytuj</button>}
                            <button aria-label={`Usuń element dodatkowy ${i + 1}`} onClick={() => setCustom((l) => l.filter((_, j) => j !== i))} className={iconButton}>✕</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        </div>
      </section>

      <ExtraPanelsPanel
        rows={panelRows}
        editable={!readOnly}
        disabled={locked}
        collapsed={isCollapsed('extra-panels')}
        onToggle={() => toggle('extra-panels')}
        onChange={(rows) => {
          setPanelRows(rows)
          setMessage(null)
        }}
      />

      {(canServices || serviceRows.length > 0) && (
        <ExtraServicesPanel
          rows={serviceRows}
          services={refs.services ?? []}
          prices={refs.prices.services ?? []}
          priceDate={fields.price_date}
          editable={!readOnly && canServices}
          disabled={locked}
          collapsed={isCollapsed('services')}
          onToggle={() => toggle('services')}
          onChange={(rows) => {
            setServiceRows(rows)
            setMessage(null)
          }}
        />
      )}

      <section className={`${card} flex flex-col gap-3`}>
        <div className="flex flex-wrap items-end gap-3">
          <PanelTitle id="room" name="Pomieszczenie" className="mr-auto self-center" collapsed={isCollapsed('room')} onToggle={() => toggle('room')} hint={`${fields.room_width_mm} × ${fields.room_length_mm} mm`} />
          <div hidden={isCollapsed('room')} className="grid grid-cols-3 gap-2">
            {text('room_width_mm', 'quote-room-width', 'Szerokość (mm)', { inputMode: 'numeric' })}
            {text('room_length_mm', 'quote-room-length', 'Długość (mm)', { inputMode: 'numeric' })}
            {text('room_height_mm', 'quote-room-height', 'Wysokość (mm)', { inputMode: 'numeric' })}
          </div>
          {webgl && !isCollapsed('room') && (
            <button onClick={() => setShow3d((v) => !v)} aria-pressed={show3d} className={secondaryButton}>
              {show3d ? 'Ukryj widok 3D' : 'Widok 3D'}
            </button>
          )}
        </div>
        <div id={panelBodyId('room')} hidden={isCollapsed('room')} className={`grid gap-3 ${show3d ? 'lg:grid-cols-2' : ''}`}>
          <div className="flex flex-col gap-2">
            {islandHint && !readOnly && <p className="rounded-md bg-bez px-2 py-1 text-sm">{islandHint}</p>}
            {layout?.warnings.includes('end_wider_than_island') && <p className="text-sm text-blad">Szafka na końcu wyspy jest szersza niż wyspa.</p>}
            <RoomPlan
              room={room}
              items={planItems}
              island={
                shownIsland && layout
                  ? { bounds: layout.bounds, center: [shownIsland.x_mm, shownIsland.y_mm], rotation: shownIsland.rotation, overlap: islandOverlap, empty: islandSides.size === 0 }
                  : null
              }
              readOnly={locked}
              onChange={setPlacement}
              onMoveIsland={moveIsland}
              onRotateIsland={turnIsland}
              narrowPassages={narrow}
              dockAt={dockAt}
              placeAt={placeAt}
              highlightedKey={hoveredKey}
              selectedKey={selectedKey}
              onHover={setHoveredKey}
              onSelect={selectFromView}
            />
            {(!readOnly || layout) && (
              <fieldset className="flex flex-col gap-2 rounded-lg border border-slad px-3 pt-1 pb-3">
                <legend className="px-1 text-sm font-bold">Wyspa</legend>
                {!readOnly && (
                  <div className="flex flex-wrap gap-2">
                    {shownIsland ? (
                      <>
                        <button onClick={turnIsland} disabled={locked} className={secondaryButton}>Obróć wyspę</button>
                        {layout && <button onClick={centreIsland} disabled={locked} className={secondaryButton}>Wyśrodkuj</button>}
                        <button onClick={removeIsland} disabled={locked} className={secondaryButton}>Usuń wyspę</button>
                      </>
                    ) : (
                      <button onClick={addIsland} disabled={locked} className={secondaryButton}>Dodaj wyspę</button>
                    )}
                  </div>
                )}
                {layout && (
                  <div className="flex flex-wrap items-end gap-2">
                    <MmField id="island-from-d" label="Od ściany D (mm)" value={layout.bounds.x} readOnly={locked} onChange={(x) => moveIslandEdge({ x })} />
                    <MmField id="island-from-a" label="Od ściany A (mm)" value={layout.bounds.y} readOnly={locked} onChange={(y) => moveIslandEdge({ y })} />
                    <span className="py-2 text-sm text-drewno-jasne">{`${layout.length_mm || layout.bounds.w} × ${layout.depth_mm || layout.bounds.h} mm`}</span>
                  </div>
                )}
                {narrow.length > 0 ? (
                  <div className="flex flex-col text-sm">
                    {narrow.map((p, i) => (
                      <p key={i} className="text-blad">{`Przejście ${passageCm(p)}`}</p>
                    ))}
                    <p className="text-blad">Zalecane co najmniej 90 cm.</p>
                  </div>
                ) : (
                  passage && <p className="text-sm text-drewno-jasne">{`Najwęższe przejście: ${passageCm(passage)}`}</p>
                )}
              </fieldset>
            )}
          </div>
          {show3d && !isCollapsed('room') && (
            <ExpandablePanel label="Widok 3D pomieszczenia" className="h-80 overflow-hidden rounded-lg border border-slad bg-pole lg:h-auto lg:min-h-[420px]">
              <SceneBoundary fallback={<p className="p-6 text-sm text-drewno-jasne">Widok 3D jest niedostępny w tej przeglądarce.</p>}>
                <Suspense fallback={<p className="p-6 text-sm text-drewno-jasne">Ładowanie widoku 3D…</p>}>
                  <RoomScene
                    room={room}
                    height_mm={fields.room_height_mm}
                    onMove={locked ? undefined : moveFrom3d}
                    highlightedKey={hoveredKey}
                    selectedKey={selectedKey}
                    onHover={setHoveredKey}
                    onSelect={selectFromView}
                    items={planItems.flatMap((p) => {
                      const item = shown.find((i) => i.key === p.key)!
                      const hostItem = shown[hostOf(item)]
                      const hostCabinet = hostItem && cabinetOf(hostItem)
                      const host = hostCabinet ? { ...hostItem, height_mm: itemHeight(hostItem), cabinet: hostCabinet } : null
                      return p.rect ? [sceneItemFor(p.key, p.rect, { ...item, height_mm: itemHeight(item), cabinet: cabinetOf(item)! }, host, fields, overheadBottom, legIds)] : []
                    })}
                  />
                </Suspense>
              </SceneBoundary>
            </ExpandablePanel>
          )}
        </div>
      </section>

      <section className={`${card} flex flex-col gap-3`}>
        <PanelTitle id="notes" name="Notatki" collapsed={isCollapsed('notes')} onToggle={() => toggle('notes')} hint={notesHint(draft.notes)} />
        <div id={panelBodyId('notes')} hidden={isCollapsed('notes')}>
          <textarea
            aria-label="Notatki do projektu"
            rows={8}
            maxLength={20000}
            value={draft.notes}
            readOnly={locked}
            onChange={(e) => set({ notes: e.target.value })}
            placeholder={locked ? undefined : 'Notatki wewnętrzne — nie trafiają do oferty dla klienta'}
            className={`${inputClass} resize-y read-only:opacity-70`}
          />
        </div>
      </section>

      <Summary fields={fields} items={stripKeys(items)} custom={custom} services={liveServices(serviceRows)} panels={livePanels(panelRows)} refs={refs} draft={draft} setCoefficient={(v) => set({ coefficient: v })} setDiscount={(v) => set({ discount_pct: v })} setCommission={(v) => set({ architect_commission_pct: v })} priceLocked={locked || !canPrice} readOnly={locked} frozen={quote.frozen_prices}
        canOverridePrices={canOverridePrices}
        collapsed={isCollapsed('summary')}
        onToggle={() => toggle('summary')}
        onAccessoryPrice={(id, price) =>
          setAccessoryPrices(({ [id]: _dropped, ...rest }) => (price === null ? rest : { ...rest, [id]: price }))
        }
        onReplaceAccessory={canExtras ? replaceProjectAccessory : undefined}
      />
      {actionBar(BOTTOM_ACTIONS)}
      {message?.at === BOTTOM_ACTIONS && notice}

      {extrasItem && byId.get(extrasItem.cabinet_id) && (
        <CabinetAccessoriesDialog
          name={byId.get(extrasItem.cabinet_id)!.name}
          dictionary={dictionaryAccessories(byId.get(extrasItem.cabinet_id)!)}
          initial={cabinetAccessoryList(dictionaryAccessories(byId.get(extrasItem.cabinet_id)!), extrasItem)}
          drawers={
            cabinetDrawers(byId.get(extrasItem.cabinet_id)!.sections).length
              ? { dictionary: drawerDictionary(byId.get(extrasItem.cabinet_id)!), initial: drawerAccessoryList(drawerDictionary(byId.get(extrasItem.cabinet_id)!), extrasItem) }
              : undefined
          }
          accessories={refs.accessories}
          onSave={(list, drawerList) => {
            const c = byId.get(extrasItem.cabinet_id)!
            const split = splitAccessories(list, dictionaryAccessories(c))
            const drawerSplit = drawerList ? { drawer_accessories: undefined, own_drawer_accessories: undefined, ...splitDrawerAccessories(drawerList, drawerDictionary(c)) } : {}
            setItems((l) => l.map((x) => (x.key === extrasItem.key ? { ...x, extra_accessories: undefined, own_accessories: undefined, ...split, ...drawerSplit } : x)))
            setExtrasKey(null)
          }}
          onClose={() => setExtrasKey(null)}
        />
      )}
      {materialsItem && materialsCabinet && (
        <CabinetMaterialsDialog
          name={materialsCabinet.name}
          cabinetType={materialsCabinet.cabinet_type}
          cabinetEdges={materialsCabinet.edge_banding}
          parts={cabinetModelFor({ ...materialsCabinet, materials: materialsItem.materials }, cabinetHeight({ ...materialsCabinet, item_height_mm: itemHeight(materialsItem) }, fields)).parts}
          initial={materialsItem.materials ?? {}}
          visibleSides={materialsItem.visible_sides ?? null}
          frozenBack={!!materialsItem.materials?.panels_frozen}
          frontColor={colorsFor(materialColors, materialsCabinet.cabinet_type).front}
          inherited={resolveMaterials(projectMaterials, groupMaterials, materialsCabinet.cabinet_type)}
          group={groupMaterials[groupOf(materialsCabinet.cabinet_type)] ?? {}}
          plates={refs.plates}
          onSave={(materials, visible_sides) => {
            setItems((l) => l.map((x) => (x.key === materialsItem.key ? { ...x, materials: { ...materials, ...panelsOf(x.materials) }, visible_sides } : x)))
            setMaterialsKey(null)
          }}
          onClose={() => setMaterialsKey(null)}
        />
      )}
      {panelsItem && panelsCabinet && (
        <CabinetPanelsDialog
          name={panelsCabinet.name}
          model={itemModel(panelsItem, panelsCabinet)}
          cabinet={panelsCabinet}
          frozen={!!panelsItem.materials?.panels_frozen}
          onSave={(panels) => {
            setItems((l) => l.map((x) => (x.key === panelsItem.key ? frozenItem(x, panelsCabinet, panels) : x)))
            setPanelsKey(null)
          }}
          onRestore={() => {
            setItems((l) => l.map((x) => (x.key === panelsItem.key ? restoredItem(x) : x)))
            setPanelsKey(null)
          }}
          onClose={() => setPanelsKey(null)}
        />
      )}
      {editingCustom !== null && (
        <CustomCabinetDialog
          refs={refs}
          initial={editingCustom === 'new' ? undefined : custom[editingCustom]}
          onClose={() => setEditingCustom(null)}
          onSave={(c) => {
            setCustom((l) => (editingCustom === 'new' ? [...l, c] : l.map((x, j) => (j === editingCustom ? c : x))))
            setEditingCustom(null)
            setMessage(null)
          }}
        />
      )}
      {creating && (
        <NewCabinetDialog
          refs={refs}
          plate={plate}
          priceDate={fields.price_date}
          heightOf={newCabinetHeight}
          onClose={() => setCreating(false)}
          onSaved={(c) => {
            addCabinet(c)
            add(c)
            setCreating(false)
            setMessage({
              kind: 'ok',
              text: c.listed ? `Szafka „${c.name}” zapisana w słowniku i dodana do projektu.` : `Szafka „${c.name}” dodana tylko do tego projektu.`,
            })
          }}
        />
      )}
      {starting && production && quote.status === 'completed' && <StartProductionDialog quote={quote} refs={refs} onClose={() => setStarting(false)} />}
      {confirmation && <ConfirmWordDialog request={confirmation} onClose={() => setConfirmation(null)} />}
    </section>
  )
}

function swap<T>(list: T[], i: number, j: number): T[] {
  const next = [...list]
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}
