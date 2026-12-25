import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import { DEFAULT_NORMS } from '../../src/admin/production/model/schedule'

const settings = vi.hoisted(() => ({ getFurnitureSettings: vi.fn() }))
vi.mock('../../src/admin/plates/api', () => settings)
const productionApi = vi.hoisted(() => ({ loadDaysOff: vi.fn(), listOpenProductions: vi.fn(), startProduction: vi.fn() }))
vi.mock('../../src/admin/production/api', () => productionApi)
const totals = vi.hoisted(() => ({ stageTotals: vi.fn() }))
vi.mock('../../src/admin/production/model/stageTotals', () => totals)
vi.mock('../../src/admin/dictionary/prices', () => ({ todayIso: () => '2026-11-25' }))

const { default: StartProductionDialog } = await import('../../src/admin/production/StartProductionDialog')

const quote = { id: 'q1', name: 'Kuchnia' } as never
const job = (stage: string, total: number, start: string, end = start) => ({ stages: [{ stage, kind: 'workshop', total, done: 0, planned_start: start, planned_end: end }] })
const note = (days: string) => `Plan uwzględnia inne otwarte realizacje: koniec o ${days} później niż przy pustym warsztacie.`
const NOTE = /Plan uwzględnia inne otwarte realizacje/
const FRONTS = /Fronty do lakierowania/
const fronts = (day: string) => `Fronty do lakierowania tniemy i wiercimy od razu, do lakierni trafiają ${day}. Korpusy zaplanowano na powrót z lakierni.`
const PLAIN = { cutting: 80, drilling: 80, banding_m: 60, lacquer: 0, assembly: 10, assembly_minutes: 150, accessories: 0, movento_sides: 0 }

const renderDialog = () =>
  render(
    <MemoryRouter>
      <StartProductionDialog quote={quote} refs={{} as never} onClose={() => {}} />
    </MemoryRouter>,
  )

const move = (label: string, value: string) => {
  const field = screen.getByLabelText(label)
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
  return field
}

beforeEach(() => {
  vi.clearAllMocks()
  settings.getFurnitureSettings.mockResolvedValue({ ...DEFAULT_NORMS })
  productionApi.loadDaysOff.mockResolvedValue([])
  productionApi.listOpenProductions.mockResolvedValue([])
  productionApi.startProduction.mockResolvedValue(undefined)
  totals.stageTotals.mockReturnValue(PLAIN)
})

test('the proposed plan takes what the other open productions leave free and says how much later it ends', async () => {
  // Material is ready Tue 2026-12-01, where 200 panels of another job already take 400 of the 480 minutes of cutting.
  productionApi.listOpenProductions.mockResolvedValue([job('cutting', 200, '2026-12-01')])
  renderDialog()
  expect(await screen.findByLabelText('Start: Formatki')).toHaveValue('2026-12-01')
  expect(screen.getByLabelText('Koniec: Formatki')).toHaveValue('2026-12-02')
  expect(screen.getByLabelText('Start: Pakowanie')).toHaveValue('2026-12-07')
  expect(screen.getByLabelText('Koniec: Pakowanie')).toHaveValue('2026-12-08')
  expect(screen.getByText(/Cięcie zaplanowano po dostawie materiału/)).toBeInTheDocument()
  expect(screen.getByText(note('1 dzień roboczy'))).toBeInTheDocument()
  expect(screen.queryByText(FRONTS)).toBeNull()
  expect(screen.queryByText(/Warsztat jest zajęty/)).toBeNull()

  expect(move('Start: Formatki', '2026-12-10')).toHaveValue('2026-12-10')
  await userEvent.click(screen.getByRole('button', { name: 'Przelicz z norm' }))
  expect(screen.getByLabelText('Start: Formatki')).toHaveValue('2026-12-01')
  expect(screen.getByLabelText('Koniec: Formatki')).toHaveValue('2026-12-02')

  await userEvent.click(screen.getByRole('button', { name: 'Rozpocznij' }))
  expect(productionApi.startProduction).toHaveBeenCalledWith('q1', false, [
    expect.objectContaining({ stage: 'cutting', planned_start: '2026-12-01', planned_end: '2026-12-02' }),
    expect.objectContaining({ stage: 'banding', planned_start: '2026-12-02', planned_end: '2026-12-03' }),
    expect.objectContaining({ stage: 'drilling', planned_start: '2026-12-03', planned_end: '2026-12-04' }),
    expect.objectContaining({ stage: 'assembly', planned_start: '2026-12-04', planned_end: '2026-12-07' }),
    expect.objectContaining({ stage: 'packing', planned_start: '2026-12-07', planned_end: '2026-12-08' }),
  ])
})

