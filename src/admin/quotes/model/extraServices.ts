import { parsePrice } from '../../accessories/price'
import type { QuoteService } from '../api'

export type ServiceRow = { key: number; service_id: string; quantity: string; price: string; vat_rate: number; note: string }
export type ServiceRowFields = Omit<ServiceRow, 'key'>

const MAX_QUANTITY = 9999
let nextKey = 1

export const newServiceKey = () => nextKey++

export const serviceRowFields = (s: QuoteService): ServiceRowFields => ({
  service_id: s.service_id,
  quantity: String(s.quantity).replace('.', ','),
  price: s.price.toFixed(2).replace('.', ','),
  vat_rate: s.vat_rate,
  note: s.note,
})

export const withoutKeys = (rows: ServiceRow[]): ServiceRowFields[] => rows.map(({ key: _key, ...fields }) => fields)

export function parseServiceQuantity(text: string): number | null {
  const v = parsePrice(text)
  return v !== null && v > 0 && v <= MAX_QUANTITY ? v : null
}

const parsed = (r: ServiceRow): QuoteService | null => {
  const quantity = parseServiceQuantity(r.quantity)
  const price = parsePrice(r.price)
  return r.service_id && quantity !== null && price !== null ? { service_id: r.service_id, quantity, price, vat_rate: r.vat_rate, note: r.note.trim() } : null
}

export const liveServices = (rows: ServiceRow[]): QuoteService[] => rows.flatMap((r) => parsed(r) ?? [])

export function validateServices(rows: ServiceRow[], nameOf: (id: string) => string | undefined): { error: string } | { value: QuoteService[] } {
  for (const [i, r] of rows.entries()) {
    const label = r.service_id ? `Usługa „${nameOf(r.service_id) ?? i + 1}”` : `Usługa dodatkowa ${i + 1}`
    if (!r.service_id) return { error: `${label}: wybierz usługę z cennika` }
    if (parseServiceQuantity(r.quantity) === null) return { error: `${label}: ilość od 0,01 do 9999` }
    if (parsePrice(r.price) === null) return { error: `${label}: podaj cenę netto, np. 150,00` }
  }
  return { value: liveServices(rows) }
}
