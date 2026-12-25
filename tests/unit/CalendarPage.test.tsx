import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { setDaysOff } from '../../src/admin/production/model/workdays'
import type { Production } from '../../src/admin/production/api'
import { setAuth, useMockAuth } from './authMock'

const api = vi.hoisted(() => ({ listOpenProductions: vi.fn(), loadOffsetDays: vi.fn(), setStageDates: vi.fn(), loadDaysOff: vi.fn().mockResolvedValue([{ date: '2026-11-20', name: 'Inwentaryzacja' }]), addDaysOff: vi.fn(), deleteDaysOff: vi.fn(), renameDaysOff: vi.fn(), countShiftForDaysOff: vi.fn(), shiftProductionsForDaysOff: vi.fn() }))
vi.mock('../../src/admin/production/api', () => api)
vi.mock('../../src/auth/AuthProvider', () => ({ useAuth: () => useMockAuth() }))
const permissions = vi.hoisted(() => ({ fetchMyPermissions: vi.fn(), fetchEnabledModules: vi.fn() }))
vi.mock('../../src/permissions/api', () => permissions)

const { default: CalendarPage } = await import('../../src/admin/production/CalendarPage')
const { default: App } = await import('../../src/App')

const workshop = (stage: string, start: string, end: string, total: number, done = 0) => ({
  stage,
  kind: 'workshop',
  total,
  total_minutes: null,
  done,
  planned_start: start,
  planned_end: end,
  promised_start: start,
  promised_end: end,
})

const nowak = {
  quote_id: 'q1',
  quote_name: 'Kuchnia Nowak',
  client_name: 'Jan Nowak',
  author: 'a@x.pl',
  status: 'in_production',
  started_at: '2026-11-01T08:00:00Z',
  banding_external: false,
  promised_end: '2026-11-12',
  planned_end: '2026-11-12',
  cabinets: 14,
  stages: [
    workshop('cutting', '2026-11-02', '2026-11-04', 112, 112),
    workshop('banding', '2026-11-03', '2026-11-05', 40),
    workshop('drilling', '2026-11-04', '2026-11-06', 112, 30),
    {
      stage: 'lacquer',
      kind: 'external',
      total: 8,
      total_minutes: null,
      done: 0,
      planned_start: '2026-11-06',
      planned_end: '2026-11-10',
      promised_start: '2026-11-06',
      promised_end: '2026-11-10',
      promised_date: '2026-11-10',
      handed_over_at: '2026-11-04',
      returned_at: null,
    },
    { ...workshop('assembly', '2026-11-10', '2026-11-12', 14), total_minutes: 300 },
  ],
  progress: [],
} as Production

const lis = {
  ...nowak,
  quote_id: 'q2',
  quote_name: 'Garderoba Lis',
  client_name: 'Anna Lis',
  promised_end: '2026-11-20',
  planned_end: '2026-11-20',
  cabinets: 6,
  stages: [
    workshop('cutting', '2026-11-09', '2026-11-11', 50),
    workshop('banding', '2026-11-10', '2026-11-12', 30),
    workshop('drilling', '2026-11-11', '2026-11-13', 50),
    { ...workshop('assembly', '2026-11-16', '2026-11-20', 6), total_minutes: 120 },
  ],
} as Production

const renderPage = (today = '2026-11-05') =>
  render(
    <MemoryRouter>
      <CalendarPage today={today} />
    </MemoryRouter>,
  )

const cell = (c: HTMLElement, iso: string) => c.querySelector(`[data-day="${iso}"]`) as HTMLElement

