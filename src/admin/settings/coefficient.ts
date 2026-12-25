const PATTERN = /^\d{1,4}(\.\d{1,2})?$/

export function parseCoefficient(input: string): number | null {
  const normalized = input.trim().replace(',', '.')
  if (!PATTERN.test(normalized)) return null
  const value = Number(normalized)
  return value > 0 ? value : null
}
