import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Production, ProductionStageRow, ProgressEntry } from '../../src/admin/production/api'
import type { StageKey } from '../../src/admin/production/model/stages'
import { GrantsContext } from '../../src/permissions/grants'

const api = vi.hoisted(() => ({
  getProduction: vi.fn(),
  canManageProduction: vi.fn(),
  setStageProgress: vi.fn(),
  setExternalDates: vi.fn(),
  setBandingExternal: vi.fn(),
  finishProduction: vi.fn(),
  revertProduction: vi.fn(),
  reopenProduction: vi.fn(),
  setStageDates: vi.fn(),
  loadOffsetDays: vi.fn(),
}))
vi.mock('../../src/admin/production/api', () => api)

const { default: ProductionPage } = await import('../../src/admin/production/ProductionPage')

const drilling = { stage: 'drilling', kind: 'workshop', total: 112, total_minutes: null, done: 30, planned_start: '2026-11-04', planned_end: '2026-11-06', promised_start: '2026-11-04', promised_end: '2026-11-06' } as const

const base: Production = {
  quote_id: 'q1',
  quote_name: 'Kuchnia Nowak',
  client_name: 'Jan Nowak',
  author: 'a@x.pl',
  status: 'in_production',
  started_at: '2026-11-01T08:00:00Z',
  banding_external: false,
  promised_end: '2026-11-13',
  planned_end: '2026-11-13',
  cabinets: 14,
  stages: [
    { ...drilling, stage: 'cutting', done: 112, planned_start: '2026-11-02', planned_end: '2026-11-04', promised_start: '2026-11-02', promised_end: '2026-11-04' },
    { stage: 'banding', kind: 'workshop', total: 40, total_minutes: null, done: 0, planned_start: '2026-11-03', planned_end: '2026-11-05', promised_start: '2026-11-03', promised_end: '2026-11-05' },
    drilling,
    { stage: 'lacquer', kind: 'external', total: 38, total_minutes: null, done: 0, planned_start: '2026-11-06', planned_end: '2026-11-10', promised_start: '2026-11-06', promised_end: '2026-11-10', promised_date: null, handed_over_at: '2026-11-04', returned_at: null },
    { stage: 'assembly', kind: 'workshop', total: 14, total_minutes: 300, done: 0, planned_start: '2026-11-10', planned_end: '2026-11-12', promised_start: '2026-11-10', promised_end: '2026-11-12' },
    { stage: 'packing', kind: 'workshop', total: 14, total_minutes: null, done: 0, planned_start: '2026-11-12', planned_end: '2026-11-13', promised_start: '2026-11-12', promised_end: '2026-11-13' },
  ],
  progress: [],
}

const withStages = (p: Production, patch: Partial<Record<StageKey, Partial<ProductionStageRow>>>, extra: Partial<Production> = {}): Production => ({
  ...p,
  ...extra,
  stages: p.stages.map((s) => ({ ...s, ...patch[s.stage] })),
})

function Project() {
  return <p>{`Projekt ${useParams().id}`}</p>
}

const renderPage = (admin = false) =>
  render(
    <GrantsContext.Provider value={{ admin, email: 'a@x.pl', keys: new Set() }}>
      <MemoryRouter initialEntries={['/admin/realizacje/q1']}>
        <Routes>
          <Route path="/admin/realizacje/:id" element={<ProductionPage today="2026-11-05" />} />
          <Route path="/admin/projekty/:id" element={<Project />} />
        </Routes>
      </MemoryRouter>
    </GrantsContext.Provider>,
  )

