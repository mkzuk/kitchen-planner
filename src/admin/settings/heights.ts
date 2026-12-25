export const HEIGHT_LIMITS = {
  lower_height_mm: { min: 300, max: 1200, label: 'Wysokość szafek dolnych' },
  upper_height_mm: { min: 200, max: 1200, label: 'Wysokość szafek górnych' },
} as const

export type HeightKey = keyof typeof HEIGHT_LIMITS

export function parseHeight(input: string, key: HeightKey): number | null {
  const { min, max } = HEIGHT_LIMITS[key]
  return /^\d+$/.test(input.trim()) && Number(input) >= min && Number(input) <= max ? Number(input) : null
}