describe('CalendarPage', () => {
  beforeEach(() => {
    api.listOpenProductions.mockResolvedValue([lis, nowak])
    api.loadOffsetDays.mockResolvedValue(1)
    permissions.fetchMyPermissions.mockResolvedValue(['quotes.own'])
    permissions.fetchEnabledModules.mockResolvedValue(['production'])
  })
  afterEach(() => setDaysOff([]))

  test('shows the month grid with stage entries, deadlines, off days and today', async () => {
    const { container } = renderPage()
    expect(await screen.findByRole('heading', { name: 'Realizacje — kalendarz' })).toBeInTheDocument()
    await screen.findAllByRole('link', { name: /Kuchnia Nowak/ })
    expect(screen.getByRole('heading', { name: 'listopad 2026' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'miesiąc' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'tydzień' })).toHaveAttribute('aria-pressed', 'false')

    expect(container.querySelectorAll('[data-day]')).toHaveLength(42)
    const today = container.querySelectorAll('[data-today]')
    expect(today).toHaveLength(1)
    expect(today[0]).toHaveAttribute('data-day', '2026-11-05')
    expect(cell(container, '2026-11-07')).toHaveAttribute('data-off')
    expect(cell(container, '2026-11-08')).toHaveAttribute('data-off')
    expect(cell(container, '2026-11-11')).toHaveAttribute('data-off')
    expect(within(cell(container, '2026-11-11')).getByText('Święto')).toBeInTheDocument()
    expect(cell(container, '2026-11-06')).not.toHaveAttribute('data-off')
    expect(cell(container, '2026-11-09')).not.toHaveAttribute('data-off')
    expect(cell(container, '2026-10-26')).toHaveAttribute('data-outside')
    expect(cell(container, '2026-11-02')).not.toHaveAttribute('data-outside')

    const nov3 = within(cell(container, '2026-11-03'))
    for (const name of ['Kuchnia Nowak · Formatki', 'Kuchnia Nowak · Oklejanie']) {
      expect(nov3.getByRole('link', { name })).toHaveAttribute('href', '/admin/realizacje/q1')
    }
    expect(nov3.getByRole('link', { name: 'Kuchnia Nowak · Formatki' })).toHaveTextContent(/^Kuchnia Nowak · Formatki$/)
    expect(nov3.getByRole('link', { name: 'Kuchnia Nowak · Oklejanie' })).toHaveTextContent('Kuchnia Nowak · Oklejanie')
    expect(nov3.queryByRole('link', { name: 'Kuchnia Nowak · Wiercenie' })).toBeNull()
    expect(nov3.getByRole('link', { name: 'Kuchnia Nowak · Formatki' })).toHaveClass('bg-violet-700', 'text-white')

    const todayLinks = within(cell(container, '2026-11-05')).getAllByRole('link')
    expect(todayLinks.map((l) => l.textContent)).toEqual(['Kuchnia Nowak · Oklejanie 0/40', 'Kuchnia Nowak · Wiercenie 30/112'])
    expect(todayLinks[0]).toHaveClass('bg-red-700')
    expect(todayLinks[1]).toHaveClass('bg-violet-700')

    const lacquer = within(cell(container, '2026-11-06')).getByRole('link', { name: 'Kuchnia Nowak · Lakierowanie zewn.' })
    expect(lacquer).toHaveClass('bg-amber-900')

    const lacquerDeadline = within(cell(container, '2026-11-10')).getByRole('link', { name: '⏰ Kuchnia Nowak: Lakierowanie termin' })
    expect(lacquerDeadline).toHaveClass('border-dashed', 'border-violet-700')
    expect(within(cell(container, '2026-11-12')).getByRole('link', { name: '⏰ Kuchnia Nowak: koniec obiecany' })).toHaveAttribute(
      'href',
      '/admin/realizacje/q1',
    )
    expect(within(cell(container, '2026-11-09')).getByRole('link', { name: 'Garderoba Lis · Formatki' })).toHaveClass('bg-teal-700')
    expect(within(cell(container, '2026-11-07')).queryAllByRole('link')).toHaveLength(0)
    expect(within(cell(container, '2026-11-08')).queryAllByRole('link')).toHaveLength(0)
  })

  test('a custom day off is marked with its name and carries no stage entries', async () => {
    api.listOpenProductions.mockImplementation(async () => (setDaysOff([{ date: '2026-11-09', name: 'Inwentaryzacja' }]), [nowak, lis]))
    const { container } = renderPage()
    await screen.findAllByRole('link', { name: /Kuchnia Nowak/ })
    expect(cell(container, '2026-11-09')).toHaveAttribute('data-off')
    expect(within(cell(container, '2026-11-09')).getByText('Inwentaryzacja')).toBeInTheDocument()
    expect(within(cell(container, '2026-11-09')).queryByRole('link', { name: 'Garderoba Lis · Formatki' })).toBeNull()
    expect(within(cell(container, '2026-11-11')).getByText('Święto')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'tydzień' }))
    await userEvent.click(screen.getByRole('button', { name: '›' }))
    expect(cell(container, '2026-11-09')).toHaveAttribute('data-off')
    expect(within(cell(container, '2026-11-09')).getByText('Inwentaryzacja')).toBeInTheDocument()
  })

  test('the week view has a row per realization with counters and hides the weekend', async () => {
    const { container } = renderPage()
    await screen.findAllByRole('link', { name: /Kuchnia Nowak/ })
    await userEvent.click(screen.getByRole('button', { name: 'tydzień' }))
    expect(screen.getByRole('button', { name: 'tydzień' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { name: '2–8 listopada 2026' })).toBeInTheDocument()

    const headers = [...container.querySelectorAll('[data-day]')]
    expect(headers.map((h) => h.textContent)).toEqual(['pn 2', 'wt 3', 'śr 4', 'cz 5', 'pt 6'])
    expect(cell(container, '2026-11-07')).toBeNull()
    expect(cell(container, '2026-11-08')).toBeNull()
    expect(cell(container, '2026-11-05')).toHaveAttribute('data-today')

    const rows = container.querySelectorAll('[data-row]')
    expect(rows).toHaveLength(1)
    const nowakRow = rows[0] as HTMLElement
    expect(within(nowakRow).getByRole('link', { name: 'Kuchnia Nowak' })).toHaveAttribute('href', '/admin/realizacje/q1')
    expect(within(nowakRow).getByText('koniec obiecany 12.11')).toBeInTheDocument()
    const nov5 = within(nowakRow.querySelector('[data-cell="2026-11-05"]') as HTMLElement)
    const banding = nov5.getByRole('link', { name: 'Oklejanie 0/40 — Kuchnia Nowak' })
    expect(banding).toHaveTextContent(/^Oklejanie 0\/40$/)
    expect(banding).toHaveClass('bg-red-700')
    expect(nov5.getAllByRole('link').map((l) => l.textContent)).toEqual(['Oklejanie 0/40', 'Wiercenie 30/112'])
    const nov3 = within(nowakRow.querySelector('[data-cell="2026-11-03"]') as HTMLElement)
    expect(nov3.getByRole('link', { name: 'Formatki ✓ — Kuchnia Nowak' })).toHaveClass('bg-violet-700')
    const nov6 = within(nowakRow.querySelector('[data-cell="2026-11-06"]') as HTMLElement)
    expect(nov6.getByRole('link', { name: 'Lakierowanie zewn. u wykonawcy — Kuchnia Nowak' })).toHaveClass('bg-amber-900')

    await userEvent.click(screen.getByRole('button', { name: '›' }))
    expect(screen.getByRole('heading', { name: '9–15 listopada 2026' })).toBeInTheDocument()
    expect(cell(container, '2026-11-11')).toHaveAttribute('data-off')
    expect(within(cell(container, '2026-11-11')).getByText('Święto')).toBeInTheDocument()
    const names = [...container.querySelectorAll('[data-row]')].map((r) => within(r as HTMLElement).getAllByRole('link')[0].textContent)
    expect(names).toEqual(['Kuchnia Nowak', 'Garderoba Lis'])

    await userEvent.click(screen.getByRole('button', { name: '›' }))
    await userEvent.click(screen.getByRole('button', { name: '›' }))
    expect(screen.getByRole('heading', { name: '23–29 listopada 2026' })).toBeInTheDocument()
    expect(screen.getByText('Brak etapów w tym tygodniu')).toBeInTheDocument()
    expect(container.querySelectorAll('[data-row]')).toHaveLength(0)
  })

  test('week deadlines show in the row without the name', async () => {
    const { container } = renderPage()
    await screen.findAllByRole('link', { name: /Kuchnia Nowak/ })
    await userEvent.click(screen.getByRole('button', { name: 'tydzień' }))
    await userEvent.click(screen.getByRole('button', { name: '›' }))
    const nowakRow = container.querySelector('[data-row="q1"]') as HTMLElement
    const lacquer = within(nowakRow.querySelector('[data-cell="2026-11-10"]') as HTMLElement).getByRole('link', {
      name: '⏰ Lakierowanie termin — Kuchnia Nowak',
    })
    expect(lacquer).toHaveTextContent(/^⏰ Lakierowanie termin$/)
    expect(lacquer).toHaveClass('border-dashed', 'border-violet-700', 'text-violet-700')
    const end = within(nowakRow.querySelector('[data-cell="2026-11-12"]') as HTMLElement).getByRole('link', { name: '⏰ koniec obiecany — Kuchnia Nowak' })
    expect(end).toHaveTextContent(/^⏰ koniec obiecany$/)
    expect(end).toHaveAttribute('href', '/admin/realizacje/q1')
  })

  test('overdue deadlines and the legend use fixed colours', async () => {
    const { container } = renderPage('2026-11-13')
    await screen.findAllByRole('link', { name: /Kuchnia Nowak/ })
    const lacquerDeadline = within(cell(container, '2026-11-10')).getByRole('link', { name: '⏰ Kuchnia Nowak: Lakierowanie termin' })
    expect(lacquerDeadline).toHaveClass('border-dashed', 'border-red-700', 'text-red-700', 'dark:text-red-300')
    const swatch = (text: string) => screen.getByText(text).querySelector('span')
    expect(swatch('za planem')).toHaveClass('bg-red-700')
    expect(swatch('zewnętrzna')).toHaveClass('bg-amber-900')
    expect(swatch('plan (kolor realizacji)')).toHaveClass('bg-sky-700')
  })

  test('navigates months and returns to today', async () => {
    const { container } = renderPage()
    await screen.findAllByRole('link', { name: /Kuchnia Nowak/ })
    await userEvent.click(screen.getByRole('button', { name: '›' }))
    expect(screen.getByRole('heading', { name: 'grudzień 2026' })).toBeInTheDocument()
    expect(container.querySelectorAll('[data-today]')).toHaveLength(0)
    await userEvent.click(screen.getByRole('button', { name: 'Dziś' }))
    expect(screen.getByRole('heading', { name: 'listopad 2026' })).toBeInTheDocument()
    expect(container.querySelectorAll('[data-today]')).toHaveLength(1)
  })

  test('the month view grows when its handle is dragged down but never cuts its days off', async () => {
    const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return 500 } })
    try {
      const { container } = renderPage()
      await screen.findAllByRole('link', { name: /Garderoba Lis/ })
      const month = container.querySelector('[data-day]')!.closest<HTMLElement>('.rounded-xl')!
      expect(month.style.minHeight).toBe('')
      expect(month.className).not.toMatch(/overflow-y-auto/)
      const handle = screen.getByRole('separator', { name: 'Zmień wysokość' })
      fireEvent.pointerDown(handle, { clientY: 50, pointerId: 1, isPrimary: true, button: 0 })
      fireEvent.pointerMove(handle, { clientY: 200, pointerId: 1 })
      fireEvent.pointerUp(handle, { clientY: 200, pointerId: 1 })
      expect(month.style.minHeight).toBe('650px')
      expect(month.style.height).toBe('')
      expect(localStorage.getItem('calendar.height')).toBe('650')
    } finally {
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight)
    }
  })

  test('filters to late realizations', async () => {
    renderPage()
    await screen.findAllByRole('link', { name: /Garderoba Lis/ })
    await userEvent.click(screen.getByRole('checkbox', { name: 'Tylko opóźnione' }))
    expect(screen.queryAllByRole('link', { name: /Garderoba Lis/ })).toHaveLength(0)
    expect(screen.getAllByRole('link', { name: /Kuchnia Nowak/ }).length).toBeGreaterThan(0)
  })

  test('searches by realization name or client', async () => {
    renderPage()
    await screen.findAllByRole('link', { name: /Garderoba Lis/ })
    await userEvent.type(screen.getByPlaceholderText('Szukaj po nazwie lub kliencie'), 'anna lis')
    expect(screen.queryAllByRole('link', { name: /Kuchnia Nowak/ })).toHaveLength(0)
    expect(screen.getAllByRole('link', { name: /Garderoba Lis/ }).length).toBeGreaterThan(0)
  })

  test('without realizations the calendar still shows its grid, with a short note', async () => {
    api.listOpenProductions.mockResolvedValue([])
    renderPage()
    expect(await screen.findByText('Brak otwartych realizacji')).toBeInTheDocument()
    for (const day of ['pn', 'wt', 'śr', 'cz', 'pt', 'sb', 'nd']) expect(screen.getByText(day)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'tydzień' }))
    expect(screen.getByText('Brak otwartych realizacji')).toBeInTheDocument()
    expect(screen.queryByText('sb')).toBeNull()
    expect(screen.queryByText('nd')).toBeNull()
  })

  test('days off are managed from the calendar in a dialog', async () => {
    api.listOpenProductions.mockResolvedValue([])
    renderPage()
    await screen.findByText('Brak otwartych realizacji')
    await userEvent.click(screen.getByRole('button', { name: 'Dni wolne' }))
    const dialog = screen.getByRole('dialog', { name: 'Dni wolne' })
    expect(await within(dialog).findByText('Inwentaryzacja')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zamknij' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('menu and route', async () => {
    setAuth({ status: 'signedIn', email: 'admin@x.pl', rola: 'admin', theme: 'stolarz', active: true })
    render(<App router="memory" initialPath="/admin/realizacje/kalendarz" />)
    expect(await screen.findByRole('heading', { name: 'Realizacje — kalendarz' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation')
    expect(within(nav).getByRole('link', { name: 'Kalendarz' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Kalendarz' })).toHaveAttribute('href', '/admin/realizacje/kalendarz')
    expect(within(nav).getByRole('link', { name: 'Harmonogram' })).not.toHaveAttribute('aria-current')
  })
})