describe('ProductionPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    for (const fn of [api.setStageProgress, api.setExternalDates, api.setBandingExternal, api.finishProduction, api.revertProduction, api.reopenProduction, api.setStageDates]) fn.mockResolvedValue(undefined)
    api.loadOffsetDays.mockResolvedValue(1)
    api.getProduction.mockResolvedValue(base)
    api.canManageProduction.mockResolvedValue(true)
  })

  test('viewers who cannot manage the realization see no finish button and no banding switch', async () => {
    api.canManageProduction.mockResolvedValue(false)
    renderPage()
    const card = await screen.findByRole('region', { name: 'Oklejanie' })
    expect(api.canManageProduction).toHaveBeenCalledWith('q1')
    expect(within(screen.getByRole('region', { name: 'Formatki' })).getByText('Cięcie i oklejanie: Warsztat')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Cięcie i oklejanie' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Zakończ realizację' })).not.toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '+1' })).toBeEnabled()

    cleanup()
    api.canManageProduction.mockResolvedValue(true)
    renderPage()
    expect(await screen.findByRole('combobox', { name: 'Cięcie i oklejanie' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Zakończ realizację' })).toBeInTheDocument()

    cleanup()
    api.canManageProduction.mockResolvedValue(false)
    api.getProduction.mockResolvedValue(withStages(base, { cutting: { kind: 'external' }, banding: { kind: 'external' } }, { banding_external: true }))
    renderPage()
    expect(await screen.findByText('Cięcie i oklejanie: Hurtownia (pocięte i oklejone)')).toBeInTheDocument()
  })

  test('a change that would close the realization asks for confirmation first', async () => {
    const almost = withStages(base, { drilling: { done: 112 }, banding: { done: 40 }, lacquer: { returned_at: '2026-11-05' }, assembly: { done: 13 }, packing: { done: 13 } })
    api.getProduction.mockResolvedValue(almost)
    renderPage()
    const packing = await screen.findByRole('region', { name: 'Pakowanie' })
    expect(within(packing).getByText('13 / 14 szafek')).toBeInTheDocument()

    await userEvent.click(within(screen.getByRole('region', { name: 'Skręcanie' })).getByRole('button', { name: '+1' }))
    expect(api.setStageProgress).toHaveBeenCalledWith('q1', 'assembly', 14)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await userEvent.click(within(packing).getByRole('button', { name: '−1' }))
    expect(api.setStageProgress).toHaveBeenLastCalledWith('q1', 'packing', 12)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await userEvent.click(within(packing).getByRole('button', { name: '+1' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Zakończ realizację')).toBeInTheDocument()
    expect(api.setStageProgress).toHaveBeenCalledTimes(2)
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Wpisz Zakończ' }), 'Zakończ')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zakończ' }))
    expect(api.setStageProgress).toHaveBeenLastCalledWith('q1', 'packing', 14)
  })

  test('assembled but unpacked cabinets do not finish the realization', async () => {
    api.getProduction.mockResolvedValue(withStages(base, { drilling: { done: 112 }, banding: { done: 40 }, lacquer: { returned_at: '2026-11-05' }, assembly: { done: 14 } }))
    renderPage()
    expect(await screen.findByRole('button', { name: 'Zakończ realizację' })).toBeDisabled()
    expect(screen.getByText(/koniec obiecany 13\.11 · planowany 13\.11/)).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('region', { name: 'Formatki' })).getByRole('button', { name: '−1' }))
    await userEvent.click(within(screen.getByRole('region', { name: 'Formatki' })).getByRole('button', { name: 'Wszystko' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('records progress in pieces with quick buttons and a clamped input, and shows the history', async () => {
    const entry: ProgressEntry = { stage: 'drilling', delta: 10, done_after: 40, at: '2026-11-05T09:00:00Z', by_email: 'stolarz@x.pl' }
    api.getProduction.mockResolvedValueOnce(base).mockResolvedValueOnce(withStages(base, { drilling: { done: 40 } }, { progress: [entry] }))
    renderPage()
    const card = await screen.findByRole('region', { name: 'Wiercenie' })
    expect(within(card).getByText('30 / 112 formatek')).toBeInTheDocument()
    expect(within(card).queryByText(/za planem/)).not.toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Oklejanie' })).getByText('Oklejanie: 2 dni za planem')).toBeInTheDocument()

    await userEvent.click(within(card).getByRole('button', { name: '+10' }))
    expect(api.setStageProgress).toHaveBeenCalledWith('q1', 'drilling', 40)
    expect(await within(card).findByText('40 / 112 formatek')).toBeInTheDocument()
    expect(within(card).getByText('05.11.2026, 10:00 · +10 · stolarz@x.pl')).toBeInTheDocument()

    const input = within(card).getByRole('spinbutton', { name: 'Zrobione: Wiercenie' })
    await userEvent.clear(input)
    await userEvent.type(input, '200')
    await userEvent.tab()
    expect(within(card).getByText('Od 0 do 112')).toBeInTheDocument()
    expect(api.setStageProgress).toHaveBeenCalledTimes(1)

    await userEvent.click(within(card).getByRole('button', { name: 'Wszystko' }))
    expect(api.setStageProgress).toHaveBeenLastCalledWith('q1', 'drilling', 112)
  })

  test('the wholesaler switch is locked once cutting or banding has progress or a hand-over', async () => {
    renderPage()
    expect(await screen.findByRole('combobox', { name: 'Cięcie i oklejanie' })).toBeDisabled()
    cleanup()
    api.getProduction.mockResolvedValue(withStages(base, { cutting: { done: 0 }, banding: { done: 1 } }))
    renderPage()
    expect(await screen.findByRole('combobox', { name: 'Cięcie i oklejanie' })).toBeDisabled()
    cleanup()
    const ordered = { kind: 'external', done: 0, promised_date: '2026-11-12', handed_over_at: null, returned_at: null } as const
    api.getProduction.mockResolvedValue(withStages(base, { cutting: { ...ordered, handed_over_at: '2026-11-03' }, banding: ordered }, { banding_external: true }))
    renderPage()
    const select = await screen.findByRole('combobox', { name: 'Cięcie i oklejanie' })
    expect(select).toHaveValue('external')
    expect(select).toBeDisabled()
  })

  test('external stages take a promised date and hand-over dates; cutting and banding switch to the wholesaler together while untouched', async () => {
    const untouched = withStages(base, { cutting: { done: 0 } })
    const ordered = { kind: 'external', promised_date: null, handed_over_at: null, returned_at: null } as const
    const external = withStages(untouched, { cutting: ordered, banding: ordered }, { banding_external: true })
    const promised = withStages(external, { banding: { promised_date: '2026-11-12' } })
    const handedOver = withStages(promised, { banding: { handed_over_at: '2026-11-05' } })
    api.getProduction.mockResolvedValueOnce(untouched).mockResolvedValueOnce(external).mockResolvedValueOnce(promised).mockResolvedValueOnce(handedOver)
    renderPage()

    const select = await screen.findByRole('combobox', { name: 'Cięcie i oklejanie' })
    expect(select).toBeEnabled()
    expect(Array.from((select as HTMLSelectElement).options).map((o) => o.textContent)).toEqual(['Warsztat', 'Hurtownia (pocięte i oklejone)'])
    await userEvent.selectOptions(select, 'Hurtownia (pocięte i oklejone)')
    expect(api.setBandingExternal).toHaveBeenCalledWith('q1', true)

    const date = await screen.findByLabelText('Termin obiecany: Oklejanie')
    fireEvent.change(date, { target: { value: '0002-11-12' } })
    expect(api.setExternalDates).not.toHaveBeenCalled()
    expect(date).toBeEnabled()
    fireEvent.change(date, { target: { value: '2026-11-12' } })
    fireEvent.blur(date)
    expect(api.setExternalDates).toHaveBeenCalledTimes(1)
    expect(api.setExternalDates).toHaveBeenCalledWith('q1', 'banding', '2026-11-12', null, null)
    await waitFor(() => expect(api.getProduction).toHaveBeenCalledTimes(3))
    expect(screen.getByLabelText('Termin obiecany: Oklejanie')).toHaveValue('2026-11-12')

    const card = screen.getByRole('region', { name: 'Oklejanie' })
    expect(within(card).getByText('40 mb do oklejenia')).toBeInTheDocument()
    const cuttingCard = screen.getByRole('region', { name: 'Formatki' })
    expect(within(cuttingCard).getByText('112 formatek do pocięcia')).toBeInTheDocument()
    expect(within(cuttingCard).getByLabelText('Termin obiecany: Formatki')).toBeInTheDocument()
    expect(within(cuttingCard).getByRole('button', { name: 'Oddane do wykonawcy' })).toBeEnabled()
    expect(within(cuttingCard).getByRole('button', { name: 'Odebrane' })).toBeDisabled()
    expect(within(cuttingCard).queryByRole('spinbutton')).toBeNull()
    await userEvent.click(within(card).getByRole('button', { name: 'Oddane do wykonawcy' }))
    expect(api.setExternalDates).toHaveBeenLastCalledWith('q1', 'banding', '2026-11-12', '2026-11-05', null)
    await waitFor(() => expect(within(card).getByRole('button', { name: 'Odebrane' })).toBeEnabled())
    expect(screen.getByRole('combobox', { name: 'Cięcie i oklejanie' })).toBeDisabled()
  })

  test('finishing needs every cabinet packed and externals returned; reverting is for admins', async () => {
    const assembled = withStages(base, { drilling: { done: 112 }, banding: { done: 40 }, assembly: { done: 14 }, packing: { done: 14 } })
    const returned = withStages(assembled, { lacquer: { returned_at: '2026-11-05' } })
    api.getProduction.mockResolvedValueOnce(assembled).mockResolvedValue(returned)
    renderPage()

    const finish = await screen.findByRole('button', { name: 'Zakończ realizację' })
    expect(finish).toBeDisabled()
    expect(screen.getByText('do zamknięcia: Lakierowanie nie odebrana')).toBeInTheDocument()
    expect(screen.getByText('38 formatek do lakierowania')).toBeInTheDocument()

    await userEvent.click(within(screen.getByRole('region', { name: 'Lakierowanie' })).getByRole('button', { name: 'Odebrane' }))
    expect(api.setExternalDates).not.toHaveBeenCalled()
    await userEvent.type(screen.getByRole('textbox', { name: 'Wpisz Zakończ' }), 'Zakończ')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Zakończ' }))
    expect(api.setExternalDates).toHaveBeenCalledWith('q1', 'lacquer', null, '2026-11-04', '2026-11-05')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Zakończ realizację' })).toBeEnabled())
    expect(screen.queryByText(/do zamknięcia/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Zakończ realizację' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Wpisz Zakończ' }), 'Zakończ')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Zakończ' }))
    expect(api.finishProduction).toHaveBeenCalledWith('q1')
    expect(screen.queryByRole('button', { name: 'Cofnij realizację' })).not.toBeInTheDocument()

    cleanup()
    renderPage(true)
    await userEvent.click(await screen.findByRole('button', { name: 'Cofnij realizację' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Wpisz Cofnij' }), 'Cofnij')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cofnij' }))
    expect(api.revertProduction).toHaveBeenCalledWith('q1')
    expect(await screen.findByText('Projekt q1')).toBeInTheDocument()
  })

  test('a produced realization is read-only', async () => {
    const produced = withStages(base, { drilling: { done: 112 }, banding: { done: 40 }, lacquer: { returned_at: '2026-11-10' }, assembly: { done: 14 }, packing: { done: 14 } }, { status: 'produced', produced_at: '2026-11-12T10:00:00Z' })
    api.getProduction.mockResolvedValue(produced)
    renderPage()

    expect(await screen.findByText('Zrealizowano 12.11.2026')).toBeInTheDocument()
    for (const input of screen.getAllByRole('spinbutton')) expect(input).toBeDisabled()
    for (const button of screen.getAllByRole('button', { name: /^(\+1|\+10|−1|Wszystko|Oddane do wykonawcy|Odebrane|Cofnij)$/ })) expect(button).toBeDisabled()
    expect(screen.getByLabelText('Termin obiecany: Lakierowanie')).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Cięcie i oklejanie' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Zakończ realizację' })).not.toBeInTheDocument()
  })

  test('an admin can reopen a produced realization after typing the word', async () => {
    const produced = withStages(base, { drilling: { done: 112 }, banding: { done: 40 }, lacquer: { returned_at: '2026-11-10' }, assembly: { done: 14 }, packing: { done: 14 } }, { status: 'produced', produced_at: '2026-11-12T10:00:00Z' })
    api.getProduction.mockResolvedValueOnce(produced).mockResolvedValue({ ...produced, status: 'in_production', produced_at: null })
    renderPage()
    expect(await screen.findByText('Zrealizowano 12.11.2026')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Przywróć do realizacji' })).not.toBeInTheDocument()

    cleanup()
    api.getProduction.mockReset()
    api.getProduction.mockResolvedValueOnce(base)
    renderPage(true)
    await screen.findByRole('region', { name: 'Wiercenie' })
    expect(screen.queryByRole('button', { name: 'Przywróć do realizacji' })).not.toBeInTheDocument()

    cleanup()
    api.getProduction.mockResolvedValueOnce(produced).mockResolvedValue({ ...produced, status: 'in_production', produced_at: null })
    renderPage(true)
    await userEvent.click(await screen.findByRole('button', { name: 'Przywróć do realizacji' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Przywrócić realizację?')).toBeInTheDocument()
    expect(within(dialog).getByText(/Aby przywrócić „Kuchnia Nowak” do realizacji, wpisz/)).toBeInTheDocument()
    expect(within(dialog).getByText('Postęp etapów zostaje bez zmian. Realizacja wróci na listę otwartych.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Przywróć' }))
    expect(api.reopenProduction).not.toHaveBeenCalled()
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Wpisz Przywróć' }), 'Przywróć')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Przywróć' }))
    expect(api.reopenProduction).toHaveBeenCalledWith('q1')
    await waitFor(() => expect(screen.queryByText('Zrealizowano 12.11.2026')).not.toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Przywróć do realizacji' })).not.toBeInTheDocument()
  })

  test('raising another stage to its total asks for confirmation when that closes a reopened realization', async () => {
    const reopened = withStages(base, { cutting: { done: 110 }, drilling: { done: 112 }, banding: { done: 40 }, lacquer: { returned_at: '2026-11-05' }, assembly: { done: 14 }, packing: { done: 14 } })
    api.getProduction.mockResolvedValue(reopened)
    renderPage()
    const cutting = await screen.findByRole('region', { name: 'Formatki' })
    await userEvent.click(within(cutting).getByRole('button', { name: '−1' }))
    expect(api.setStageProgress).toHaveBeenCalledWith('q1', 'cutting', 109)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(within(cutting).getByRole('button', { name: 'Wszystko' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(api.setStageProgress).toHaveBeenCalledTimes(1)
  })

  test('moving a stage start from the card saves the cascaded dates of every stage and reloads', async () => {
    const moved = [
      { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-04' },
      { stage: 'banding', planned_start: '2026-11-03', planned_end: '2026-11-05' },
      { stage: 'drilling', planned_start: '2026-11-06', planned_end: '2026-11-10' },
      { stage: 'lacquer', planned_start: '2026-11-06', planned_end: '2026-11-10' },
      { stage: 'assembly', planned_start: '2026-11-10', planned_end: '2026-11-12' },
      { stage: 'packing', planned_start: '2026-11-12', planned_end: '2026-11-13' },
    ] as const
    const after = withStages(base, Object.fromEntries(moved.map(({ stage, ...dates }) => [stage, dates])))
    api.getProduction.mockResolvedValueOnce(base).mockResolvedValueOnce(after)
    renderPage()
    const card = await screen.findByRole('region', { name: 'Wiercenie' })
    expect(within(card).getByText('plan 04.11 → 06.11')).toBeInTheDocument()

    const start = within(card).getByLabelText('Start planowany: Wiercenie')
    fireEvent.change(start, { target: { value: '2026-11-06' } })
    expect(api.setStageDates).not.toHaveBeenCalled()
    fireEvent.blur(start)
    expect(api.setStageDates).toHaveBeenCalledWith('q1', moved)
    expect(await within(card).findByText('plan 06.11 → 10.11 · obiecano 04.11 → 06.11')).toBeInTheDocument()
    expect(api.getProduction).toHaveBeenCalledTimes(2)
  })

  test('an end before the predecessor end is raised to it, and an unchanged date makes no call', async () => {
    renderPage()
    const card = await screen.findByRole('region', { name: 'Wiercenie' })
    const end = within(card).getByLabelText('Koniec planowany: Wiercenie')
    fireEvent.change(end, { target: { value: '2026-11-01' } })
    fireEvent.blur(end)
    expect(api.setStageDates).toHaveBeenCalledWith('q1', [
      { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-04' },
      { stage: 'banding', planned_start: '2026-11-03', planned_end: '2026-11-05' },
      { stage: 'drilling', planned_start: '2026-11-04', planned_end: '2026-11-05' },
      { stage: 'lacquer', planned_start: '2026-11-06', planned_end: '2026-11-10' },
      { stage: 'assembly', planned_start: '2026-11-10', planned_end: '2026-11-12' },
      { stage: 'packing', planned_start: '2026-11-12', planned_end: '2026-11-13' },
    ])
    await waitFor(() => expect(api.getProduction).toHaveBeenCalledTimes(2))
    fireEvent.change(end, { target: { value: '2026-11-06' } })
    fireEvent.keyDown(end, { key: 'Enter' })
    expect(end).toHaveValue('2026-11-06')
    expect(api.setStageDates).toHaveBeenCalledTimes(1)
  })

  test('a realization out of production has no date fields', async () => {
    api.getProduction.mockResolvedValue({ ...base, status: 'produced', produced_at: '2026-11-12T10:00:00Z' })
    const view = renderPage()
    await screen.findByText('Zrealizowano 12.11.2026')
    expect(screen.queryByLabelText(/^(Start|Koniec) planowany/)).not.toBeInTheDocument()
    view.unmount()

    api.getProduction.mockResolvedValue({ ...base, status: 'archived' })
    renderPage()
    await screen.findByRole('region', { name: 'Wiercenie' })
    expect(screen.queryByLabelText(/^(Start|Koniec) planowany/)).not.toBeInTheDocument()
    for (const button of screen.getAllByRole('button', { name: /^(\+1|\+10|−1|Wszystko)$/ })) expect(button).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Zakończ realizację' })).not.toBeInTheDocument()
  })
})
