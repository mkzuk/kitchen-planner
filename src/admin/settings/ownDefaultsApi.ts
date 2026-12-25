import { authBackend } from '../../auth/backend'
import { db } from '../../lib/db'
import type { NumericSettingKey } from '../plates/api'

export type OwnDefaults = Partial<Record<NumericSettingKey, number>>
export type OwnDefaultsPatch = Partial<Record<NumericSettingKey, number | null>>

const COLUMNS = 'quote_coefficient, lower_height_mm, upper_height_mm, edge_banding_price, pvc_edge_price, panel_cutting_price, thick_banding_price, panel_gluing_price, worktop_joint_price, plate_waste_pct, vat_services, architect_commission_pct, factory_discount_pct, installation_pct, customer_service_pct'

export async function getOwnDefaults(): Promise<OwnDefaults> {
  const { data, error } = await db.from('user_quote_defaults').select(COLUMNS).maybeSingle()
  if (error) throw new Error('Nie udało się wczytać Twoich parametrów.')
  return Object.fromEntries(Object.entries(data ?? {}).flatMap(([k, v]) => (v === null ? [] : [[k, Number(v)]])))
}

export async function saveOwnDefaults(patch: OwnDefaultsPatch): Promise<void> {
  const userId = await authBackend.currentUserId()
  const { error } = await db.from('user_quote_defaults').upsert({ user_id: userId ?? undefined, ...patch })
  if (error) throw new Error('Nie udało się zapisać Twoich parametrów.')
}

export async function clearOwnDefaults(): Promise<void> {
  const userId = await authBackend.currentUserId()
  const { error } = await db.from('user_quote_defaults').delete().eq('user_id', userId ?? '')
  if (error) throw new Error('Nie udało się przywrócić wspólnych parametrów.')
}
