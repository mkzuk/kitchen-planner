import { db } from '../../lib/db'
import { quoteErrorMessage } from './errors'
import type { IslandSide } from './model/island'
import type { BackMount, GroupMaterials, ItemMaterials, MaterialColors, MaterialRole } from './model/materials'
import type { Wall } from './model/room'
import type { CabinetType } from '../cabinets/model/cabinetModel'
import type { VisibleSides } from './model/quoteTotals'

export type QuoteStatus = 'active' | 'completed' | 'in_production' | 'produced' | 'archived'
export type QuoteItem = {
  cabinet_id: string
  wall: Wall | null
  offset_mm: number | null
  island_side: IslandSide | null
  height_mm: number | null
  width_mm?: number
  depth_mm?: number
  slide_mm?: number | null
  host_position: number | null
  materials?: ItemMaterials
  extra_accessories?: ExtraAccessory[]
  own_accessories?: boolean
  drawer_accessories?: ExtraAccessory[]
  own_drawer_accessories?: boolean
  visible_sides?: VisibleSides | null
}
export type ExtraAccessory = { accessory_id: string; quantity: number }

export type QuoteFields = {
  name: string
  client_name: string
  client_phone: string
  client_address: string
  client_email?: string
  client_id?: string | null
  save_client?: boolean
  start_date?: string
  due_date?: string | null
  plate_category_id: string | null
  back_plate_id?: string | null
  drawer_plate_id?: string | null
  back_mount?: BackMount
  front_plate_id?: string | null
  group_materials?: GroupMaterials
  accessory_prices?: Record<string, number>
  offer_mode?: OfferMode
  offer_front_id?: string | null
  offer_group_fronts?: Partial<Record<CabinetType, string>>
  plinth_height_mm?: number
  material_colors?: MaterialColors
  worktop_category_id: string | null
  worktop_m: number
  coefficient: number
  discount_pct: number
  architect_commission_pct?: number
  factory_discount_pct?: number
  installation_pct?: number
  customer_service_pct?: number
  edge_banding_price: number
  pvc_edge_price: number
  panel_cutting_price: number
  services_vat_rate: number
  thick_banding_price?: number
  panel_gluing_price?: number
  thick_banding_m?: number
  panel_gluing_m2?: number
  worktop_joint_price?: number
  worktop_joints?: number
  plate_waste_pct?: number
  lower_height_mm: number
  upper_height_mm: number
  room_width_mm: number
  room_length_mm: number
  room_height_mm: number
  price_date: string
  island_x_mm: number | null
  island_y_mm: number | null
  island_rotation: 0 | 90
  notes?: string
}

export type OfferMode = 'cost' | 'fronts'
export type FrozenPrices = { accessories: Record<string, number>; plate: number | null; worktop: number | null; plates?: Record<string, number>; offer_fronts?: Record<string, number> }

export type CustomPanelInput = { plate_category_id: string; length_mm: number; width_mm: number; quantity: number; edges_length: number; edges_width: number }
export type CustomCabinet = {
  name: string
  accessories: { accessory_id: string; quantity: number }[]
  drawers: { drawer_id: string; quantity: number }[]
  panels: CustomPanelInput[]
}

export type QuoteSave = { saved_at: string; saved_by_email: string }
export type QuoteService = { service_id: string; quantity: number; price: number; vat_rate: number; note: string }
export type QuotePanel = { name: string; length_mm: number; width_mm: number; quantity: number; edges_length: number; edges_width: number; role: MaterialRole }

export type Quote = QuoteFields & {
  id: string
  frozen_prices: FrozenPrices | null
  status: QuoteStatus
  created_at: string
  archived_at: string | null
  completed_at?: string | null
  production_started_at?: string | null
  produced_at?: string | null
  author: string
  items: QuoteItem[]
  custom_cabinets: CustomCabinet[]
  services: QuoteService[]
  panels: QuotePanel[]
  saves: QuoteSave[]
}