test('several jobs share a day when their minutes fit, and then there is no note', async () => {
  // Seven jobs of 20 panels are 280 minutes of cutting; the new 160 fit beside them.
  productionApi.listOpenProductions.mockResolvedValue(Array.from({ length: 7 }, () => job('cutting', 20, '2026-12-01')))
  renderDialog()
  expect(await screen.findByLabelText('Start: Formatki')).toHaveValue('2026-12-01')
  expect(screen.getByLabelText('Koniec: Formatki')).toHaveValue('2026-12-01')
  expect(screen.getByLabelText('Koniec: Pakowanie')).toHaveValue('2026-12-07')
  expect(screen.queryByText(NOTE)).toBeNull()
})

test('the note counts the working days in the right plural form, and a manual move is not checked against the capacity', async () => {
  // Cutting is full on Tue 12-01 and has 80 minutes free on Wed 12-02.
  productionApi.listOpenProductions.mockResolvedValue([job('cutting', 240, '2026-12-01'), job('cutting', 200, '2026-12-02')])
  const { unmount } = renderDialog()
  expect(await screen.findByText(note('2 dni robocze'))).toBeInTheDocument()
  expect(screen.getByLabelText('Start: Formatki')).toHaveValue('2026-12-02')
  expect(screen.getByLabelText('Koniec: Pakowanie')).toHaveValue('2026-12-09')
  unmount()

  // 1200 panels fill the five cutting days from Tue 12-01 to Mon 12-07.
  productionApi.listOpenProductions.mockResolvedValue([job('cutting', 1200, '2026-12-01', '2026-12-07')])
  renderDialog()
  expect(await screen.findByText(note('5 dni roboczych'))).toBeInTheDocument()
  expect(screen.getByLabelText('Start: Formatki')).toHaveValue('2026-12-08')
  expect(screen.getByLabelText('Koniec: Pakowanie')).toHaveValue('2026-12-14')

  expect(move('Start: Formatki', '2026-12-01')).toHaveValue('2026-12-01')
  await userEvent.click(screen.getByRole('button', { name: 'Rozpocznij' }))
  expect(productionApi.startProduction).toHaveBeenCalledWith('q1', false, expect.arrayContaining([expect.objectContaining({ stage: 'cutting', planned_start: '2026-12-01', planned_end: '2026-12-01' })]))
})

test('when the open productions cannot be read the dialog plans as for an empty workshop', async () => {
  productionApi.listOpenProductions.mockRejectedValue(new Error('brak dostępu'))
  renderDialog()
  expect(await screen.findByLabelText('Start: Formatki')).toHaveValue('2026-12-01')
  expect(screen.getByLabelText('Koniec: Pakowanie')).toHaveValue('2026-12-07')
  expect(screen.queryByText(NOTE)).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('button', { name: 'Rozpocznij' })).toBeEnabled()
})

