import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const quotesApi = vi.hoisted(() => ({
  listQuotes: vi.fn(),
  createQuote: vi.fn(),
  archiveQuote: vi.fn(),
  completeQuote: vi.fn(),
  reopenQuote: vi.fn(),
  copyQuote: vi.fn(),
  deleteQuote: vi.fn(),
}))
const refs = vi.hoisted(() => ({
  listCabinets: vi.fn(),
  listDrawers: vi.fn(),
  listAccessories: vi.fn(),
  listPlateCategories: vi.fn(),
  listWorktopCategories: vi.fn(),
}))
const clientsApi = vi.hoisted(() => ({ deleteClient: vi.fn() }))
const productionApi = vi.hoisted(() => ({ reopenProduction: vi.fn() }))
const permission = vi.hoisted(() => ({ granted: true }))
vi.mock('../../src/admin/quotes/api', () => quotesApi)
vi.mock('../../src/admin/clients/api', () => clientsApi)
vi.mock('../../src/admin/production/api', () => productionApi)
vi.mock('../../src/permissions/usePermission', () => ({ usePermission: () => permission.granted }))
vi.mock('../../src/admin/dictionary/prices', async (importOriginal) => ({ ...(await importOriginal<object>()), listPrices: vi.fn().mockResolvedValue([]) }))
vi.mock('../../src/admin/cabinets/api', () => ({ listCabinets: refs.listCabinets }))
vi.mock('../../src/admin/drawers/api', () => ({ listDrawers: refs.listDrawers }))
vi.mock('../../src/admin/accessories/api', () => ({ listAccessories: refs.listAccessories }))
vi.mock('../../src/admin/plates/api', () => ({ listPlateCategories: refs.listPlateCategories }))
vi.mock('../../src/admin/worktops/api', () => ({ listWorktopCategories: refs.listWorktopCategories }))
vi.mock('../../src/admin/offerFronts/api', () => ({ listOfferFronts: vi.fn().mockResolvedValue([]) }))
vi.mock('../../src/admin/services/api', async (importOriginal) => ({ ...(await importOriginal<object>()), listServices: vi.fn().mockResolvedValue([]) }))

const { default: QuotesListPage } = await import('../../src/admin/quotes/QuotesListPage')
const { GrantsContext } = await import('../../src/permissions/grants')

const base = {
  client_phone: '',
  client_address: '',
  plate_category_id: null,
  worktop_category_id: 'w1',
  worktop_m: 2,
  coefficient: 2,
  lower_height_mm: 720,
  upper_height_mm: 720,
  room_width_mm: 3600,
  room_length_mm: 3000,
  room_height_mm: 2600,
  price_date: '2026-10-15',
  archived_at: null,
  author: 'admin@x.pl',
  items: [],
}
const kowalski = {
  ...base,
  id: 'q1',
  name: 'Kuchnia Kowalski',
  client_name: 'Jan Kowalski',
  status: 'active',
  created_at: '2026-10-15T10:00:00Z',
  saves: [
    { saved_at: '2026-10-17T12:05:00Z', saved_by_email: 'stolarz@x.pl' },
    { saved_at: '2026-10-16T08:00:00Z', saved_by_email: 'admin@x.pl' },
  ],
}
const nowak = { ...base, id: 'q2', name: 'Kuchnia Nowak', client_name: 'Ewa Nowak', status: 'archived', created_at: '2026-10-01T10:00:00Z', archived_at: '2026-10-10T10:00:00Z' }

function Editor() {
  return <p>{`Edytor ${useParams().id}`}</p>
}

const STATE_PARAM = { active: '?stan=aktualne', completed: '?stan=ukonczone', archived: '?stan=wycofane', all: '' }

async function renderList(status: 'active' | 'completed' | 'archived' | 'all', rows: unknown[], modules: ReadonlySet<'production'> = new Set(['production']), admin = true) {
  quotesApi.listQuotes.mockResolvedValue(rows)
  render(
    <GrantsContext.Provider value={{ admin, superuser: false, email: 'admin@x.pl', keys: new Set(), modules }}>
      <MemoryRouter initialEntries={[`/admin/projekty/wszystkie${STATE_PARAM[status]}`]}>
        <Routes>
          <Route path="/admin/projekty/wszystkie" element={<QuotesListPage />} />
          <Route path="/admin/projekty/:id" element={<Editor />} />
        </Routes>
      </MemoryRouter>
    </GrantsContext.Provider>,
  )
  await screen.findByText((rows[0] as { name: string }).name)
}

