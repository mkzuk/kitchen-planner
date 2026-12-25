import { drawerFrontHeight, type DrawerSlide } from '../cabinets/model/cabinetModel'

export const DRAWER_KINDS = [
  { value: 'box', label: 'BOX (metalowe boki)' },
  { value: 'wooden', label: 'Skrzynkowa (z płyty)' },
] as const

export const DRAWER_SLIDES: { value: DrawerSlide; label: string }[] = [
  { value: 'tandem', label: 'Tandem' },
  { value: 'movento', label: 'Movento' },
  { value: 'ball', label: 'Kulkowa' },
  { value: 'roller', label: 'Rolkowa' },
]

export const WOODEN_FRONTS = [
  { label: 'Niski', back_height_mm: 84 },
  { label: 'Wysoki', back_height_mm: 199 },
] as const

export const woodenFrontOf = (backHeightMm: number) => WOODEN_FRONTS[drawerFrontHeight(backHeightMm) === drawerFrontHeight(WOODEN_FRONTS[0].back_height_mm) ? 0 : 1]

export const DRAWER_HEIGHTS = [
  { label: 'N (69 mm)', back_height_mm: 69 },
  { label: 'M (84 mm)', back_height_mm: 84 },
  { label: 'K (116 mm)', back_height_mm: 116 },
  { label: 'C (167 mm)', back_height_mm: 167 },
  { label: 'D (199 mm)', back_height_mm: 199 },
] as const

export function heightLabel(backHeightMm: number): string {
  return DRAWER_HEIGHTS.find((h) => h.back_height_mm === backHeightMm)?.label ?? `${backHeightMm} mm`
}

export function drawerLabel(drawer: { kind?: 'box' | 'wooden'; slide?: DrawerSlide | null; back_height_mm: number }): string {
  if (drawer.kind !== 'wooden') return heightLabel(drawer.back_height_mm)
  const slide = DRAWER_SLIDES.find((s) => s.value === drawer.slide)?.label
  return ['Skrzynkowa', slide, `front ${woodenFrontOf(drawer.back_height_mm).label.toLocaleLowerCase('pl')}`].filter(Boolean).join(' · ')
}