test('switching to the wholesaler plans again against the load', async () => {
  // Drilling is full on Wed 12-09 and Thu 12-10, the two days after the boards return.
  productionApi.listOpenProductions.mockResolvedValue([job('cutting', 200, '2026-12-01'), job('drilling', 480, '2026-12-09', '2026-12-10')])
  renderDialog()
  expect(await screen.findByText(note('1 dzień roboczy'))).toBeInTheDocument()
  expect(move('Start: Formatki', '2026-12-10')).toHaveValue('2026-12-10')

  await userEvent.selectOptions(screen.getByLabelText('Cięcie i oklejanie'), 'Hurtownia (pocięte i oklejone)')
  expect(screen.getByLabelText('Start: Formatki')).toHaveValue('2026-11-25')
  expect(screen.getByLabelText('Koniec: Formatki')).toHaveValue('2026-12-08')
  expect(screen.getByLabelText('Start: Wiercenie')).toHaveValue('2026-12-11')
  expect(screen.getByLabelText('Koniec: Pakowanie')).toHaveValue('2026-12-15')
  expect(screen.getByText(note('2 dni robocze'))).toBeInTheDocument()
  expect(screen.queryByText(/po dostawie materiału/)).toBeNull()
})

test('boards ordered from the wholesaler start today as one period for cutting and banding, and drilling cannot be moved before they return', async () => {
  renderDialog()
  const choice = await screen.findByLabelText('Cięcie i oklejanie')
  expect(choice).toHaveValue('workshop')
  expect(Array.from((choice as HTMLSelectElement).options).map((o) => o.textContent)).toEqual(['Warsztat', 'Hurtownia (pocięte i oklejone)'])
  await userEvent.selectOptions(choice, 'Hurtownia (pocięte i oklejone)')

  // Wed 2026-11-25 plus ten working days ends Tue 2026-12-08.
  for (const stage of ['Formatki', 'Oklejanie']) {
    expect(screen.getByLabelText(`Start: ${stage}`)).toHaveValue('2026-11-25')
    expect(screen.getByLabelText(`Koniec: ${stage}`)).toHaveValue('2026-12-08')
  }
  expect(screen.queryByText(/po dostawie materiału/)).toBeNull()
  expect(screen.queryByText(NOTE)).toBeNull()

  const drilling = screen.getByLabelText('Start: Wiercenie')
  expect(drilling).toHaveValue('2026-12-09')
  fireEvent.change(drilling, { target: { value: '2026-12-01' } })
  fireEvent.blur(drilling)
  expect(drilling).toHaveValue('2026-12-09')

  await userEvent.click(screen.getByRole('button', { name: 'Rozpocznij' }))
  expect(productionApi.startProduction).toHaveBeenCalledWith('q1', true, [
    expect.objectContaining({ stage: 'cutting', kind: 'external', planned_start: '2026-11-25', planned_end: '2026-12-08' }),
    expect.objectContaining({ stage: 'banding', kind: 'external', planned_start: '2026-11-25', planned_end: '2026-12-08' }),
    expect.objectContaining({ stage: 'drilling', kind: 'workshop', planned_start: '2026-12-09', planned_end: '2026-12-09' }),
    expect.objectContaining({ stage: 'assembly', kind: 'workshop', planned_start: '2026-12-10', planned_end: '2026-12-10' }),
    expect.objectContaining({ stage: 'packing', kind: 'workshop', total: 10, planned_start: '2026-12-11', planned_end: '2026-12-11' }),
  ])
})

test('the wholesaler default from the norms is preselected', async () => {
  settings.getFurnitureSettings.mockResolvedValue({ ...DEFAULT_NORMS, banding_external_default: true })
  renderDialog()
  expect(await screen.findByLabelText('Cięcie i oklejanie')).toHaveValue('external')
  expect(screen.getByLabelText('Start: Formatki')).toHaveValue('2026-11-25')
})

