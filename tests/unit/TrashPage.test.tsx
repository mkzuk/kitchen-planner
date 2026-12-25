import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({ listTrash: vi.fn(), restoreFromTrash: vi.fn(), purgeFromTrash: vi.fn(), purgeCandidates: vi.fn() }))
vi.mock('../../src/admin/trash/api', () => api)
const users = vi.hoisted(() => ({ restoreAccount: vi.fn(), purgeAccount: vi.fn() }))
vi.mock('../../src/admin/users/api', () => users)

const { default: TrashPage } = await import('../../src/admin/trash/TrashPage')

const quote = { kind: 'quote', id: 'q1', name: 'Kuchnia Nowak', detail: 'Jan Nowak', status: 'archived', deleted_at: '2026-10-19T10:00:00Z', deleted_by_email: 'a@x.pl' }
const accessory = { kind: 'accessory', id: 'a1', name: 'Zawias', detail: '', status: '', deleted_at: '2026-10-18T10:00:00Z', deleted_by_email: 'b@x.pl' }

const findRow = async (text: string) => {
  const table = await screen.findByRole('table')
  return within(table).getAllByRole('row').find((r) => r.textContent?.includes(text))!
}

beforeEach(() => {
  vi.resetAllMocks()
  api.listTrash.mockResolvedValue([quote, accessory])
})

