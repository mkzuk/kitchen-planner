import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({ listBackups: vi.fn(), createBackup: vi.fn(), downloadBackup: vi.fn(), deleteBackup: vi.fn() }))
vi.mock('../../src/admin/backups/api', () => api)
const saver = vi.hoisted(() => ({ saveFromUrl: vi.fn() }))
vi.mock('../../src/admin/backups/saveFromUrl', () => saver)

const { default: BackupsPage } = await import('../../src/admin/backups/BackupsPage')

const older = { id: 'b1', created_at: '2026-10-19T10:00:00Z', created_by_email: 'a@x.pl', size_bytes: 2048, migration: 'm1' }
const newer = { id: 'b2', created_at: '2026-10-20T10:30:00Z', created_by_email: 'b@x.pl', size_bytes: 3 * 1024 * 1024 + 512 * 1024, migration: 'm1' }
const created = { id: 'b3', created_at: '2026-10-21T08:15:00Z', created_by_email: 'a@x.pl', size_bytes: 1536, migration: 'm1' }

const rows = async () => {
  const table = await screen.findByRole('table')
  return within(table).getAllByRole('row').slice(1)
}

beforeEach(() => {
  vi.resetAllMocks()
  api.listBackups.mockResolvedValue([newer, older])
})

describe('BackupsPage', () => {
  test('lists backups with the date in Warsaw time, the author and the size', async () => {
    render(<BackupsPage />)
    expect(screen.getByRole('heading', { name: 'Kopia zapasowa' })).toBeInTheDocument()
    expect(screen.getByText('Kopia zawiera wszystkie dane aplikacji bez haseł kont. Przechowujemy 30 ostatnich kopii.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Utwórz kopię' })).toBeInTheDocument()
    const [first, second] = await rows()
    expect(first).toHaveTextContent('20.10.2026, 12:30')
    expect(first).toHaveTextContent('b@x.pl')
    expect(first).toHaveTextContent('3,5 MB')
    expect(second).toHaveTextContent('19.10.2026, 12:00')
    expect(second).toHaveTextContent('2 KB')
    for (const name of ['Data', 'Utworzył', 'Rozmiar']) expect(screen.getByRole('columnheader', { name })).toBeInTheDocument()
  })

  test('creating a backup puts the new row on top and downloads the file', async () => {
    api.createBackup.mockResolvedValue({ backup: created, url: 'https://x/kopia' })
    render(<BackupsPage />)
    await rows()
    await userEvent.click(screen.getByRole('button', { name: 'Utwórz kopię' }))
    expect(api.createBackup).toHaveBeenCalled()
    expect(saver.saveFromUrl).toHaveBeenCalledWith('https://x/kopia')
    const all = await rows()
    expect(all).toHaveLength(3)
    expect(all[0]).toHaveTextContent('21.10.2026, 10:15')
  })

  test('the create button is busy while the backup runs', async () => {
    let finish: (v: unknown) => void = () => {}
    api.createBackup.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    render(<BackupsPage />)
    await rows()
    await userEvent.click(screen.getByRole('button', { name: 'Utwórz kopię' }))
    expect(screen.getByRole('button', { name: /Tworzenie/ })).toBeDisabled()
    finish({ backup: created, url: 'u' })
    expect(await screen.findByRole('button', { name: 'Utwórz kopię' })).toBeEnabled()
  })

  test('downloads an existing backup', async () => {
    api.downloadBackup.mockResolvedValue('https://x/stara')
    render(<BackupsPage />)
    const [, second] = await rows()
    await userEvent.click(within(second).getByRole('button', { name: 'Pobierz' }))
    expect(api.downloadBackup).toHaveBeenCalledWith('b1')
    expect(saver.saveFromUrl).toHaveBeenCalledWith('https://x/stara')
  })

  test('deleting needs the typed word and then removes the row', async () => {
    api.deleteBackup.mockResolvedValue(undefined)
    render(<BackupsPage />)
    const [first] = await rows()
    await userEvent.click(within(first).getByRole('button', { name: 'Usuń' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Tej operacji nie można cofnąć.')).toBeInTheDocument()
    const confirm = within(dialog).getAllByRole('button', { name: 'Usuń' }).at(-1)!
    expect(confirm).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText('Wpisz Usuń'), 'Usuń')
    await userEvent.click(confirm)
    expect(api.deleteBackup).toHaveBeenCalledWith('b2')
    expect(await rows()).toHaveLength(1)
    expect(screen.queryByText('b@x.pl')).toBeNull()
  })

  test('shows the empty state', async () => {
    api.listBackups.mockResolvedValue([])
    render(<BackupsPage />)
    expect(await screen.findByText('Brak kopii zapasowych.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })

  test('failures are shown in an alert', async () => {
    api.listBackups.mockRejectedValue(new Error('Brak uprawnień do kopii zapasowych.'))
    const view = render(<BackupsPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Brak uprawnień do kopii zapasowych.')
    view.unmount()
    api.listBackups.mockResolvedValue([older])
    api.createBackup.mockRejectedValue(new Error('Nie udało się wykonać operacji. Spróbuj ponownie.'))
    render(<BackupsPage />)
    await rows()
    await userEvent.click(screen.getByRole('button', { name: 'Utwórz kopię' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się wykonać operacji. Spróbuj ponownie.')
    expect(screen.getByRole('button', { name: 'Utwórz kopię' })).toBeEnabled()
  })
})
