import type { QuotePanel } from '../api'
import type { MaterialRole } from './materials'

export type PanelRow = { key: number; name: string; length_mm: string; width_mm: string; quantity: string; edges_length: number; edges_width: number; role: MaterialRole }
export type PanelRowFields = Omit<PanelRow, 'key'>

export const PANEL_ROLES: MaterialRole[] = ['carcass', 'front', 'back', 'drawer']
export const MAX_PANELS = 100
const PANEL_MM = { min: 10, max: 3000 }
const MAX_NAME = 60
const MAX_QUANTITY = 999

let nextKey = 1

export const newPanelRow = (): PanelRow => ({ key: nextKey++, name: '', length_mm: '', width_mm: '', quantity: '1', edges_length: 0, edges_width: 0, role: 'carcass' })

export const panelRowFields = (p: QuotePanel): PanelRowFields => ({
  name: p.name,
  length_mm: String(p.length_mm),
  width_mm: String(p.width_mm),
  quantity: String(p.quantity),
  edges_length: p.edges_length,
  edges_width: p.edges_width,
  role: p.role,
})

export const panelRowOf = (p: QuotePanel): PanelRow => ({ ...panelRowFields(p), key: nextKey++ })

export const withoutPanelKeys = (rows: PanelRow[]): PanelRowFields[] => rows.map(({ key: _key, ...fields }) => fields)

const whole = (text: string, min: number, max: number) => (/^\d+$/.test(text.trim()) && Number(text) >= min && Number(text) <= max ? Number(text) : null)
const nameOf = (r: PanelRow) => r.name.trim()
const validName = (name: string) => name.length > 0 && [...name].length <= MAX_NAME

const parsed = (r: PanelRow): QuotePanel | null => {
  const length_mm = whole(r.length_mm, PANEL_MM.min, PANEL_MM.max)
  const width_mm = whole(r.width_mm, PANEL_MM.min, PANEL_MM.max)
  const quantity = whole(r.quantity, 1, MAX_QUANTITY)
  return validName(nameOf(r)) && length_mm !== null && width_mm !== null && quantity !== null
    ? { name: nameOf(r), length_mm, width_mm, quantity, edges_length: r.edges_length, edges_width: r.edges_width, role: r.role }
    : null
}

export const livePanels = (rows: PanelRow[]): QuotePanel[] => rows.flatMap((r) => parsed(r) ?? [])

export function validatePanels(rows: PanelRow[]): { error: string } | { value: QuotePanel[] } {
  for (const [i, r] of rows.entries()) {
    const label = `Formatka dodatkowa ${i + 1}`
    if (!nameOf(r)) return { error: `${label}: podaj nazwę` }
    if (!validName(nameOf(r))) return { error: `${label}: nazwa do ${MAX_NAME} znaków` }
    if (whole(r.length_mm, PANEL_MM.min, PANEL_MM.max) === null) return { error: `${label}: długość od ${PANEL_MM.min} do ${PANEL_MM.max} mm` }
    if (whole(r.width_mm, PANEL_MM.min, PANEL_MM.max) === null) return { error: `${label}: szerokość od ${PANEL_MM.min} do ${PANEL_MM.max} mm` }
    if (whole(r.quantity, 1, MAX_QUANTITY) === null) return { error: `${label}: ilość od 1 do ${MAX_QUANTITY}` }
  }
  return { value: livePanels(rows) }
}
