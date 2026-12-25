import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { setDaysOff } from '../../src/admin/production/model/workdays'
import type { Production } from '../../src/admin/production/api'
import { setAuth, useMockAuth } from './authMock'

const api = vi.hoisted(() => ({ listOpenProductions: vi.fn(), loadOffsetDays: vi.fn(), setStageDates: vi.fn() }))
vi.mock('../../src/admin/production/api', () => api)
vi.mock('../../src/auth/AuthProvider', () => ({ useAuth: () => useMockAuth() }))
const permissions = vi.hoisted(() => ({ fetchMyPermissions: vi.fn(), fetchEnabledModules: vi.fn() }))
vi.mock('../../src/permissions/api', () => permissions)

const { default: GanttPage } = await import('../../src/admin/production/GanttPage')
const { default: App } = await import('../../src/App')

const banding = { stage: 'banding', kind: 'workshop', total: 112, total_minutes: null, done: 30, planned_start: '2026-11-03', planned_end: '2026-11-05', promised_start: '2026-11-03', promised_end: '2026-11-05' } as const

const late: Production = {
  quote_id: 'q1',
  quote_name: 'Kuchnia Nowak',
  client_name: 'Jan Nowak',
  author: 'a@x.pl',
  status: 'in_production',
  started_at: '2026-11-01T08:00:00Z',
  banding_external: false,
  promised_end: '2026-11-09',
  planned_end: '2026-11-09',
  cabinets: 14,
  stages: [
    { ...banding, stage: 'cutting', done: 112, planned_start: '2026-11-02', planned_end: '2026-11-04', promised_start: '2026-11-02', promised_end: '2026-11-04' },
    banding,
    { stage: 'drilling', kind: 'workshop', total: 40, total_minutes: null, done: 0, planned_start: '2026-11-04', planned_end: '2026-11-06', promised_start: '2026-11-04', promised_end: '2026-11-06' },
    { stage: 'assembly', kind: 'workshop', total: 14, total_minutes: 300, done: 0, planned_start: '2026-11-05', planned_end: '2026-11-09', promised_start: '2026-11-05', promised_end: '2026-11-09' },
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
    { stage: 'cutting', kind: 'workshop', total: 50, total_minutes: null, done: 0, planned_start: '2027-11-02', planned_end: '2027-11-03', promised_start: '2027-11-02', promised_end: '2027-11-03' },
    { stage: 'banding', kind: 'external', total: 30, total_minutes: null, done: 0, planned_start: '2027-11-03', planned_end: '2027-11-09', promised_start: '2027-11-03', promised_end: '2027-11-09', promised_date: null, handed_over_at: null, returned_at: null },
    { stage: 'assembly', kind: 'workshop', total: 6, total_minutes: 120, done: 0, planned_start: '2027-11-09', planned_end: '2027-11-10', promised_start: '2027-11-09', promised_end: '2027-11-10' },
  ],
}

const planned: Production = {
  ...late,
  promised_end: '2026-11-12',
  planned_end: '2026-11-12',
  stages: [
    late.stages[0],
    banding,
    late.stages[2],
    { stage: 'lacquer', kind: 'external', total: 8, total_minutes: null, done: 0, planned_start: '2026-11-06', planned_end: '2026-11-10', promised_start: '2026-11-06', promised_end: '2026-11-10', promised_date: null, handed_over_at: null, returned_at: null },
    { ...late.stages[3], planned_start: '2026-11-10', planned_end: '2026-11-12', promised_start: '2026-11-10', promised_end: '2026-11-12' },
  ],
}

const renderPage = (dayWidth?: number) =>
  render(
    <MemoryRouter>
      <GanttPage today="2026-11-05" dayWidth={dayWidth} />
    </MemoryRouter>,
  )

const renderPlanned = async () => {
  api.listOpenProductions.mockResolvedValue([planned])
  const view = renderPage(40)
  await screen.findByText('Kuchnia Nowak')
  api.listOpenProductions.mockClear()
  return view.container.querySelector('[data-stage="banding"]') as HTMLElement
}

