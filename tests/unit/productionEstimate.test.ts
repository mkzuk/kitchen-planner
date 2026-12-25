import { beforeEach, expect, test } from 'vitest'
import { estimateProduction } from '../../src/admin/production/model/estimate'
import { DEFAULT_NORMS as SHARED } from '../../src/admin/production/model/schedule'
import { setDaysOff } from '../../src/admin/production/model/workdays'

const totals = { cutting: 80, drilling: 80, banding_m: 60, lacquer: 0, assembly: 10, assembly_minutes: 150, accessories: 0, movento_sides: 0 }

const DEFAULT_NORMS = { ...SHARED, cutting_minutes: 12, drilling_minutes: 12, banding_m_per_hour: 7.5, material_delivery_days: 0 }

beforeEach(() => setDaysOff([]))

test('estimates working days and the end date from the norms, starting on the project start date', () => {
  // Mon 2026-11-30: cutting 2 days, banding then drilling one day behind each, assembly ends Fri, packing the Monday after.
  expect(estimateProduction(totals, DEFAULT_NORMS, '2026-11-30', '2026-11-25')).toEqual({ start: '2026-11-30', end: '2026-12-07', workdays: 6, delivery_days: 0 })
})

test('a start date in the past counts from today, and a weekend from the next working day', () => {
  expect(estimateProduction(totals, DEFAULT_NORMS, '2026-11-01', '2026-11-30')).toEqual({ start: '2026-11-30', end: '2026-12-07', workdays: 6, delivery_days: 0 })
  expect(estimateProduction(totals, DEFAULT_NORMS, '2026-11-29', '2026-11-25')?.start).toBe('2026-11-30')
  expect(estimateProduction(totals, DEFAULT_NORMS, '2026-11-28', '2026-11-25')?.start).toBe('2026-11-30')
})

test('lacquering and days off lengthen the estimate', () => {
  const plain = estimateProduction(totals, DEFAULT_NORMS, '2026-11-30', '2026-11-25')!
  expect(estimateProduction({ ...totals, lacquer: 12 }, DEFAULT_NORMS, '2026-11-30', '2026-11-25')!.workdays).toBeGreaterThan(plain.workdays)
  setDaysOff([{ date: '2026-12-01', name: 'Urlop' }])
  expect(estimateProduction(totals, DEFAULT_NORMS, '2026-11-30', '2026-11-25')).toEqual({ start: '2026-11-30', end: '2026-12-08', workdays: 6, delivery_days: 0 })
})

test('a project without cabinets has no estimate', () => {
  expect(estimateProduction({ ...totals, cutting: 0, drilling: 0, banding_m: 0, assembly: 0, assembly_minutes: 0 }, DEFAULT_NORMS, '2026-11-30', '2026-11-25')).toBeNull()
})

test('cutting waits for the material delivery, counted in working days from the start', () => {
  // Mon 2026-11-30 + 4 working days: cutting starts Fri 2026-12-04, assembly ends Thu 2026-12-10 and packing Fri 2026-12-11.
  expect(estimateProduction(totals, { ...DEFAULT_NORMS, material_delivery_days: 4 }, '2026-11-30', '2026-11-25')).toEqual({ start: '2026-11-30', end: '2026-12-11', workdays: 10, delivery_days: 4 })
  expect(SHARED).toMatchObject({ material_delivery_days: 4, lacquer_days: 10 })
})

test('other open productions lengthen the estimate, and it says by how many working days', () => {
  // Cutting is full on Mon 2026-11-30, so its two days move to Tue and Wed and every stage behind it one day on: packing ends Tue 2026-12-08.
  expect(estimateProduction(totals, DEFAULT_NORMS, '2026-11-30', '2026-11-25', { cutting: { '2026-11-30': 480 } })).toEqual({ start: '2026-11-30', end: '2026-12-08', workdays: 7, delivery_days: 0, load_delay_days: 1 })
  expect(estimateProduction(totals, DEFAULT_NORMS, '2026-11-30', '2026-11-25', { cutting: { '2026-12-03': 480 }, assembly: { '2026-12-03': 300 } })).toEqual({ start: '2026-11-30', end: '2026-12-07', workdays: 6, delivery_days: 0 })
  expect(estimateProduction(totals, DEFAULT_NORMS, '2026-11-30', '2026-11-25', {})).toEqual({ start: '2026-11-30', end: '2026-12-07', workdays: 6, delivery_days: 0 })
  expect(SHARED).not.toHaveProperty('max_concurrent_productions')
})

test('the load is checked from the day the material is ready', () => {
  const norms = { ...DEFAULT_NORMS, material_delivery_days: 4 }
  expect(estimateProduction(totals, norms, '2026-11-30', '2026-11-25', { cutting: { '2026-11-30': 480 } })).toEqual({ start: '2026-11-30', end: '2026-12-11', workdays: 10, delivery_days: 4 })
  // Material is ready Fri 2026-12-04, a full cutting day: cutting takes Mon and Tue instead, packing ends Mon 2026-12-14.
  expect(estimateProduction(totals, norms, '2026-11-30', '2026-11-25', { cutting: { '2026-12-04': 480 } })).toEqual({ start: '2026-11-30', end: '2026-12-14', workdays: 11, delivery_days: 4, load_delay_days: 1 })
})

test('boards ordered from the wholesaler do not wait for the material delivery first', () => {
  // Mon 2026-11-30: ten working days at the wholesaler end Fri 2026-12-11, drilling takes Mon and Tue, assembly ends Wed 2026-12-16, packing Thu.
  const norms = { ...DEFAULT_NORMS, material_delivery_days: 4, banding_external_default: true }
  expect(estimateProduction(totals, norms, '2026-11-30', '2026-11-25')).toEqual({ start: '2026-11-30', end: '2026-12-17', workdays: 14, delivery_days: 0 })
})

test('with lacquered fronts the wait for the material runs beside the lacquering and adds nothing', () => {
  const lacquered = { ...totals, lacquer: 20 }
  // Fronts Mon 11-30, lacquer shop Tue 12-01 to Mon 12-14, the carcass cut from Wed 12-09, assembly Tue 12-15, packing Wed 12-16.
  expect(estimateProduction(lacquered, DEFAULT_NORMS, '2026-11-30', '2026-11-25')).toEqual({ start: '2026-11-30', end: '2026-12-16', workdays: 13, delivery_days: 0, lacquer_days: 10 })
  expect(estimateProduction(lacquered, { ...DEFAULT_NORMS, material_delivery_days: 4 }, '2026-11-30', '2026-11-25')).toEqual({ start: '2026-11-30', end: '2026-12-16', workdays: 13, delivery_days: 4, lacquer_days: 10 })
  expect(estimateProduction(totals, DEFAULT_NORMS, '2026-11-30', '2026-11-25')).not.toHaveProperty('lacquer_days')
})