export const QUOTE_COLUMNS =
  'id, name, client_name, client_phone, client_address, client_email, client_id, start_date, due_date, status, created_at, archived_at, completed_at, production_started_at, produced_at, plate_category_id, back_plate_id, drawer_plate_id, back_mount, front_plate_id, group_materials, accessory_prices, offer_mode, offer_front_id, offer_group_fronts, plinth_height_mm, material_colors, worktop_category_id, ' +
  'worktop_m, coefficient, discount_pct, architect_commission_pct, factory_discount_pct, installation_pct, customer_service_pct, edge_banding_price, pvc_edge_price, panel_cutting_price, services_vat_rate, thick_banding_price, panel_gluing_price, thick_banding_m, panel_gluing_m2, worktop_joint_price, worktop_joints, plate_waste_pct, lower_height_mm, upper_height_mm, room_width_mm, room_length_mm, room_height_mm, price_date, frozen_prices, island_x_mm, island_y_mm, island_rotation, notes, ' +
  'profiles!quotes_created_by_fkey(email), quote_items(position, cabinet_id, wall, offset_mm, island_side, height_mm, width_mm, depth_mm, slide_mm, host_position, materials, own_accessories, own_drawer_accessories, visible_sides, quote_item_accessories(kind, accessory_id, quantity)), ' +
  'quote_custom_cabinets(position, name, quote_custom_accessories(accessory_id, quantity), quote_custom_drawers(drawer_id, quantity), ' +
  'quote_custom_panels(position, plate_category_id, length_mm, width_mm, quantity, edges_length, edges_width)), quote_services(position, service_id, quantity, price, vat_rate, note), quote_panels(position, name, length_mm, width_mm, quantity, edges_length, edges_width, role), quote_saves(saved_at, saved_by_email)'

type CustomRow = {
  position: number
  name: string
  quote_custom_accessories: CustomCabinet['accessories']
  quote_custom_drawers: CustomCabinet['drawers']
  quote_custom_panels: (CustomPanelInput & { position: number })[]
}

type Row = Omit<Quote, 'items' | 'author' | 'worktop_m' | 'coefficient' | 'discount_pct' | 'architect_commission_pct' | 'factory_discount_pct' | 'installation_pct' | 'customer_service_pct' | 'edge_banding_price' | 'pvc_edge_price' | 'panel_cutting_price' | 'services_vat_rate' | 'thick_banding_price' | 'panel_gluing_price' | 'thick_banding_m' | 'panel_gluing_m2' | 'worktop_joint_price' | 'plate_waste_pct' | 'custom_cabinets' | 'services' | 'panels' | 'saves'> & {
  worktop_m: number | string
  coefficient: number | string
  discount_pct?: number | string
  architect_commission_pct?: number | string
  factory_discount_pct?: number | string
  installation_pct?: number | string
  customer_service_pct?: number | string
  edge_banding_price?: number | string
  pvc_edge_price?: number | string
  panel_cutting_price?: number | string
  services_vat_rate?: number | string
  thick_banding_price?: number | string
  panel_gluing_price?: number | string
  thick_banding_m?: number | string
  panel_gluing_m2?: number | string
  worktop_joint_price?: number | string
  plate_waste_pct?: number | string
  profiles: { email: string } | null
  quote_items: (Omit<QuoteItem, 'width_mm' | 'depth_mm'> & { width_mm?: number | null; depth_mm?: number | null; position: number; quote_item_accessories?: (ExtraAccessory & { kind?: 'cabinet' | 'drawer' })[] })[]
  quote_custom_cabinets?: CustomRow[]
  quote_services?: { position: number; service_id: string; quantity: number | string; price: number | string; vat_rate: number | string; note: string }[]
  quote_panels?: (QuotePanel & { position: number })[]
  quote_saves?: QuoteSave[]
}

