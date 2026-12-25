const PRICE_PATTERN = /^\d{1,8}(\.\d{1,2})?$/

const formatter = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' })

export function parsePrice(input: string): number | null {
  const normalized = input.trim().replace(/\s/g, '').replace(',', '.')
  return PRICE_PATTERN.test(normalized) ? Number(normalized) : null
}

export function formatPrice(value: number): string {
  return formatter.format(value)
}