const rowOf = (name: string) => screen.getByText(name).closest('tr')!

describe('QuotesListPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    permission.granted = true
    refs.listCabinets.mockResolvedValue([])
    refs.listDrawers.mockResolvedValue([])
    refs.listAccessories.mockResolvedValue([])
    refs.listPlateCategories.mockResolvedValue([])
    refs.listWorktopCategories.mockResolvedValue([{ id: 'w1', name: 'Blat', price: 250, vat_rate: 23, is_active: true }])
  })

  test('active quotes show client, who created and last saved them, cabinet count, our net cost and the client net and gross price', async () => {
    await renderList('active', [kowalski, { ...kowalski, id: 'q5', name: 'Nigdy nie zapisana', saves: [] }])
    expect(screen.getByRole('heading', { name: 'Projekty' })).toBeInTheDocument()
    expect(screen.getByLabelText('Filtruj po stanie')).toHaveValue('aktualne')
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual(['Projekt', 'Stan', 'Realizacja', 'Utworzono', 'Ostatnia zmiana', 'Szafki', 'Dla klienta', 'Nasz koszt netto', ''])
    const row = rowOf('Kuchnia Kowalski')
    expect(within(row).getByText('Jan Kowalski')).toBeInTheDocument()
    expect(within(row).getByText('15.10.2026')).toBeInTheDocument()
    expect(within(row).getByText('17.10.2026, 14:05')).toBeInTheDocument()
    expect(within(row).getByText('stolarz@x.pl')).toBeInTheDocument()
    expect(within(row).getByText('admin@x.pl')).toBeInTheDocument()
    const money = (text: string) => within(row).findByText((_, el) => el?.tagName === 'TD' && el.textContent?.replace(/\s/g, ' ') === text)
    expect(await money('Nasz koszt netto: 500,00 zł')).toBeInTheDocument()
    expect(await within(row).findByText((_, el) => el?.tagName === 'SPAN' && el.textContent?.replace(/\s/g, ' ') === 'Dla klienta: 1230,00 zł')).toBeInTheDocument()
    expect(within(row).getByText((_, el) => el?.tagName === 'SPAN' && el.textContent?.replace(/\s/g, ' ') === 'netto 1000,00 zł')).toBeInTheDocument()
    expect(within(row).getByText('stolarz@x.pl')).toHaveAttribute('title', 'stolarz@x.pl')
    expect(within(rowOf('Nigdy nie zapisana')).getByText('nie zapisano')).toBeInTheDocument()
    expect(quotesApi.listQuotes).toHaveBeenCalledWith('all')
  })

  test('each project shows when it starts and its deadline, and an active one past the deadline is flagged', async () => {
    await renderList('active', [
      { ...kowalski, start_date: '2026-11-02', due_date: '2099-12-18' },
      { ...kowalski, id: 'q6', name: 'Spóźniona', start_date: '2019-11-02', due_date: '2020-01-15' },
      { ...kowalski, id: 'q7', name: 'Bez terminu', start_date: '2026-10-15', due_date: null },
    ])
    expect(within(rowOf('Kuchnia Kowalski')).getByText('od 02.11.2026')).toBeInTheDocument()
    expect(within(rowOf('Kuchnia Kowalski')).getByText('do 18.12.2099')).toBeInTheDocument()
    expect(within(rowOf('Spóźniona')).getByText('do 15.01.2020 · po terminie')).toHaveClass('text-blad')
    expect(within(rowOf('Bez terminu')).getByText('bez terminu')).toBeInTheDocument()
  })

  test('a new quote is created by name and opened', async () => {
    quotesApi.createQuote.mockResolvedValue('q9')
    await renderList('active', [kowalski])
    await userEvent.click(screen.getByRole('button', { name: 'Nowy projekt' }))
    await userEvent.click(screen.getByRole('button', { name: 'Utwórz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Podaj nazwę projektu')
    await userEvent.type(screen.getByLabelText('Nazwa projektu'), 'Kuchnia Zielińscy')
    await userEvent.click(screen.getByRole('button', { name: 'Utwórz' }))
    expect(quotesApi.createQuote).toHaveBeenCalledWith('Kuchnia Zielińscy')
    expect(await screen.findByText('Edytor q9')).toBeInTheDocument()
  })

  test('withdrawing and deleting need the typed word', async () => {
    quotesApi.archiveQuote.mockResolvedValue(undefined)
    quotesApi.deleteQuote.mockResolvedValue(undefined)
    await renderList('active', [kowalski, { ...kowalski, id: 'q3', name: 'Łazienka' }])
    expect(within(rowOf('Kuchnia Kowalski')).queryByRole('button', { name: 'Wycofaj' })).toBeNull()
    await userEvent.click(within(rowOf('Kuchnia Kowalski')).getByRole('button', { name: 'Więcej' }))
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Kopiuj', 'Oznacz jako gotowy do realizacji', 'Wycofaj', 'Usuń'])
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    await userEvent.click(within(rowOf('Kuchnia Kowalski')).getByRole('button', { name: 'Więcej' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Wycofaj' }))
    let dialog = screen.getByRole('dialog', { name: 'Wycofać projekt?' })
    expect(within(dialog).getByRole('button', { name: 'Wycofaj' })).toBeDisabled()
    await userEvent.type(within(dialog).getByRole('textbox'), 'Wycofaj')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Wycofaj' }))
    expect(quotesApi.archiveQuote).toHaveBeenCalledWith('q1')
    expect(screen.queryByText('Kuchnia Kowalski')).toBeNull()
    await userEvent.click(within(rowOf('Łazienka')).getByRole('button', { name: 'Więcej' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Usuń' }))
    dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Przenieść do kosza?')
    expect(dialog).toHaveTextContent('Pozycję można przywrócić w koszu.')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Usuń')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    expect(quotesApi.deleteQuote).toHaveBeenCalledWith('q3')
  })

  test('deleting the last project of a client can delete the client too, only when asked', async () => {
    const calls: string[] = []
    quotesApi.deleteQuote.mockImplementation(async (id: string) => void calls.push(`quote ${id}`))
    clientsApi.deleteClient.mockImplementation(async (id: string) => void calls.push(`client ${id}`))
    await renderList('active', [
      { ...kowalski, client_id: 'c1' },
      { ...kowalski, id: 'q3', name: 'Łazienka', client_id: 'c1' },
      { ...kowalski, id: 'q4', name: 'Salon', client_id: 'c2' },
      { ...kowalski, id: 'q5', name: 'Garaż', client_id: 'c3' },
      { ...kowalski, id: 'q6', name: 'Bez klienta', client_id: null },
    ])
    const openDelete = async (name: string) => {
      await userEvent.click(within(rowOf(name)).getByRole('button', { name: 'Więcej' }))
      await userEvent.click(screen.getByRole('menuitem', { name: 'Usuń' }))
      return screen.getByRole('dialog')
    }
    const confirm = async (dialog: HTMLElement) => {
      await userEvent.type(within(dialog).getByRole('textbox'), 'Usuń')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    }

    let dialog = await openDelete('Salon')
    const box = within(dialog).getByRole('checkbox', { name: 'Usuń też klienta' })
    expect(box).toBeEnabled()
    expect(box).not.toBeChecked()
    await confirm(dialog)
    expect(quotesApi.deleteQuote).toHaveBeenCalledWith('q4')
    expect(clientsApi.deleteClient).not.toHaveBeenCalled()
    expect(screen.queryByText('Salon')).toBeNull()

    dialog = await openDelete('Garaż')
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Usuń też klienta' }))
    await confirm(dialog)
    expect(calls).toEqual(['quote q4', 'quote q5', 'client c3'])
    expect(screen.queryByText('Garaż')).toBeNull()

    dialog = await openDelete('Łazienka')
    expect(within(dialog).getByRole('checkbox', { name: 'Usuń też klienta' })).toBeDisabled()
    expect(within(dialog).getByText('klient ma inne projekty')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }))

    dialog = await openDelete('Bez klienta')
    expect(within(dialog).queryByRole('checkbox')).toBeNull()
  })

  test('withdrawn projects can only be viewed or copied, and the copy opens', async () => {
    quotesApi.copyQuote.mockResolvedValue('q10')
    await renderList('archived', [nowak])
    expect(screen.getByLabelText('Filtruj po stanie')).toHaveValue('wycofane')
    const row = rowOf('Kuchnia Nowak')
    expect(within(row).getByText('10.10.2026')).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: 'Wycofaj' })).toBeNull()
    expect(within(row).getByRole('link', { name: 'Podgląd' })).toHaveAttribute('href', '/admin/projekty/q2')
    await userEvent.click(within(row).getByRole('button', { name: 'Więcej' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Kopiuj' }))
    expect(quotesApi.copyQuote).toHaveBeenCalledWith('q2')
    expect(await screen.findByText('Edytor q10')).toBeInTheDocument()
  })

  test('a withdrawn project can be moved to the trash from its row', async () => {
    await renderList('archived', [nowak])
    const row = rowOf('Kuchnia Nowak')
    await userEvent.click(within(row).getByRole('button', { name: 'Więcej' }))
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Kopiuj', 'Usuń'])
    await userEvent.click(screen.getByRole('menuitem', { name: 'Usuń' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Przenieść do kosza?')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Usuń')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    expect(quotesApi.deleteQuote).toHaveBeenCalledWith('q2')
  })

  test('an active quote can be copied into a new one, which opens', async () => {
    quotesApi.copyQuote.mockResolvedValue('q11')
    await renderList('active', [kowalski])
    const row = rowOf('Kuchnia Kowalski')
    expect(within(row).getByRole('link', { name: 'Otwórz' })).toBeInTheDocument()
    await userEvent.click(within(row).getByRole('button', { name: 'Więcej' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Kopiuj' }))
    expect(quotesApi.copyQuote).toHaveBeenCalledWith('q1')
    expect(await screen.findByText('Edytor q11')).toBeInTheDocument()
  })

  test('copy and new-project buttons are hidden without the permissions to copy and to create projects', async () => {
    permission.granted = false
    await renderList('archived', [nowak])
    expect(within(rowOf('Kuchnia Nowak')).getByRole('link', { name: 'Podgląd' })).toBeInTheDocument()
    await userEvent.click(within(rowOf('Kuchnia Nowak')).getByRole('button', { name: 'Więcej' }))
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Usuń'])
    expect(screen.queryByRole('button', { name: 'Nowy projekt' })).toBeNull()
  })

  test('the client price in the list is after the discount', async () => {
    await renderList('active', [{ ...kowalski, discount_pct: 10 }])
    const row = rowOf('Kuchnia Kowalski')
    expect(await within(row).findByText((_, el) => el?.tagName === 'SPAN' && el.textContent?.replace(/\s/g, ' ') === 'Dla klienta: 1107,00 zł')).toBeInTheDocument()
    expect(within(row).getByText((_, el) => el?.tagName === 'SPAN' && el.textContent?.replace(/\s/g, ' ') === 'netto 900,00 zł')).toBeInTheDocument()
    expect(within(row).getByText('rabat 10%')).toBeInTheDocument()
  })

  test('an active project is marked as completed and a completed one can be reopened; completed projects stay editable', async () => {
    quotesApi.completeQuote.mockResolvedValue(undefined)
    quotesApi.reopenQuote.mockResolvedValue(undefined)
    await renderList('active', [kowalski, { ...kowalski, id: 'q3', name: 'Łazienka' }])
    await userEvent.click(within(rowOf('Kuchnia Kowalski')).getByRole('button', { name: 'Więcej' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Oznacz jako gotowy do realizacji' }))
    expect(quotesApi.completeQuote).toHaveBeenCalledWith('q1')
    expect(screen.queryByText('Kuchnia Kowalski')).toBeNull()
    cleanup()
    await renderList('completed', [{ ...kowalski, status: 'completed', completed_at: '2026-10-20T10:00:00Z', due_date: '2020-01-01' }])
    expect(screen.getByLabelText('Filtruj po stanie')).toHaveValue('ukonczone')
    const row = rowOf('Kuchnia Kowalski')
    expect(within(row).queryByText(/po terminie/)).toBeNull()
    expect(within(row).getByRole('link', { name: 'Otwórz' })).toBeInTheDocument()
    await userEvent.click(within(row).getByRole('button', { name: 'Więcej' }))
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Rozpocznij realizację', 'Przywróć do aktualnych', 'Kopiuj', 'Wycofaj', 'Usuń'])
    expect(screen.getByRole('menuitem', { name: 'Rozpocznij realizację' })).toHaveAttribute('href', '/admin/projekty/q1?start=1')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Przywróć do aktualnych' }))
    expect(quotesApi.reopenQuote).toHaveBeenCalledWith('q1')
  })

  test('all projects are listed together with their state, filtered by state and searched by name or client', async () => {
    quotesApi.completeQuote.mockResolvedValue(undefined)
    await renderList('all', [kowalski, { ...kowalski, id: 'q4', name: 'Salon', client_name: 'Anna Zięba', status: 'completed' }, nowak])
    expect(quotesApi.listQuotes).toHaveBeenCalledWith('all')
    expect(screen.getByLabelText('Filtruj po stanie')).toHaveValue('')
    await userEvent.selectOptions(screen.getByLabelText('Filtruj po stanie'), 'Gotowe do realizacji')
    expect(screen.queryByText('Kuchnia Kowalski')).toBeNull()
    expect(screen.getByText('Salon')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Filtruj po stanie'), 'Wszystkie stany')
    expect(within(rowOf('Kuchnia Kowalski')).getByText('Aktualny')).toBeInTheDocument()
    expect(within(rowOf('Salon')).getByText('Gotowy do realizacji')).toBeInTheDocument()
    expect(within(rowOf('Kuchnia Nowak')).getByText('Wycofany')).toBeInTheDocument()
    await userEvent.type(screen.getByPlaceholderText('Szukaj po nazwie lub kliencie'), 'zięba')
    expect(screen.queryByText('Kuchnia Kowalski')).toBeNull()
    expect(screen.getByText('Salon')).toBeInTheDocument()
    await userEvent.clear(screen.getByPlaceholderText('Szukaj po nazwie lub kliencie'))
    await userEvent.click(within(rowOf('Kuchnia Kowalski')).getByRole('button', { name: 'Więcej' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Oznacz jako gotowy do realizacji' }))
    expect(within(rowOf('Kuchnia Kowalski')).getByText('Gotowy do realizacji')).toBeInTheDocument()
  })

  test('projects in production and produced ones have their own labels, filters and menu entries', async () => {
    await renderList('all', [
      { ...kowalski, status: 'in_production', production_started_at: '2026-10-20T10:00:00Z' },
      { ...kowalski, id: 'q3', name: 'Łazienka', status: 'produced', production_started_at: '2026-10-01T10:00:00Z', produced_at: '2026-10-18T10:00:00Z' },
      { ...kowalski, id: 'q4', name: 'Salon', status: 'completed' },
    ])
    expect(within(rowOf('Kuchnia Kowalski')).getByText('W realizacji')).toBeInTheDocument()
    expect(within(rowOf('Łazienka')).getByText('Zrealizowany')).toBeInTheDocument()
    const filter = screen.getByLabelText('Filtruj po stanie')
    expect(within(filter).getAllByRole('option').map((o) => o.textContent)).toEqual(['Wszystkie stany', 'Aktualne', 'Gotowe do realizacji', 'W realizacji', 'Zrealizowane', 'Wycofane'])
    for (const [name, id] of [['Kuchnia Kowalski', 'q1'], ['Łazienka', 'q3']]) {
      await userEvent.click(within(rowOf(name)).getByRole('button', { name: 'Więcej' }))
      expect(screen.getByRole('menuitem', { name: 'Otwórz realizację' })).toHaveAttribute('href', `/admin/realizacje/${id}`)
      expect(screen.queryByRole('menuitem', { name: 'Usuń' })).toBeNull()
      await userEvent.keyboard('{Escape}')
    }
    await userEvent.click(within(rowOf('Salon')).getByRole('button', { name: 'Więcej' }))
    expect(screen.getByRole('menuitem', { name: 'Rozpocznij realizację' })).toHaveAttribute('href', '/admin/projekty/q4?start=1')
    await userEvent.keyboard('{Escape}')
    await userEvent.selectOptions(filter, 'W realizacji')
    expect(screen.getByText('Kuchnia Kowalski')).toBeInTheDocument()
    expect(screen.queryByText('Łazienka')).toBeNull()
    await userEvent.selectOptions(filter, 'Zrealizowane')
    expect(screen.getByText('Łazienka')).toBeInTheDocument()
    expect(screen.queryByText('Kuchnia Kowalski')).toBeNull()
    cleanup()
    await renderList('all', [
      { ...kowalski, status: 'in_production', production_started_at: '2026-10-20T10:00:00Z' },
      { ...kowalski, id: 'q4', name: 'Salon', status: 'completed' },
    ], new Set())
    expect(within(rowOf('Kuchnia Kowalski')).getByText('W realizacji')).toBeInTheDocument()
    await userEvent.click(within(rowOf('Kuchnia Kowalski')).getByRole('button', { name: 'Więcej' }))
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Kopiuj', 'Wycofaj'])
    await userEvent.keyboard('{Escape}')
    await userEvent.click(within(rowOf('Salon')).getByRole('button', { name: 'Więcej' }))
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Przywróć do aktualnych', 'Kopiuj', 'Wycofaj', 'Usuń'])
  })

  test('the active projects entry lists only active projects, without the state filter', async () => {
    quotesApi.listQuotes.mockResolvedValue([
      kowalski,
      nowak,
      { ...kowalski, id: 'q4', name: 'Salon', status: 'completed' },
      { ...kowalski, id: 'q5', name: 'Garaż', status: 'in_production' },
      { ...kowalski, id: 'q6', name: 'Łazienka', status: 'produced' },
    ])
    render(
      <MemoryRouter initialEntries={['/admin/projekty/aktualne']}>
        <Routes>
          <Route path="/admin/projekty/aktualne" element={<QuotesListPage onlyActive />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Kuchnia Kowalski')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Projekty w realizacji' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Filtruj po stanie')).toBeNull()
    expect(screen.getByText('Salon')).toBeInTheDocument()
    expect(screen.getByText('Garaż')).toBeInTheDocument()
    expect(screen.queryByText('Kuchnia Nowak')).toBeNull()
    expect(screen.queryByText('Łazienka')).toBeNull()
  })
  test('an admin can reopen a produced project from its row menu', async () => {
    productionApi.reopenProduction.mockResolvedValue(undefined)
    const rows = [
      { ...kowalski, status: 'in_production', production_started_at: '2026-10-20T10:00:00Z' },
      { ...kowalski, id: 'q3', name: 'Łazienka', status: 'produced', production_started_at: '2026-10-01T10:00:00Z', produced_at: '2026-10-18T10:00:00Z' },
    ]
    await renderList('all', rows, new Set(['production']), false)
    await userEvent.click(within(rowOf('Łazienka')).getByRole('button', { name: 'Więcej' }))
    expect(screen.queryByRole('menuitem', { name: 'Przywróć do realizacji' })).toBeNull()
    cleanup()

    await renderList('all', rows, new Set())
    await userEvent.click(within(rowOf('Łazienka')).getByRole('button', { name: 'Więcej' }))
    expect(screen.queryByRole('menuitem', { name: 'Przywróć do realizacji' })).toBeNull()
    cleanup()

    await renderList('all', rows)
    await userEvent.click(within(rowOf('Kuchnia Kowalski')).getByRole('button', { name: 'Więcej' }))
    expect(screen.queryByRole('menuitem', { name: 'Przywróć do realizacji' })).toBeNull()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(within(rowOf('Łazienka')).getByRole('button', { name: 'Więcej' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Przywróć do realizacji' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Przywrócić realizację?')).toBeInTheDocument()
    expect(within(dialog).getByText(/Aby przywrócić „Łazienka” do realizacji, wpisz/)).toBeInTheDocument()
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Wpisz Przywróć' }), 'Przywróć')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Przywróć' }))
    expect(productionApi.reopenProduction).toHaveBeenCalledWith('q3')
    expect(await within(rowOf('Łazienka')).findByText('W realizacji')).toBeInTheDocument()
  })
})
