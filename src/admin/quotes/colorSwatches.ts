export const STANDARD_COLORS = [
  { name: 'biały', hex: '#ffffff' },
  { name: 'kremowy', hex: '#f3ead8' },
  { name: 'jasnoszary', hex: '#d4d4d2' },
  { name: 'szary', hex: '#9a9a98' },
  { name: 'antracyt', hex: '#3d4045' },
  { name: 'czarny', hex: '#1c1c1c' },
  { name: 'dąb jasny', hex: '#d9b88a' },
  { name: 'dąb naturalny', hex: '#b88a55' },
  { name: 'orzech', hex: '#7a5136' },
  { name: 'wenge', hex: '#4a3528' },
] as const

const KEY = 'colors.recent'
const LIMIT = 6
const HEX = /^#[0-9a-f]{6}$/
const standard = new Set<string>(STANDARD_COLORS.map((c) => c.hex))

export function recentColors(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((c): c is string => typeof c === 'string' && HEX.test(c)).slice(0, LIMIT) : []
  } catch {
    return []
  }
}

export function rememberColor(color: string) {
  const hex = color.toLowerCase()
  if (!HEX.test(hex) || standard.has(hex)) return
  try {
    localStorage.setItem(KEY, JSON.stringify([hex, ...recentColors().filter((c) => c !== hex)].slice(0, LIMIT)))
  } catch {
    return
  }
}