describe('TrashPage', () => {
  test('lists trashed items newest first and filters by kind and name', async () => {
    render(<TrashPage />)
    const table = await screen.findByRole('table')
    const names = within(table).getAllByRole('row').slice(1).map((r) => r.textContent ?? '')
    expect(names[0]).toContain('Kuchnia Nowak · Jan Nowak')
    expect(names[0]).toContain('Wycofany')
    expect(names[0]).toContain('19.10.2026 · a@x.pl')
    expect(names[1]).toContain('Zawias')
    await userEvent.selectOptions(screen.getByRole('combobox'), 'Akcesorium')
    expect(screen.queryByText(/Kuchnia Nowak/)).not.toBeInTheDocument()
    expect(screen.getByText('Zawias')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole('combobox'), 'Wszystkie rodzaje')
    await userEvent.type(screen.getByPlaceholderText('Szukaj po nazwie'), 'now')
    expect(screen.queryByText('Zawias')).not.toBeInTheDocument()
    expect(screen.getByText(/Kuchnia Nowak/)).toBeInTheDocument()
  })

  test('accounts show their role and are restored and purged through the users api', async () => {
    const account = { kind: 'profile', id: 'u1', name: 'a@x.pl', detail: 'stolarz', status: '', deleted_at: '2026-10-17T10:00:00Z', deleted_by_email: 'b@x.pl' }
    api.listTrash.mockResolvedValue([account])
    users.restoreAccount.mockResolvedValue({ ok: true })
    users.purgeAccount.mockResolvedValue({ ok: true })
    render(<TrashPage />)
    const row = await findRow('a@x.pl · Stolarz')
    expect(row).toHaveTextContent('Konto')
    await userEvent.click(within(row).getByRole('button', { name: 'Przywróć' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Przywrócono konto „a@x.pl”')
    expect(users.restoreAccount).toHaveBeenCalledWith('u1')
    expect(api.restoreFromTrash).not.toHaveBeenCalled()
    expect(screen.queryByText(/Stolarz/)).not.toBeInTheDocument()
    api.listTrash.mockResolvedValue([{ ...account, id: 'u2', detail: 'admin' }])
    render(<TrashPage />)
    const other = await findRow('a@x.pl · Manager')
    await userEvent.click(within(other).getByRole('button', { name: 'Usuń trwale' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Usuń')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    expect(users.purgeAccount).toHaveBeenCalledWith('u2')
    expect(api.purgeFromTrash).not.toHaveBeenCalled()
    expect(api.purgeCandidates).not.toHaveBeenCalled()
  })

  test('restore removes the row and reports what came back', async () => {
    api.restoreFromTrash.mockResolvedValue([{ kind: 'quote', id: 'q1', name: 'Kuchnia Nowak' }, { kind: 'client', id: 'k1', name: 'Jan Nowak' }])
    render(<TrashPage />)
    await screen.findByText(/Kuchnia Nowak/)
    await userEvent.click(screen.getAllByRole('button', { name: 'Przywróć' })[0])
    expect(await screen.findByRole('status')).toHaveTextContent('Przywrócono projekt „Kuchnia Nowak” oraz: klient „Jan Nowak”')
    expect(api.restoreFromTrash).toHaveBeenCalledWith('quote', 'q1')
    expect(screen.queryByText(/Kuchnia Nowak ·/)).not.toBeInTheDocument()
    expect(screen.getByText('Zawias')).toBeInTheDocument()
  })

  test('restore hides only the rows that came back, even when names repeat', async () => {
    const client = (id: string) => ({ kind: 'client', id, name: 'Jan Nowak', detail: '', status: '', deleted_at: '2026-10-18T10:00:00Z', deleted_by_email: 'a@x.pl' })
    api.listTrash.mockResolvedValue([quote, client('k1'), client('k2')])
    api.restoreFromTrash.mockResolvedValue([{ kind: 'quote', id: 'q1', name: 'Kuchnia Nowak' }, { kind: 'client', id: 'k1', name: 'Jan Nowak' }])
    render(<TrashPage />)
    await screen.findByText(/Kuchnia Nowak/)
    await userEvent.click(screen.getAllByRole('button', { name: 'Przywróć' })[0])
    await screen.findByRole('status')
    expect(screen.getAllByText('Jan Nowak')).toHaveLength(1)
  })

  test('the deletion date is the local day', async () => {
    api.listTrash.mockResolvedValue([{ ...accessory, deleted_at: '2026-10-20T22:30:00Z' }])
    render(<TrashPage />)
    expect(await screen.findByText(/21\.10\.2026 · b@x\.pl/)).toBeInTheDocument()
  })

  test('purge asks for the word and, for a project, offers its unique dependencies', async () => {
    api.purgeCandidates.mockResolvedValue([{ kind: 'accessory', id: 'a1', name: 'Zawias' }, { kind: 'cabinet', id: 'c1', name: 'Dolna' }])
    api.purgeFromTrash.mockResolvedValue([{ kind: 'quote', id: 'q1', name: 'Kuchnia Nowak' }, { kind: 'accessory', id: 'a1', name: 'Zawias' }])
    render(<TrashPage />)
    await screen.findByText(/Kuchnia Nowak/)
    await userEvent.click(screen.getAllByRole('button', { name: 'Usuń trwale' })[0])
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Usunąć trwale?')).toBeInTheDocument()
    expect(within(dialog).getByText(/Aby usunąć trwale „Kuchnia Nowak”, wpisz/)).toBeInTheDocument()
    const box = within(dialog).getByLabelText('Usuń trwale też pozycje z kosza, których używa tylko ten projekt (2)')
    await userEvent.click(box)
    await userEvent.type(within(dialog).getByLabelText('Wpisz Usuń'), 'Usuń')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    expect(api.purgeFromTrash).toHaveBeenCalledWith('quote', 'q1', true)
    await vi.waitFor(() => expect(screen.queryByText('Zawias')).not.toBeInTheDocument())
    expect(screen.getByText('Kosz jest pusty')).toBeInTheDocument()
  })

  test('only what the purge deleted leaves the list', async () => {
    api.purgeCandidates.mockResolvedValue([{ kind: 'accessory', id: 'a1', name: 'Zawias' }])
    api.purgeFromTrash.mockResolvedValue([{ kind: 'quote', id: 'q1', name: 'Kuchnia Nowak' }])
    render(<TrashPage />)
    await screen.findByText(/Kuchnia Nowak/)
    await userEvent.click(screen.getAllByRole('button', { name: 'Usuń trwale' })[0])
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByLabelText(/Usuń trwale też pozycje z kosza/))
    await userEvent.type(within(dialog).getByLabelText('Wpisz Usuń'), 'Usuń')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    await vi.waitFor(() => expect(screen.queryByText(/Kuchnia Nowak/)).not.toBeInTheDocument())
    expect(screen.getByText('Zawias')).toBeInTheDocument()
  })

  test('a second click while candidates load opens one dialog', async () => {
    let resolve: (v: unknown) => void = () => {}
    api.purgeCandidates.mockReturnValue(new Promise((r) => (resolve = r)))
    render(<TrashPage />)
    await screen.findByText(/Kuchnia Nowak/)
    const button = screen.getAllByRole('button', { name: 'Usuń trwale' })[0]
    await userEvent.click(button)
    await userEvent.click(button)
    expect(api.purgeCandidates).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()
    resolve([])
    expect(await screen.findAllByRole('dialog')).toHaveLength(1)
  })

  test('a blocked purge shows the database message', async () => {
    api.purgeFromTrash.mockRejectedValue(new Error('Używa tego usunięty projekt „X”'))
    render(<TrashPage />)
    await screen.findByText('Zawias')
    await userEvent.click(screen.getAllByRole('button', { name: 'Usuń trwale' })[1])
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Wpisz Usuń'), 'Usuń')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Używa tego usunięty projekt „X”')
    expect(screen.getByText('Zawias')).toBeInTheDocument()
  })

  test('empty states', async () => {
    api.listTrash.mockResolvedValue([])
    const view = render(<TrashPage />)
    expect(await screen.findByText('Kosz jest pusty')).toBeInTheDocument()
    view.unmount()
    api.listTrash.mockResolvedValue([accessory])
    render(<TrashPage />)
    await screen.findByText('Zawias')
    await userEvent.type(screen.getByPlaceholderText('Szukaj po nazwie'), 'zzz')
    expect(screen.getByText('Brak pozycji spełniających warunki')).toBeInTheDocument()
  })
})
