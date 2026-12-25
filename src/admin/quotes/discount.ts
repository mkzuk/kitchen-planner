export const MAX_DISCOUNT = 99.99

export function parseDiscount(input: string): number | null {
  const text = input.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null
  const value = Number(text)
  return value <= MAX_DISCOUNT ? value : null
}
