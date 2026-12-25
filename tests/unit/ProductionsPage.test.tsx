import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Production } from '../../src/admin/production/api'

const api = vi.hoisted(() => ({ listOpenProductions: vi.fn(), listAllProductions: vi.fn() }))
vi.mock('../../src/admin/production/api', () => api)

const { default: ProductionsPage } = await import('../../src/admin/production/ProductionsPage')

const drilling = { stage: 'drilling', kind: 'workshop', total: 112, total_minutes: null, done: 30, planned_start: '2026-11-04', planned_end: '2026-11-06', promised_end: '2026-11-06' } as const

const late: Production = {
  quote_id: 'q1',
  quote_name: 'Kuchnia Nowak',
  client_name: 'Jan Nowak',
  author: 'a@x.pl',
  status: 'in_production',
  started_at: '2026-11-01T08:00:00Z',
  banding_external: false,
  promised_end: '2026-11-10',
  planned_end: '2026-11-10',
  cabinets: 14,
  stages: [
    { ...drilling, stage: 'cutting', done: 112, planned_start: '2026-11-02', planned_end: '2026-11-04', promised_end: '2026-11-04' },
    { stage: 'banding', kind: 'workshop', total: 40, total_minutes: null, done: 0, planned_start: '2026-11-03', planned_end: '2026-11-05', promised_end: '2026-11-05' },
    drilling,
    { stage: 'assembly', kind: 'workshop', total: 14, total_minutes: 300, done: 0, planned_start: '2026-11-05', planned_end: '2026-11-09', promised_end: '2026-11-09' },
    { stage: 'packing', kind: 'workshop', total: 14, total_minutes: null, done: 0, planned_start: '2026-11-06', planned_end: '2026-11-10', promised_end: '2026-11-10' },
  ],
  progress: [],
}

const notStarted: Production = {
  ...late,
  quote_id: 'q2',
  quote_name: 'Szafa Kowalski',
  client_name: 'Anna Kowalska',
  banding_external: true,
  promised_end: '2027-11-12',
  planned_end: '2027-11-10',
  cabinets: 6,
  stages: [
    { stage: 'cutting', kind: 'workshop', total: 50, total_minutes: null, done: 0, planned_start: '2027-11-02', planned_end: '2027-11-03', promised_end: '2027-11-03' },
    { stage: 'banding', kind: 'external', total: 30, total_minutes: null, done: 0, planned_start: '2027-11-03', planned_end: '2027-11-09', promised_end: '2027-11-09', promised_date: null, handed_over_at: null, returned_at: null },
    { stage: 'assembly', kind: 'workshop', total: 6, total_minutes: 120, done: 0, planned_start: '2027-11-09', planned_end: '2027-11-10', promised_end: '2027-11-10' },
  ],
}

const produced: Production = {
  ...late,
  quote_id: 'q3',
  quote_name: 'Łazienka Lis',
  client_name: 'Ewa Lis',
  status: 'produced',
  produced_at: '2026-10-20T10:00:00Z',
  stages: late.stages.map((s) => ({ ...s, done: s.total })),
}

const renderPage = (all = false) =>
  render(
    <MemoryRouter>
      <ProductionsPage today="2026-11-05" all={all} />
    </MemoryRouter>,
  )

describe('ProductionsPage', () => {
  beforeEach(() => {
    api.listOpenProductions.mockResolvedValue([notStarted, late])
  })

  test('lists open realizations with their stage bars and delay badges, late ones first', async () => {
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Realizacje — otwarte (2), opóźnione (1)' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Kuchnia Nowak', 'Szafa Kowalski'])

    const [first, second] = screen.getAllByRole('link')
    expect(first).toHaveAttribute('href', '/admin/realizacje/q1')
    expect(second).toHaveAttribute('href', '/admin/realizacje/q2')
    expect(first).toHaveClass('border-blad')
    expect(second).not.toHaveClass('border-blad')

    expect(within(first).getByText('Oklejanie: 2 dni za planem')).toHaveClass('text-blad')
    expect(within(first).getByText('Jan Nowak · 14 szafek · koniec obiecany 10.11')).toBeInTheDocument()
    expect([...first.querySelectorAll('[data-stage]')].map((b) => [b.getAttribute('data-stage'), b.getAttribute('data-state')])).toEqual([
      ['cutting', 'finished'],
      ['banding', 'late'],
      ['drilling', 'progress'],
      ['assembly', 'not_started'],
      ['packing', 'not_started'],
    ])
    expect(within(first).getByText('Pakowanie · plan 06.11 → 10.11')).toBeInTheDocument()
    expect(within(first).getAllByText('0 / 14 szafek')).toHaveLength(2)
    expect(within(first).getByText('Oklejanie · plan 03.11 → 05.11')).toBeInTheDocument()
    expect(within(first).getByText('0 / 40 mb')).toBeInTheDocument()
    expect(within(first).getByText('Wiercenie · plan 04.11 → 06.11')).toBeInTheDocument()
    expect(within(first).getByText('30 / 112 formatek')).toBeInTheDocument()

    expect(within(second).getByText('start 02.11')).toBeInTheDocument()
    expect(within(second).getByText('Anna Kowalska · 6 szafek · koniec obiecany 12.11 · planowany 10.11')).toBeInTheDocument()
    expect(second.querySelector('[data-stage="banding"]')).toHaveAttribute('data-state', 'external')
    expect(second.querySelector('[data-stage="cutting"]')).toHaveAttribute('data-state', 'not_started')
    expect(within(second).getByText('termin 09.11 · nie oddano')).toBeInTheDocument()
  })

  test('all realizations list the produced ones after the open, marked with their production date', async () => {
    api.listAllProductions.mockResolvedValue([produced, notStarted, late])
    renderPage(true)
    expect(await screen.findByRole('heading', { name: 'Realizacje — wszystkie (3), otwarte (2), opóźnione (1)' })).toBeInTheDocument()
    expect(api.listOpenProductions).not.toHaveBeenCalled()
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Kuchnia Nowak', 'Szafa Kowalski', 'Łazienka Lis'])
    const done = screen.getAllByRole('link')[2]
    expect(done).toHaveAttribute('href', '/admin/realizacje/q3')
    expect(done).not.toHaveClass('border-blad')
    expect(within(done).getByText('zrealizowana 20.10')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Tylko opóźnione' }))
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Kuchnia Nowak'])
  })

  test('filters to late realizations and by name', async () => {
    renderPage()
    await screen.findByText('Kuchnia Nowak')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Tylko opóźnione' }))
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Kuchnia Nowak'])

    await userEvent.click(screen.getByRole('checkbox', { name: 'Tylko opóźnione' }))
    await userEvent.type(screen.getByPlaceholderText('Szukaj po nazwie lub kliencie'), 'kowal')
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Szafa Kowalski'])

    await userEvent.clear(screen.getByPlaceholderText('Szukaj po nazwie lub kliencie'))
    await userEvent.type(screen.getByPlaceholderText('Szukaj po nazwie lub kliencie'), 'nowak')
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Kuchnia Nowak'])
  })
})
