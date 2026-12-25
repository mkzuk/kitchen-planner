import { db } from '../../lib/db'

export type PriceKind = 'accessories' | 'plates' | 'worktops' | 'offer_fronts' | 'services'
export type PriceEntry = { id: string; item_id: string; price: number; valid_from: string; is_active: boolean }

const TABLE: Record<PriceKind, string> = { accessories: 'accessory_prices', plates: 'plate_prices', worktops: 'worktop_prices', offer_fronts: 'offer_front_prices', services: 'service_prices' }
const COLUMNS = 'id, item_id, price, valid_from, is_active'

const MESSAGES: Record<string, string> = {
  '23514': 'Nie można odwołać — pozycja musi mieć cenę obowiązującą dziś.',
  '42501': 'Brak uprawnień do zmiany cen.',
}
const PAGE = 1000

function fail(error: { code?: string } | null, fallback = 'Nie udało się zapisać ceny. Spróbuj ponownie.'): never {
  throw new Error((error?.code && MESSAGES[error.code]) || fallback)
}

const toEntry = (row: PriceEntry & { price: number | string }): PriceEntry => ({ ...row, price: Number(row.price) })

export const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export async function listPrices(kind: PriceKind): Promise<PriceEntry[]> {
  const all: PriceEntry[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from(TABLE[kind]).select(COLUMNS).order('id').range(from, from + PAGE - 1)
    if (error) fail(error, 'Nie udało się wczytać cen. Odśwież stronę.')
    all.push(...(data as unknown as PriceEntry[]).map(toEntry))
    if (data.length < PAGE) return all
  }
}

export async function addPrice(kind: PriceKind, itemId: string, price: number, validFrom: string): Promise<PriceEntry> {
  const { data, error } = await db.from(TABLE[kind]).insert({ item_id: itemId, price, valid_from: validFrom }).select(COLUMNS).single()
  if (error) fail(error)
  return toEntry(data as unknown as PriceEntry)
}

export async function setPriceActive(kind: PriceKind, id: string, isActive: boolean): Promise<PriceEntry> {
  const { data, error } = await db.from(TABLE[kind]).update({ is_active: isActive }).eq('id', id).select(COLUMNS).single()
  if (error) fail(error)
  return toEntry(data as unknown as PriceEntry)
}

const activeFor = (entries: PriceEntry[], itemId: string) =>
  entries.filter((e) => e.item_id === itemId && e.is_active).sort((a, b) => a.valid_from.localeCompare(b.valid_from))

export function priceOn(entries: PriceEntry[], itemId: string, date: string): number | null {
  const active = activeFor(entries, itemId)
  const valid = active.filter((e) => e.valid_from <= date)
  return valid.length ? valid[valid.length - 1].price : (active[0]?.price ?? null)
}

export type PriceStatus = { kind: 'current' | 'planned' | 'replaced' } | { kind: 'archived'; until: string }

const dayBefore = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

export function priceStatus(entries: PriceEntry[], entry: PriceEntry, today: string): PriceStatus {
  if (!entry.is_active) return { kind: 'replaced' }
  if (entry.valid_from > today) return { kind: 'planned' }
  const next = activeFor(entries, entry.item_id).find((e) => e.valid_from > entry.valid_from)
  return next && next.valid_from <= today ? { kind: 'archived', until: dayBefore(next.valid_from) } : { kind: 'current' }
}

export function nextChange(entries: PriceEntry[], itemId: string, date: string): PriceEntry | null {
  return activeFor(entries, itemId).find((e) => e.valid_from > date) ?? null
}