function toQuote(row: Row): Quote {
  const { profiles, quote_items, quote_custom_cabinets, quote_services, quote_panels, quote_saves, ...rest } = row
  return {
    ...rest,
    worktop_m: Number(row.worktop_m),
    coefficient: Number(row.coefficient),
    discount_pct: Number(row.discount_pct ?? 0),
    architect_commission_pct: Number(row.architect_commission_pct ?? 0),
    factory_discount_pct: Number(row.factory_discount_pct ?? 30),
    installation_pct: Number(row.installation_pct ?? 10),
    customer_service_pct: Number(row.customer_service_pct ?? 15),
    edge_banding_price: Number(row.edge_banding_price ?? 0),
    pvc_edge_price: Number(row.pvc_edge_price ?? 0),
    panel_cutting_price: Number(row.panel_cutting_price ?? 0),
    services_vat_rate: Number(row.services_vat_rate ?? 23),
    thick_banding_price: Number(row.thick_banding_price ?? 0),
    panel_gluing_price: Number(row.panel_gluing_price ?? 0),
    thick_banding_m: Number(row.thick_banding_m ?? 0),
    panel_gluing_m2: Number(row.panel_gluing_m2 ?? 0),
    worktop_joint_price: Number(row.worktop_joint_price ?? 0),
    worktop_joints: row.worktop_joints ?? 0,
    plate_waste_pct: Number(row.plate_waste_pct ?? 0),
    notes: row.notes ?? '',
    author: profiles?.email ?? '',
    items: [...quote_items]
      .sort((a, b) => a.position - b.position)
      .map(({ cabinet_id, wall, offset_mm, island_side, height_mm, width_mm, depth_mm, slide_mm, host_position, materials, own_accessories, own_drawer_accessories, visible_sides, quote_item_accessories }) => {
        const listOf = (kind: 'cabinet' | 'drawer') =>
          (quote_item_accessories ?? []).filter((a) => (a.kind ?? 'cabinet') === kind).map(({ accessory_id, quantity }) => ({ accessory_id, quantity }))
        const extras = listOf('cabinet')
        const drawers = listOf('drawer')
        return {
          cabinet_id,
          wall,
          offset_mm,
          island_side,
          height_mm,
          host_position,
          ...(width_mm != null ? { width_mm } : {}),
          ...(depth_mm != null ? { depth_mm } : {}),
          ...(slide_mm != null ? { slide_mm } : {}),
          ...(materials && Object.keys(materials).length ? { materials } : {}),
          ...(own_accessories ? { own_accessories: true } : {}),
          ...(visible_sides ? { visible_sides } : {}),
          ...(extras.length ? { extra_accessories: extras } : {}),
          ...(own_drawer_accessories ? { own_drawer_accessories: true, drawer_accessories: drawers } : {}),
        }
      }),
    services: [...(quote_services ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((s) => ({ service_id: s.service_id, quantity: Number(s.quantity), price: Number(s.price), vat_rate: Number(s.vat_rate), note: s.note })),
    panels: [...(quote_panels ?? [])].sort((a, b) => a.position - b.position).map(({ position: _position, ...p }) => p),
    saves: [...(quote_saves ?? [])].sort((a, b) => b.saved_at.localeCompare(a.saved_at)),
    custom_cabinets: [...(quote_custom_cabinets ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((c) => ({
        name: c.name,
        accessories: c.quote_custom_accessories.map(({ accessory_id, quantity }) => ({ accessory_id, quantity })),
        drawers: c.quote_custom_drawers.map(({ drawer_id, quantity }) => ({ drawer_id, quantity })),
        panels: [...c.quote_custom_panels]
          .sort((a, b) => a.position - b.position)
          .map(({ plate_category_id, length_mm, width_mm, quantity, edges_length, edges_width }) => ({
            plate_category_id,
            length_mm,
            width_mm,
            quantity,
            edges_length: edges_length ?? 0,
            edges_width: edges_width ?? 0,
          })),
      })),
  }
}

function fail(error: { code?: string } | null): never {
  throw new Error(quoteErrorMessage(error))
}

export async function listQuotes(status: QuoteStatus | 'all'): Promise<Quote[]> {
  const query = db.from('quotes').select(QUOTE_COLUMNS)
  const { data, error } = await (status === 'all' ? query : query.eq('status', status)).order('created_at', { ascending: false })
  if (error) fail(error)
  return (data as unknown as Row[]).map(toQuote)
}

export async function listQuotesOfClient(clientId: string): Promise<Quote[]> {
  const { data, error } = await db.from('quotes').select(QUOTE_COLUMNS).eq('client_id', clientId).order('created_at', { ascending: false })
  if (error) fail(error)
  return (data as unknown as Row[]).map(toQuote)
}

export async function getQuote(id: string): Promise<Quote> {
  const { data, error } = await db.from('quotes').select(QUOTE_COLUMNS).eq('id', id).single()
  if (error) fail(error)
  return toQuote(data as unknown as Row)
}

export async function createQuote(name: string): Promise<string> {
  const { data, error } = await db.rpc('create_quote', { p_name: name.trim() })
  if (error) fail(error)
  return data as string
}

export async function saveQuote(id: string, fields: QuoteFields, items: QuoteItem[], custom: CustomCabinet[] = [], services: QuoteService[] = [], panels: QuotePanel[] = []): Promise<Quote> {
  const { error } = await db.rpc('save_quote', { p_id: id, p_fields: fields, p_items: items, p_custom: custom, p_services: services, p_panels: panels })
  if (error) fail(error)
  return getQuote(id)
}

export async function archiveQuote(id: string): Promise<void> {
  const { error } = await db.rpc('archive_quote', { p_id: id })
  if (error) fail(error)
}

export async function completeQuote(id: string): Promise<void> {
  const { error } = await db.rpc('complete_quote', { p_id: id })
  if (error) fail(error)
}

export async function reopenQuote(id: string): Promise<void> {
  const { error } = await db.rpc('reopen_quote', { p_id: id })
  if (error) fail(error)
}

export async function copyQuote(id: string): Promise<string> {
  const { data, error } = await db.rpc('copy_quote', { p_id: id })
  if (error) fail(error)
  return data as string
}

export async function deleteQuote(id: string): Promise<void> {
  const { error } = await db.from('quotes').delete().eq('id', id)
  if (error) fail(error)
  const { data } = await db.from('quotes').select('id').eq('id', id)
  if (data?.length) throw new Error('Nie udało się usunąć projektu — brak uprawnień.')
}
