import { render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { DEFAULT_NORMS } from '../../src/admin/production/model/schedule'

const settings = vi.hoisted(() => ({ getFurnitureSettings: vi.fn() }))
vi.mock('../../src/admin/plates/api', () => settings)
const productionApi = vi.hoisted(() => ({ loadDaysOff: vi.fn(), listOpenProductions: vi.fn() }))
vi.mock('../../src/admin/production/api', () => productionApi)
const totals = vi.hoisted(() => ({ stageTotals: vi.fn() }))
vi.mock('../../src/admin/production/model/stageTotals', () => totals)
vi.mock('../../src/admin/dictionary/prices', () => ({ todayIso: () => '2026-11-25' }))

const { default: EstimateHint } = await import('../../src/admin/production/EstimateHint')

const NORMS = { ...DEFAULT_NORMS, cutting_minutes: 12, drilling_minutes: 12, banding_m_per_hour: 7.5 }
const quote = {} as never
const refs = {} as never

beforeEach(() => {
  settings.getFurnitureSettings.mockResolvedValue({ ...NORMS, material_delivery_days: 0 })
  productionApi.loadDaysOff.mockResolvedValue([])
  productionApi.listOpenProductions.mockResolvedValue([])
  totals.stageTotals.mockReturnValue({ cutting: 80, drilling: 80, banding_m: 60, lacquer: 0, assembly: 10, assembly_minutes: 150, accessories: 0, movento_sides: 0 })
})

test('shows the working days and dates the norms give for the saved project', async () => {
  render(<EstimateHint quote={quote} refs={refs} startDate="2026-11-30" dueDate="2026-12-10" />)
  expect(await screen.findByText('Z norm warsztatu: ok. 6 dni roboczych (start 30.11, koniec 07.12).')).toBeInTheDocument()
  expect(screen.queryByText(/wcześniejszy/)).toBeNull()
})

test('warns when the due date is earlier than the norms allow', async () => {
  render(<EstimateHint quote={quote} refs={refs} startDate="2026-11-30" dueDate="2026-12-03" />)
  expect(await screen.findByText('Termin ukończenia jest wcześniejszy, niż wychodzi z norm.')).toBeInTheDocument()
})

test('shows nothing for an empty project or when the norms cannot be read', async () => {
  totals.stageTotals.mockReturnValue({ cutting: 0, drilling: 0, banding_m: 0, lacquer: 0, assembly: 0, assembly_minutes: 0, accessories: 0, movento_sides: 0 })
  const { container, rerender } = render(<EstimateHint quote={quote} refs={refs} startDate="2026-11-30" dueDate="" />)
  await vi.waitFor(() => expect(productionApi.loadDaysOff).toHaveBeenCalled())
  expect(container).toBeEmptyDOMElement()
  settings.getFurnitureSettings.mockRejectedValue(new Error('brak dostępu'))
  rerender(<EstimateHint key="again" quote={quote} refs={refs} startDate="2026-11-30" dueDate="" />)
  await vi.waitFor(() => expect(settings.getFurnitureSettings).toHaveBeenCalledTimes(2))
  expect(container).toBeEmptyDOMElement()
})

test('says how much of the time is waiting for the material', async () => {
  settings.getFurnitureSettings.mockResolvedValue({ ...NORMS, material_delivery_days: 4 })
  render(<EstimateHint quote={quote} refs={refs} startDate="2026-11-30" dueDate="" />)
  expect(await screen.findByText('Z norm warsztatu: ok. 10 dni roboczych, w tym 4 na dostawę materiału (start 30.11, koniec 11.12).')).toBeInTheDocument()
})

const open = (stage: string, total: number, day: string, more = {}) => ({ stages: [{ stage, kind: 'workshop', total, done: 0, planned_start: day, planned_end: day, ...more }] })

test('says by how much the other open productions lengthen the plan', async () => {
  // 40 panels at 12 minutes fill the cutting day Mon 2026-11-30.
  productionApi.listOpenProductions.mockResolvedValue([open('cutting', 40, '2026-11-30')])
  render(<EstimateHint quote={quote} refs={refs} startDate="2026-11-30" dueDate="" />)
  expect(await screen.findByText('Z norm warsztatu: ok. 7 dni roboczych (start 30.11, koniec 08.12). Inne realizacje wydłużają plan o 1 dzień roboczy.')).toBeInTheDocument()
})

test('work that fits beside the other productions, or an unreadable list of them, leaves the hint as for an empty workshop', async () => {
  productionApi.listOpenProductions.mockResolvedValue([open('assembly', 10, '2026-12-03', { total_minutes: 300 }), open('cutting', 40, '2026-11-30', { done: 40 })])
  const { unmount } = render(<EstimateHint quote={quote} refs={refs} startDate="2026-11-30" dueDate="" />)
  expect(await screen.findByText('Z norm warsztatu: ok. 6 dni roboczych (start 30.11, koniec 07.12).')).toBeInTheDocument()
  unmount()
  productionApi.listOpenProductions.mockRejectedValue(new Error('brak dostępu'))
  render(<EstimateHint quote={quote} refs={refs} startDate="2026-11-30" dueDate="" />)
  expect(await screen.findByText('Z norm warsztatu: ok. 6 dni roboczych (start 30.11, koniec 07.12).')).toBeInTheDocument()
})

test('with boards ordered from the wholesaler by default the hint does not count a material delivery', async () => {
  settings.getFurnitureSettings.mockResolvedValue({ ...NORMS, material_delivery_days: 4, banding_external_default: true })
  render(<EstimateHint quote={quote} refs={refs} startDate="2026-11-30" dueDate="" />)
  expect(await screen.findByText('Z norm warsztatu: ok. 14 dni roboczych (start 30.11, koniec 17.12).')).toBeInTheDocument()
})

test('with lacquered fronts the hint names the days at the lacquer shop instead of the material delivery', async () => {
  // Fronts take Mon 11-30, the lacquer shop Tue 12-01 to Mon 12-14; assembly Tue 12-15 and packing Wed 12-16.
  settings.getFurnitureSettings.mockResolvedValue({ ...NORMS, material_delivery_days: 4 })
  totals.stageTotals.mockReturnValue({ cutting: 80, drilling: 80, banding_m: 60, lacquer: 20, assembly: 10, assembly_minutes: 150, accessories: 0, movento_sides: 0 })
  render(<EstimateHint quote={quote} refs={refs} startDate="2026-11-30" dueDate="" />)
  expect(await screen.findByText('Z norm warsztatu: ok. 13 dni roboczych, w tym 10 w lakierni (start 30.11, koniec 16.12).')).toBeInTheDocument()
  expect(screen.queryByText(/na dostawę materiału/)).toBeNull()
})
