import { db } from '../../lib/db'
import type { PricedItem } from '../dictionary/PricedDictionary'
import { plateErrorMessage } from './errors'

export type PlateKind = 'board' | 'front' | 'hdf'
export type PlateCategory = PricedItem & { sheet_length_mm: number; sheet_width_mm: number; kind?: PlateKind; needs_lacquer?: boolean; no_banding?: boolean }
export type FurnitureSettings = {
  vat_accessories: number
  vat_plates: number
  vat_worktops: number
  quote_coefficient: number
  lower_height_mm: number
  upper_height_mm: number
  edge_banding_price: number
  panel_cutting_price: number
  pvc_edge_price: number
  vat_services: number
  thick_banding_price: number
  panel_gluing_price: number
  worktop_joint_price: number
  plate_waste_pct: number
  architect_commission_pct: number
  factory_discount_pct: number
  installation_pct: number
  customer_service_pct: number
  cutting_minutes: number
  drilling_minutes: number
  banding_m_per_hour: number
  assembly_hours_per_day: number
  custom_assembly_minutes: number
  packing_minutes: number
  external_banding_days: number
  lacquer_days: number
  stage_offset_days: number
  banding_external_default: boolean
  material_delivery_days: number
}
export type NumericSettingKey = { [K in keyof FurnitureSettings]: FurnitureSettings[K] extends number ? K : never }[keyof FurnitureSettings]

type PlatePatch = Partial<Pick<PlateCategory, 'name' | 'vat_rate' | 'is_active' | 'sheet_length_mm' | 'sheet_width_mm' | 'kind' | 'needs_lacquer' | 'no_banding'>>

const COLUMNS = 'id, name, price:current_price, vat_rate, is_active, sheet_length_mm, sheet_width_mm, kind, needs_lacquer, no_banding'
const INSERTED_COLUMNS = 'id, name, price, vat_rate, is_active, sheet_length_mm, sheet_width_mm, kind, needs_lacquer, no_banding'
const SETTINGS_COLUMNS = 'vat_accessories, vat_plates, vat_worktops, quote_coefficient, lower_height_mm, upper_height_mm, edge_banding_price, panel_cutting_price, pvc_edge_price, vat_services, thick_banding_price, panel_gluing_price, worktop_joint_price, plate_waste_pct, architect_commission_pct, factory_discount_pct, installation_pct, customer_service_pct, cutting_minutes, drilling_minutes, banding_m_per_hour, assembly_hours_per_day, custom_assembly_minutes, packing_minutes, external_banding_days, lacquer_days, stage_offset_days, banding_external_default, material_delivery_days'

function toSettings(row: { [K in keyof FurnitureSettings]: FurnitureSettings[K] extends boolean ? boolean : number | string }): FurnitureSettings {
  return {
    vat_accessories: Number(row.vat_accessories),
    vat_plates: Number(row.vat_plates),
    vat_worktops: Number(row.vat_worktops),
    quote_coefficient: Number(row.quote_coefficient),
    lower_height_mm: Number(row.lower_height_mm),
    upper_height_mm: Number(row.upper_height_mm),
    edge_banding_price: Number(row.edge_banding_price),
    panel_cutting_price: Number(row.panel_cutting_price),
    pvc_edge_price: Number(row.pvc_edge_price),
    vat_services: Number(row.vat_services),
    thick_banding_price: Number(row.thick_banding_price),
    panel_gluing_price: Number(row.panel_gluing_price),
    worktop_joint_price: Number(row.worktop_joint_price),
    plate_waste_pct: Number(row.plate_waste_pct),
    architect_commission_pct: Number(row.architect_commission_pct),
    factory_discount_pct: Number(row.factory_discount_pct),
    installation_pct: Number(row.installation_pct),
    customer_service_pct: Number(row.customer_service_pct),
    cutting_minutes: Number(row.cutting_minutes),
    drilling_minutes: Number(row.drilling_minutes),
    banding_m_per_hour: Number(row.banding_m_per_hour),
    assembly_hours_per_day: Number(row.assembly_hours_per_day),
    custom_assembly_minutes: Number(row.custom_assembly_minutes),
    packing_minutes: Number(row.packing_minutes),
    external_banding_days: Number(row.external_banding_days),
    lacquer_days: Number(row.lacquer_days),
    stage_offset_days: Number(row.stage_offset_days),
    banding_external_default: row.banding_external_default,
    material_delivery_days: Number(row.material_delivery_days),
  }
}

type PlateRow = { id: string; name: string; price: number | string; vat_rate: number | string; is_active: boolean; sheet_length_mm: number; sheet_width_mm: number; kind?: PlateKind; needs_lacquer?: boolean; no_banding?: boolean }

function toPlate(row: PlateRow): PlateCategory {
  return { ...row, price: Number(row.price), vat_rate: Number(row.vat_rate) }
}

function fail(error: { code?: string } | null): never {
  throw new Error(plateErrorMessage(error))
}

export async function listPlateCategories(): Promise<PlateCategory[]> {
  const { data, error } = await db.from('plate_categories').select(COLUMNS)
  if (error) fail(error)
  return data.map(toPlate)
}

export async function createPlateCategory(input: { name: string; price: number; vat_rate: number; sheet_length_mm?: number; sheet_width_mm?: number; kind?: PlateKind; needs_lacquer?: boolean; no_banding?: boolean }): Promise<PlateCategory> {
  const { data, error } = await db
    .from('plate_categories')
    .insert({ ...input, name: input.name.trim() })
    .select(INSERTED_COLUMNS)
    .single()
  if (error) fail(error)
  return toPlate(data)
}

export async function updatePlateCategory(id: string, patch: PlatePatch): Promise<PlateCategory> {
  const body = patch.name === undefined ? patch : { ...patch, name: patch.name.trim() }
  const { data, error } = await db.from('plate_categories').update(body).eq('id', id).select(COLUMNS).single()
  if (error) fail(error)
  return toPlate(data)
}

export async function deletePlateCategory(id: string): Promise<void> {
  const { error } = await db.from('plate_categories').delete().eq('id', id)
  if (error) fail(error)
}

export async function getFurnitureSettings(): Promise<FurnitureSettings> {
  const { data, error } = await db.from('furniture_settings').select(SETTINGS_COLUMNS).single()
  if (error) fail(error)
  return toSettings(data)
}

export async function updateFurnitureSettings(patch: Partial<FurnitureSettings>): Promise<FurnitureSettings> {
  const { data, error } = await db
    .from('furniture_settings')
    .update(patch)
    .eq('id', true)
    .select(SETTINGS_COLUMNS)
    .single()
  if (error) fail(error)
  return toSettings(data)
}