test('lacquered fronts go to the lacquer shop first and the carcass is planned for their return', async () => {
  // Today is Wed 2026-11-25: 20 fronts take 80 minutes, so they leave on Thu 11-26 for ten working days, back Wed 12-09.
  totals.stageTotals.mockReturnValue({ ...PLAIN, lacquer: 20 })
  renderDialog()
  expect(await screen.findByText(fronts('26.11'))).toBeInTheDocument()
  expect(screen.getByText(/Cięcie zaplanowano po dostawie materiału/)).toBeInTheDocument()
  const shown = () => ['Formatki', 'Oklejanie', 'Wiercenie', 'Lakierowanie', 'Skręcanie', 'Pakowanie'].map((stage) => [screen.getByLabelText<HTMLInputElement>(`Start: ${stage}`).value, screen.getByLabelText<HTMLInputElement>(`Koniec: ${stage}`).value])
  expect(shown()).toEqual([
    ['2026-12-07', '2026-12-07'],
    ['2026-12-08', '2026-12-08'],
    ['2026-12-09', '2026-12-09'],
    ['2026-11-26', '2026-12-09'],
    ['2026-12-10', '2026-12-10'],
    ['2026-12-11', '2026-12-11'],
  ])

  // Lacquer moved to Tue 12-01 returns Mon 12-14: only assembly and packing follow, and the line names the new day.
  move('Start: Lakierowanie', '2026-12-01')
  expect(shown()).toEqual([
    ['2026-12-07', '2026-12-07'],
    ['2026-12-08', '2026-12-08'],
    ['2026-12-09', '2026-12-09'],
    ['2026-12-01', '2026-12-14'],
    ['2026-12-15', '2026-12-15'],
    ['2026-12-16', '2026-12-16'],
  ])
  expect(screen.getByText(fronts('01.12'))).toBeInTheDocument()
  expect(move('Start: Skręcanie', '2026-12-10')).toHaveValue('2026-12-15')

  await userEvent.click(screen.getByRole('button', { name: 'Przelicz z norm' }))
  expect(screen.getByText(fronts('26.11'))).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Rozpocznij' }))
  expect(productionApi.startProduction).toHaveBeenCalledWith('q1', false, [
    expect.objectContaining({ stage: 'cutting', kind: 'workshop', planned_start: '2026-12-07', planned_end: '2026-12-07' }),
    expect.objectContaining({ stage: 'banding', kind: 'workshop', planned_start: '2026-12-08', planned_end: '2026-12-08' }),
    expect.objectContaining({ stage: 'drilling', kind: 'workshop', planned_start: '2026-12-09', planned_end: '2026-12-09' }),
    expect.objectContaining({ stage: 'lacquer', kind: 'external', total: 20, planned_start: '2026-11-26', planned_end: '2026-12-09' }),
    expect.objectContaining({ stage: 'assembly', kind: 'workshop', planned_start: '2026-12-10', planned_end: '2026-12-10' }),
    expect.objectContaining({ stage: 'packing', kind: 'workshop', planned_start: '2026-12-11', planned_end: '2026-12-11' }),
  ])
})

test('with the wholesaler the fronts line stays and the boards are ordered from today', async () => {
  totals.stageTotals.mockReturnValue({ ...PLAIN, lacquer: 20 })
  renderDialog()
  await userEvent.selectOptions(await screen.findByLabelText('Cięcie i oklejanie'), 'Hurtownia (pocięte i oklejone)')
  expect(screen.getByText(fronts('26.11'))).toBeInTheDocument()
  expect(screen.queryByText(/po dostawie materiału/)).toBeNull()
  expect(screen.getByLabelText('Start: Formatki')).toHaveValue('2026-11-25')
  expect(screen.getByLabelText('Koniec: Oklejanie')).toHaveValue('2026-12-08')
  expect(screen.getByLabelText('Start: Wiercenie')).toHaveValue('2026-12-09')
  expect(screen.getByLabelText('Start: Skręcanie')).toHaveValue('2026-12-10')
  expect(screen.getByLabelText('Koniec: Pakowanie')).toHaveValue('2026-12-11')
})
