import { parsePrice } from '../accessories/price'

const VAT_PATTERN = /^\d{1,3}(\.\d{1,2})?$/

export function parseVat(input: string): number | null {
  const normalized = input.trim().replace(/\s/g, '').replace(',', '.')
  if (!VAT_PATTERN.test(normalized)) return null
  const value = Number(normalized)
  return value <= 100 ? value : null
}

export function grossPrice(net: number, vat: number): number {
  const netGrosze = Math.round(net * 100)
  const vatBasisPoints = Math.round(vat * 100)
  return Math.round((netGrosze * (10000 + vatBasisPoints)) / 10000) / 100
}

export function formatVat(vat: number): string {
  return `${String(vat).replace('.', ',')}%`
}

export function grossFromInput(net: string, vat: number | null): number | null {
  const parsed = parsePrice(net)
  return parsed === null || vat === null ? null : grossPrice(parsed, vat)
}