const MOUSE = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 }
const TOUCH = { pointerId: 2, pointerType: 'touch', isPrimary: true, button: 0 }

const drag = (target: HTMLElement, dx: number) => {
  fireEvent.pointerDown(target, { ...MOUSE, clientX: 100 })
  fireEvent.pointerMove(target, { ...MOUSE, clientX: 100 + dx })
  fireEvent.pointerUp(target, { ...MOUSE, clientX: 100 + dx })
}

const swipe = (target: HTMLElement, ...moves: [number, number][]) => {
  fireEvent.pointerDown(target, { ...TOUCH, clientX: 100, clientY: 100 })
  for (const [dx, dy] of moves) fireEvent.pointerMove(target, { ...TOUCH, clientX: 100 + dx, clientY: 100 + dy })
}

const dayHeaders = (c: HTMLElement) => c.querySelectorAll('[data-day]')
const rowToggle = (name: string) => screen.getByRole('button', { name })

describe('GanttPage', () => {
  beforeEach(() => {
    api.listOpenProductions.mockResolvedValue([notStarted, late])
    api.loadOffsetDays.mockResolvedValue(1)
    api.setStageDates.mockReset().mockResolvedValue(undefined)
    permissions.fetchMyPermissions.mockResolvedValue(['quotes.own'])
    permissions.fetchEnabledModules.mockResolvedValue(['production'])
  })
  afterEach(() => setDaysOff([]))

  test('a custom day off is shaded like a holiday and named', async () => {
    api.listOpenProductions.mockImplementation(async () => (setDaysOff([{ date: '2026-11-09', name: 'Inwentaryzacja' }]), [late]))
    const { container } = renderPage()
    await screen.findByText('Kuchnia Nowak')
    expect(container.querySelector('[data-day="2026-11-09"]')).toHaveAttribute('data-off')
    expect(container.querySelector('[data-day="2026-11-09"]')).toHaveAttribute('title', 'Inwentaryzacja')
    expect(container.querySelector('[data-day="2026-11-11"]')).toHaveAttribute('title', 'Święto')
    expect(container.querySelector('[data-day="2026-11-10"]')).not.toHaveAttribute('title')
  })

  test('shows open realizations on a sliding five-week axis with stage bars, today and off days', async () => {
    const { container } = renderPage()
    expect(await screen.findByRole('heading', { name: 'Realizacje — harmonogram' })).toBeInTheDocument()
    await screen.findByText('Kuchnia Nowak')
    expect(screen.getByRole('heading', { name: '26.10 – 29.11.2026' })).toBeInTheDocument()

    expect(dayHeaders(container)).toHaveLength(210)
    const today = container.querySelectorAll('[data-today]')
    expect(today).toHaveLength(1)
    expect(today[0]).toHaveAttribute('data-day', '2026-11-05')
    expect(container.querySelector('[data-day="2026-11-07"]')).toHaveAttribute('data-off')
    expect(container.querySelector('[data-day="2026-11-08"]')).toHaveAttribute('data-off')
    expect(container.querySelector('[data-day="2026-11-11"]')).toHaveAttribute('data-off')
    expect(container.querySelector('[data-day="2026-11-06"]')).not.toHaveAttribute('data-off')
    expect(container.querySelector('[data-day="2026-11-09"]')).not.toHaveAttribute('data-off')

    expect(screen.getAllByRole('button', { expanded: true }).map((b) => b.textContent)).toEqual([expect.stringContaining('Kuchnia Nowak')])
    expect(screen.getByText('koniec obiecany 09.11')).toBeInTheDocument()
    expect(screen.getByText('Oklejanie 30/112')).toBeInTheDocument()
    const bar = container.querySelector('[data-stage="banding"]') as HTMLElement
    expect(bar).toHaveAttribute('data-from', '2026-11-03')
    expect(bar).toHaveAttribute('data-to', '2026-11-05')
    expect(bar).toHaveAttribute('aria-label', 'Kuchnia Nowak · Oklejanie 30/112, 03.11–05.11')
    expect(bar.querySelector('[data-late]')).not.toBeNull()
    expect(container.querySelector('[data-stage="cutting"]')!.querySelector('[data-late]')).toBeNull()
    expect(container.querySelectorAll('[data-stage]')).toHaveLength(4)

    const other = rowToggle('Szafa Kowalski')
    expect(other).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('koniec obiecany 12.11')).toBeInTheDocument()
    expect(screen.getByText('planowany 10.11')).toBeInTheDocument()
    expect(screen.queryByText('Formatki 0/50')).toBeNull()
    await userEvent.click(other)
    expect(other).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Formatki 0/50')).toBeInTheDocument()
    expect(screen.getByText('Oklejanie zewn.')).toBeInTheDocument()

    await userEvent.click(rowToggle('Kuchnia Nowak'))
    expect(container.querySelector('[data-stage="banding"]')).toBeNull()
    expect(screen.getByText('obiecany koniec')).toBeInTheDocument()
  })

  test('Dziś scrolls back every time and keeps today in view when the zoom shows fewer days than the window', async () => {
    const original = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const day = this.getAttribute('data-day')
      const days = [...(this.parentElement?.querySelectorAll('[data-day]') ?? [])].map((d) => d.getAttribute('data-day'))
      const left = day ? days.indexOf(day) * 40 : 0
      return { left, right: left + 40, top: 0, bottom: 0, width: 40, height: 0, x: left, y: 0, toJSON: () => ({}) } as DOMRect
    }
    try {
      localStorage.setItem('gantt.zoom', 'wide')
      const { container } = renderPage()
      await screen.findByText('Kuchnia Nowak')
      await userEvent.click(screen.getByRole('button', { name: '2 tygodnie' }))
      const wrapper = container.querySelector('.overflow-auto') as HTMLElement
      const days = [...container.querySelectorAll('[data-day]')].map((d) => d.getAttribute('data-day'))
      const expected = (days.indexOf('2026-11-05') - 1) * 40
      expect(wrapper.scrollLeft).toBe(expected)
      wrapper.scrollLeft = 5000
      await userEvent.click(screen.getByRole('button', { name: 'Dziś' }))
      expect(wrapper.scrollLeft).toBe(expected)
    } finally {
      Element.prototype.getBoundingClientRect = original
      localStorage.removeItem('gantt.zoom')
    }
  })

  test('navigates by a week, switches the window length and remembers the day width', async () => {
    const { container } = renderPage()
    await screen.findByText('Kuchnia Nowak')
    await userEvent.click(screen.getByRole('button', { name: '›' }))
    expect(screen.getByRole('heading', { name: '02.11 – 06.12.2026' })).toBeInTheDocument()
    expect(dayHeaders(container)).toHaveLength(210)
    expect(container.querySelectorAll('[data-today]')).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: '›' }))
    expect(screen.getByRole('heading', { name: '09.11 – 13.12.2026' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dziś' }))
    expect(screen.getByRole('heading', { name: '26.10 – 29.11.2026' })).toBeInTheDocument()

    expect(screen.getByRole('button', { name: 'miesiąc' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: '2 tygodnie' }))
    expect(screen.getByRole('button', { name: '2 tygodnie' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'miesiąc' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('heading', { name: '26.10 – 08.11.2026' })).toBeInTheDocument()
    expect(dayHeaders(container)).toHaveLength(84)
    await userEvent.click(screen.getByRole('button', { name: '‹' }))
    expect(screen.getByRole('heading', { name: '19.10 – 01.11.2026' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: '3 tygodnie' }))
    expect(screen.getByRole('heading', { name: '19.10 – 08.11.2026' })).toBeInTheDocument()
    expect(dayHeaders(container)).toHaveLength(126)
    await userEvent.click(screen.getByRole('button', { name: 'kwartał' }))
    expect(screen.getByRole('heading', { name: '19.10.2026 – 17.01.2027' })).toBeInTheDocument()
    expect(dayHeaders(container)).toHaveLength(546)

    const grid = container.querySelector('[data-day]')!.parentElement!
    expect(grid.style.gridTemplateColumns).toContain('/ 91 * 1)')
    expect(grid).toHaveClass('w-max')
    expect(grid.style.gridAutoRows).toBe('minmax(1.75rem, auto)')
    expect(grid.parentElement!.style.height).toBe('')
    expect(container.querySelector<HTMLElement>('[data-stage="banding"]')!.style.height).toBe('1.25rem')
    await userEvent.click(screen.getByRole('button', { name: '×2' }))
    expect(screen.getByRole('button', { name: '×2' })).toHaveAttribute('aria-pressed', 'true')
    expect(grid.style.gridTemplateColumns).toContain('/ 91 * 2)')
    expect(grid.style.gridAutoRows).toBe('minmax(3.5rem, auto)')
    expect(container.querySelector<HTMLElement>('[data-stage="banding"]')!.style.height).toBe('2.5rem')
    expect(localStorage.getItem('gantt.zoom')).toBe('wide')
  })

  test('marks the promised end of a stage whose plan moved', async () => {
    const moved = { ...late, stages: late.stages.map((s) => (s.stage === 'drilling' ? { ...s, planned_end: '2026-11-09' } : s)) }
    api.listOpenProductions.mockResolvedValue([moved])
    const { container } = renderPage()
    await screen.findByText('Kuchnia Nowak')
    const ticks = container.querySelectorAll('[data-promised]')
    expect(ticks).toHaveLength(1)
    expect(ticks[0]).toHaveAttribute('data-promised', '2026-11-06')
    expect(ticks[0]).toHaveStyle({ gridColumn: '48 / 49' })
    expect(container.querySelector('[data-stage="drilling"]')).toHaveStyle({ gridColumn: '46 / 52' })
  })

  test('keeps toggled rows across reloads and collapses newly seen on-time realizations', async () => {
    const page = (today: string) => (
      <MemoryRouter>
        <GanttPage today={today} />
      </MemoryRouter>
    )
    api.listOpenProductions.mockClear()
    const { rerender } = render(page('2026-11-05'))
    await screen.findByText('Kuchnia Nowak')
    await userEvent.click(rowToggle('Kuchnia Nowak'))
    expect(rowToggle('Kuchnia Nowak')).toHaveAttribute('aria-expanded', 'false')

    const newcomer = { ...notStarted, quote_id: 'q3', quote_name: 'Garderoba Lis' }
    api.listOpenProductions.mockResolvedValue([notStarted, late, newcomer])
    rerender(page('2026-11-06'))
    await screen.findByText('Garderoba Lis')
    expect(api.listOpenProductions).toHaveBeenCalledTimes(2)
    expect(rowToggle('Kuchnia Nowak')).toHaveAttribute('aria-expanded', 'false')
    expect(rowToggle('Garderoba Lis')).toHaveAttribute('aria-expanded', 'false')
  })

  test('shows the full text of a one-day stage beyond its bar', async () => {
    const oneDay = { ...late, stages: late.stages.map((s) => (s.stage === 'banding' ? { ...s, planned_start: '2026-11-05', planned_end: '2026-11-05', promised_start: '2026-11-05' } : s)) }
    api.listOpenProductions.mockResolvedValue([oneDay])
    const { container } = renderPage()
    await screen.findByText('Kuchnia Nowak')
    const bar = container.querySelector('[data-stage="banding"]') as HTMLElement
    expect(bar).toHaveStyle({ gridColumn: '47 / 48' })
    expect(bar).toHaveAttribute('role', 'img')
    expect(within(bar).getByText('30/112')).toHaveClass('whitespace-nowrap')
    for (const el of [bar, ...bar.querySelectorAll('*')]) {
      if (el.textContent?.includes('30/112')) expect(el.className).not.toMatch(/overflow-hidden|truncate/)
    }
  })

  test('dragging a bar three days right saves the cascaded dates', async () => {
    const bar = await renderPlanned()
    expect(bar).toHaveClass('cursor-grab')
    expect(bar).toHaveStyle({ touchAction: 'pan-y' })
    expect(bar).toHaveAttribute('aria-roledescription', 'pasek etapu')
    drag(bar, 120)
    await waitFor(() => expect(api.listOpenProductions).toHaveBeenCalledTimes(1))
    expect(api.setStageDates).toHaveBeenCalledWith('q1', [
      { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-04' },
      { stage: 'banding', planned_start: '2026-11-06', planned_end: '2026-11-10' },
      { stage: 'drilling', planned_start: '2026-11-09', planned_end: '2026-11-12' },
      { stage: 'lacquer', planned_start: '2026-11-06', planned_end: '2026-11-10' },
      { stage: 'assembly', planned_start: '2026-11-10', planned_end: '2026-11-13' },
    ])
    expect(screen.getByRole('button', { name: 'Kuchnia Nowak' })).toHaveAttribute('aria-expanded', 'true')
  })

  test('dragging the end handle stretches the stage and an end on a Saturday snaps to Monday', async () => {
    const bar = await renderPlanned()
    const handle = bar.querySelector('[data-handle="end"]') as HTMLElement
    expect(handle).toHaveAttribute('aria-hidden', 'true')
    expect(handle).toHaveClass('cursor-ew-resize')
    drag(handle, 80)
    await waitFor(() => expect(api.listOpenProductions).toHaveBeenCalledTimes(1))
    expect(api.setStageDates).toHaveBeenCalledWith('q1', [
      { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-04' },
      { stage: 'banding', planned_start: '2026-11-03', planned_end: '2026-11-09' },
      { stage: 'drilling', planned_start: '2026-11-04', planned_end: '2026-11-10' },
      { stage: 'lacquer', planned_start: '2026-11-06', planned_end: '2026-11-10' },
      { stage: 'assembly', planned_start: '2026-11-10', planned_end: '2026-11-12' },
    ])
  })

  test('with boards at the wholesaler drilling cannot be dragged before they return, and dragging banding moves cutting with it', async () => {
    const ordered = { kind: 'external', done: 0, planned_start: '2026-11-02', planned_end: '2026-11-16', promised_start: '2026-11-02', promised_end: '2026-11-16', promised_date: '2026-11-16', handed_over_at: null, returned_at: null } as const
    const wholesaler: Production = {
      ...late,
      banding_external: true,
      stages: [
        { ...late.stages[0], ...ordered },
        { ...late.stages[1], ...ordered },
        { ...late.stages[2], planned_start: '2026-11-17', planned_end: '2026-11-19' },
        { ...late.stages[3], planned_start: '2026-11-18', planned_end: '2026-11-20' },
      ],
    }
    api.listOpenProductions.mockResolvedValue([wholesaler])
    const { container } = renderPage(40)
    await screen.findByText('Kuchnia Nowak')
    api.listOpenProductions.mockClear()
    drag(container.querySelector('[data-stage="drilling"]') as HTMLElement, -120)
    expect(api.setStageDates).not.toHaveBeenCalled()
    drag(container.querySelector('[data-stage="banding"]') as HTMLElement, 80)
    await waitFor(() => expect(api.listOpenProductions).toHaveBeenCalledTimes(1))
    expect(api.setStageDates).toHaveBeenCalledWith('q1', [
      { stage: 'cutting', planned_start: '2026-11-04', planned_end: '2026-11-18' },
      { stage: 'banding', planned_start: '2026-11-04', planned_end: '2026-11-18' },
      { stage: 'drilling', planned_start: '2026-11-19', planned_end: '2026-11-23' },
      { stage: 'assembly', planned_start: '2026-11-20', planned_end: '2026-11-24' },
    ])
  })

  test('a drag that changes nothing makes no call', async () => {
    const bar = await renderPlanned()
    drag(bar, 10)
    drag(bar.querySelector('[data-handle="end"]') as HTMLElement, -10)
    await new Promise((r) => setTimeout(r, 0))
    expect(api.setStageDates).not.toHaveBeenCalled()
    expect(api.listOpenProductions).not.toHaveBeenCalled()
  })

  test('a drag beyond the visible range still lands on a workday', async () => {
    const bar = await renderPlanned()
    drag(bar, 1200)
    await waitFor(() => expect(api.setStageDates).toHaveBeenCalledTimes(1))
    expect(api.setStageDates).toHaveBeenCalledWith('q1', [
      { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-04' },
      { stage: 'banding', planned_start: '2026-12-03', planned_end: '2026-12-07' },
      { stage: 'drilling', planned_start: '2026-12-04', planned_end: '2026-12-08' },
      { stage: 'lacquer', planned_start: '2026-11-06', planned_end: '2026-11-10' },
      { stage: 'assembly', planned_start: '2026-12-07', planned_end: '2026-12-09' },
    ])
  })

  test('previews the cascade while dragging and Escape drops it', async () => {
    const bar = await renderPlanned()
    fireEvent.pointerDown(bar, { ...MOUSE, clientX: 100 })
    fireEvent.pointerMove(bar, { ...MOUSE, clientX: 220 })
    expect(bar).toHaveAttribute('data-from', '2026-11-06')
    expect(bar).toHaveClass('cursor-grabbing')
    expect(document.querySelector('[data-stage="assembly"]')).toHaveAttribute('data-to', '2026-11-13')
    expect(document.querySelector('[data-stage="lacquer"]')).toHaveAttribute('data-from', '2026-11-06')
    expect(document.querySelector('[data-realization="q1"]')).toHaveStyle({ gridColumn: '44 / 56' })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(bar).toHaveAttribute('data-from', '2026-11-03')
    fireEvent.pointerUp(bar, { ...MOUSE, clientX: 220 })

    fireEvent.pointerDown(bar, { ...MOUSE, clientX: 100 })
    fireEvent.pointerMove(bar, { ...MOUSE, clientX: 220 })
    fireEvent.pointerCancel(bar, MOUSE)
    expect(bar).toHaveAttribute('data-from', '2026-11-03')
    await new Promise((r) => setTimeout(r, 0))
    expect(api.setStageDates).not.toHaveBeenCalled()
  })

  test('a touch drag starts only after a clearly horizontal move', async () => {
    const bar = await renderPlanned()
    swipe(bar, [6, 0])
    expect(bar).toHaveAttribute('data-from', '2026-11-03')
    expect(bar).not.toHaveClass('cursor-grabbing')
    fireEvent.pointerUp(bar, { ...TOUCH, clientX: 106, clientY: 100 })

    swipe(bar, [5, 30])
    expect(bar).not.toHaveClass('cursor-grabbing')
    fireEvent.pointerUp(bar, { ...TOUCH, clientX: 105, clientY: 130 })

    swipe(bar, [5, 30], [60, 30])
    expect(bar).toHaveAttribute('data-from', '2026-11-03')
    fireEvent.pointerUp(bar, { ...TOUCH, clientX: 160, clientY: 130 })
    await new Promise((r) => setTimeout(r, 0))
    expect(api.setStageDates).not.toHaveBeenCalled()

    swipe(bar, [40, 5])
    expect(bar).toHaveAttribute('data-from', '2026-11-04')
    fireEvent.pointerMove(bar, { ...TOUCH, pointerId: 9, clientX: 300, clientY: 105 })
    fireEvent.pointerUp(bar, { ...TOUCH, pointerId: 9, clientX: 300, clientY: 105 })
    expect(bar).toHaveAttribute('data-from', '2026-11-04')
    expect(api.setStageDates).not.toHaveBeenCalled()
    fireEvent.pointerUp(bar, { ...TOUCH, clientX: 140, clientY: 105 })
    await waitFor(() => expect(api.setStageDates).toHaveBeenCalledTimes(1))
    expect(api.setStageDates.mock.calls[0][1]).toContainEqual({ stage: 'banding', planned_start: '2026-11-04', planned_end: '2026-11-06' })
  })

  test('ignores a right-button press and a secondary pointer', async () => {
    const bar = await renderPlanned()
    for (const press of [{ ...MOUSE, button: 2 }, { ...TOUCH, pointerId: 3, isPrimary: false }]) {
      fireEvent.pointerDown(bar, { ...press, clientX: 100, clientY: 100 })
      fireEvent.pointerMove(bar, { ...press, clientX: 220, clientY: 100 })
      expect(bar).toHaveAttribute('data-from', '2026-11-03')
      fireEvent.pointerUp(bar, { ...press, clientX: 220, clientY: 100 })
    }
    await new Promise((r) => setTimeout(r, 0))
    expect(api.setStageDates).not.toHaveBeenCalled()
  })

  test('keeps the preview until the saved dates are reloaded and blocks drags meanwhile', async () => {
    let resolve!: () => void
    api.setStageDates.mockReturnValueOnce(new Promise<void>((r) => (resolve = r)))
    const bar = await renderPlanned()
    drag(bar, 120)
    expect(bar).toHaveAttribute('data-from', '2026-11-06')
    const drilling = document.querySelector('[data-stage="drilling"]') as HTMLElement
    drag(drilling, 120)
    expect(drilling).toHaveAttribute('data-from', '2026-11-09')
    expect(api.setStageDates).toHaveBeenCalledTimes(1)

    const saved = { ...planned, stages: planned.stages.map((s) => (s.stage === 'banding' ? { ...s, planned_start: '2026-11-06', planned_end: '2026-11-10' } : s)) }
    api.listOpenProductions.mockResolvedValue([saved])
    resolve()
    await waitFor(() => expect(api.listOpenProductions).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(document.querySelector('[data-stage="drilling"]')).toHaveAttribute('data-from', '2026-11-04'))
    expect(document.querySelector('[data-stage="banding"]')).toHaveAttribute('data-from', '2026-11-06')

    drag(document.querySelector('[data-stage="drilling"]') as HTMLElement, 120)
    await waitFor(() => expect(api.setStageDates).toHaveBeenCalledTimes(2))
  })

  test('reverts the preview when saving dragged dates fails', async () => {
    let reject!: (e: Error) => void
    api.setStageDates.mockReturnValueOnce(new Promise<void>((_, r) => (reject = r)))
    const bar = await renderPlanned()
    drag(bar, 120)
    expect(bar).toHaveAttribute('data-from', '2026-11-06')
    reject(new Error('boom'))
    expect(await screen.findByText('Nie udało się zapisać terminów etapu.')).toHaveClass('text-blad')
    expect(bar).toHaveAttribute('data-from', '2026-11-03')
  })

  test('shows an error when saving dragged dates fails', async () => {
    api.setStageDates.mockRejectedValueOnce(new Error('boom'))
    const bar = await renderPlanned()
    drag(bar, 120)
    expect(await screen.findByText('Nie udało się zapisać terminów etapu.')).toHaveClass('text-blad')
    expect(screen.getByText('Kuchnia Nowak')).toBeInTheDocument()
  })

  test('scrolls the chart to the chosen window after a zoom and reports the visible range while scrolling', async () => {
    const rect = Element.prototype.getBoundingClientRect
    const offsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!
    const clientWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')!
    Element.prototype.getBoundingClientRect = function () {
      const left = this.getAttribute('data-day') === '2026-10-26' ? 800 : 0
      return { left, right: left, top: 0, bottom: 0, width: 0, height: 0, x: left, y: 0, toJSON: () => ({}) } as DOMRect
    }
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return 200 } })
    Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get() { return 1000 } })
    try {
      const { container } = renderPage()
      await screen.findByText('Kuchnia Nowak')
      const wrapper = container.querySelector('[data-day]')!.parentElement!.parentElement!
      await userEvent.click(screen.getByRole('button', { name: '×2' }))
      expect(wrapper.scrollLeft).toBe(600)
      fireEvent.scroll(wrapper, { target: { scrollLeft: 200 * 42 } })
      expect(screen.getByRole('heading', { name: '02.11 – 06.12.2026' })).toBeInTheDocument()
      fireEvent.scroll(wrapper, { target: { scrollLeft: 0 } })
      expect(screen.getByRole('heading', { name: '21.09 – 25.10.2026' })).toBeInTheDocument()
    } finally {
      Element.prototype.getBoundingClientRect = rect
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', offsetWidth)
      Object.defineProperty(Element.prototype, 'clientWidth', clientWidth)
    }
  })

  test('the chart grows when its handle is dragged down and the rows share the height', async () => {
    const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return 400 } })
    localStorage.clear()
    try {
      const { container } = renderPage()
      await screen.findByText('Kuchnia Nowak')
      const grid = container.querySelector('[data-day]')!.parentElement!
      const wrapper = grid.parentElement!
      const handle = screen.getByRole('separator', { name: 'Zmień wysokość' })
      fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1, isPrimary: true, button: 0 })
      fireEvent.pointerMove(handle, { clientY: 300, pointerId: 1 })
      fireEvent.pointerUp(handle, { clientY: 300, pointerId: 1 })
      expect(wrapper.style.height).toBe('600px')
      expect(grid.style.gridAutoRows).toBe('minmax(1.75rem, 1fr)')
      expect(localStorage.getItem('gantt.height')).toBe('600')
      fireEvent.doubleClick(handle)
      expect(wrapper.style.height).toBe('')
      expect(grid.style.gridAutoRows).toBe('minmax(1.75rem, auto)')
      expect(localStorage.getItem('gantt.height')).toBeNull()
    } finally {
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight)
    }
  })

  test('filters to late realizations', async () => {
    renderPage()
    await screen.findByText('Kuchnia Nowak')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Tylko opóźnione' }))
    expect(screen.getByText('Kuchnia Nowak')).toBeInTheDocument()
    expect(screen.queryByText('Szafa Kowalski')).toBeNull()
  })

  test('searches by realization name or client', async () => {
    renderPage()
    await screen.findByText('Kuchnia Nowak')
    await userEvent.type(screen.getByPlaceholderText('Szukaj po nazwie lub kliencie'), 'anna')
    expect(screen.getByText('Szafa Kowalski')).toBeInTheDocument()
    expect(screen.queryByText('Kuchnia Nowak')).toBeNull()
    await userEvent.clear(screen.getByPlaceholderText('Szukaj po nazwie lub kliencie'))
    await userEvent.type(screen.getByPlaceholderText('Szukaj po nazwie lub kliencie'), 'kuchnia')
    expect(screen.getByText('Kuchnia Nowak')).toBeInTheDocument()
    expect(screen.queryByText('Szafa Kowalski')).toBeNull()
    await userEvent.type(screen.getByPlaceholderText('Szukaj po nazwie lub kliencie'), 'xyz')
    expect(screen.getByText('Brak realizacji spełniających warunki')).toBeInTheDocument()
  })

  test('without realizations the schedule still shows its timeline, with a short note', async () => {
    api.listOpenProductions.mockResolvedValue([])
    renderPage()
    expect(await screen.findByText('Brak otwartych realizacji')).toBeInTheDocument()
    expect(screen.getByText('obiecany koniec')).toBeInTheDocument()
  })

  test('menu and route', async () => {
    setAuth({ status: 'signedIn', email: 'admin@x.pl', rola: 'admin', theme: 'stolarz', active: true })
    render(<App router="memory" initialPath="/admin/realizacje/harmonogram" />)
    expect(await screen.findByRole('heading', { name: 'Realizacje — harmonogram' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation')
    expect(within(nav).getByRole('link', { name: 'Harmonogram' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Harmonogram' })).toHaveAttribute('href', '/admin/realizacje/harmonogram')
    expect(within(nav).getByRole('link', { name: 'Otwarte' })).not.toHaveAttribute('aria-current')
  })
})
