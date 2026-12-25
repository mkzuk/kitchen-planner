export const PLATE_KINDS = [
  { value: 'board', label: 'Płyta' },
  { value: 'front', label: 'Płyta frontowa' },
  { value: 'hdf', label: 'HDF (plecy)' },
] as const

type Sheet = { sheet_length_mm: number; sheet_width_mm: number }

export const sheetArea = (p: Sheet) => (p.sheet_length_mm * p.sheet_width_mm) / 1e6
export const sheetsNeeded = (m2: number, p: Sheet) => Math.ceil(Math.round((m2 / sheetArea(p)) * 1e6) / 1e6)
