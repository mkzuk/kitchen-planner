import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({ listClients: vi.fn(), createClient: vi.fn(), updateClient: vi.fn(), deleteClient: vi.fn() }))
const quotesApi = vi.hoisted(() => ({ listQuotesOfClient: vi.fn() }))
vi.mock('../../src/admin/clients/api', () => api)
vi.mock('../../src/admin/quotes/api', () => quotesApi)

const { default: ClientsPage } = await import('../../src/admin/clients/ClientsPage')

const kowalski = { id: 'k1', name: 'Jan Kowalski', phone: '600 100 200', email: 'jan@example.com', address: 'ul. Długa 1\n05-600 Grójec' }
const nowak = { id: 'k2', name: 'Ewa Nowak', phone: '500 200 300', email: '', address: 'Warka' }
const project = (id: string, name: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, name, status, client_id: 'k1', created_at: '2026-10-15T10:00:00Z', archived_at: null, completed_at: null, start_date: '2026-10-15', due_date: null, ...extra,
})

function Editor() {
  return <p>{`Projekt ${useParams().id}`}</p>
}

async function renderPage() {
  render(
    <MemoryRouter initialEntries={['/admin/klienci']}>
      <Routes>
        <Route path="/admin/klienci" element={<ClientsPage />} />
        <Route path="/admin/projekty/:id" element={<Editor />} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByText('Jan Kowalski')
}
const rows = () => within(screen.getByRole('table', { name: 'Klienci' })).getAllByRole('row').slice(1)

describe('ClientsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.listClients.mockResolvedValue([kowalski, nowak])
    quotesApi.listQuotesOfClient.mockImplementation(async (id: string) =>
      id === 'k1'
        ? [
            project('q1', 'Kuchnia Kowalski', 'active', { due_date: '2026-12-18' }),
            project('q2', 'Łazienka', 'completed', { completed_at: '2026-10-20T10:00:00Z' }),
            project('q3', 'Stara kuchnia', 'archived', { archived_at: '2026-10-10T10:00:00Z' }),
          ]
        : [],
    )
  })

  test('clients are listed by name and searched by name, phone, e-mail or address', async () => {
    await renderPage()
    expect(screen.getByRole('heading', { name: 'Klienci' })).toBeInTheDocument()
    expect(rows().map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['Ewa Nowak', 'Jan Kowalski'])
    const search = screen.getByPlaceholderText('Szukaj po nazwie, telefonie, e-mailu lub adresie')
    await userEvent.type(search, 'grójec')
    expect(rows().map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['Jan Kowalski'])
    await userEvent.clear(search)
    await userEvent.type(search, '500 200')
    expect(rows().map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['Ewa Nowak'])
  })

  test('choosing a client shows below the list all of their projects, and a project opens on click', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Jan Kowalski' }))
    expect(quotesApi.listQuotesOfClient).toHaveBeenCalledWith('k1')
    const details = screen.getByRole('region', { name: 'Klient: Jan Kowalski' })
    expect(within(details).getByText('jan@example.com')).toBeInTheDocument()
    const projects = await within(details).findByRole('table', { name: 'Projekty klienta' })
    expect(within(projects).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').slice(0, 2).map((c) => c.textContent))).toEqual([
      ['Kuchnia Kowalski', 'Aktualny'],
      ['Łazienka', 'Gotowy do realizacji'],
      ['Stara kuchnia', 'Wycofany'],
    ])
    await userEvent.click(within(projects).getByRole('link', { name: 'Łazienka' }))
    expect(await screen.findByText('Projekt q2')).toBeInTheDocument()
  })

  test('a client is added and edited; only a client without projects can be deleted, with the typed word', async () => {
    api.createClient.mockResolvedValue({ id: 'k3', name: 'Adam Zięba', phone: '', email: 'adam@example.com', address: '' })
    api.updateClient.mockResolvedValue({ ...kowalski, phone: '600 999 999' })
    api.deleteClient.mockResolvedValue(undefined)
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj klienta' }))
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Podaj nazwę klienta')
    await userEvent.type(screen.getByLabelText('Nazwa'), 'Adam Zięba')
    await userEvent.type(screen.getByLabelText('E-mail'), 'adam@')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Podaj poprawny adres e-mail')
    await userEvent.type(screen.getByLabelText('E-mail'), 'example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(api.createClient).toHaveBeenCalledWith({ name: 'Adam Zięba', phone: '', email: 'adam@example.com', address: '' })
    expect(await screen.findByRole('button', { name: 'Adam Zięba' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Jan Kowalski' }))
    const details = screen.getByRole('region', { name: 'Klient: Jan Kowalski' })
    await userEvent.click(within(details).getByRole('button', { name: 'Edytuj' }))
    await userEvent.clear(within(details).getByLabelText('Telefon'))
    await userEvent.type(within(details).getByLabelText('Telefon'), '600 999 999')
    await userEvent.click(within(details).getByRole('button', { name: 'Zapisz' }))
    expect(api.updateClient).toHaveBeenCalledWith('k1', { name: 'Jan Kowalski', phone: '600 999 999', email: 'jan@example.com', address: 'ul. Długa 1\n05-600 Grójec' })
    expect(await within(details).findByText('600 999 999')).toBeInTheDocument()

    await within(details).findByRole('table', { name: 'Projekty klienta' })
    expect(within(details).getByRole('button', { name: 'Usuń' })).toBeDisabled()
    expect(within(details).getByText('Klienta z projektami nie można usunąć — najpierw usuń jego projekty.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Ewa Nowak' }))
    const lonely = screen.getByRole('region', { name: 'Klient: Ewa Nowak' })
    expect(await within(lonely).findByText('Ten klient nie ma jeszcze projektów.')).toBeInTheDocument()
    await userEvent.click(within(lonely).getByRole('button', { name: 'Usuń' }))
    const dialog = screen.getByRole('dialog')
    expect(screen.getByRole('dialog')).toHaveTextContent('Przenieść do kosza?')
    expect(screen.getByRole('dialog')).toHaveTextContent('Pozycję można przywrócić w koszu.')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Usuń')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    expect(api.deleteClient).toHaveBeenCalledWith('k2')
    expect(screen.queryByRole('button', { name: 'Ewa Nowak' })).toBeNull()
  })
})
