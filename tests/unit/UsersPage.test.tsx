import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({
  listAccounts: vi.fn(),
  createAccount: vi.fn(),
  setAccountActive: vi.fn(),
  setAccountPassword: vi.fn(),
  deleteAccount: vi.fn(),
  setAccountSuperuser: vi.fn(),
}))
vi.mock('../../src/admin/users/api', () => api)
const permissionsApi = vi.hoisted(() => ({
  getRoleDefaults: vi.fn(),
  getOverrides: vi.fn(),
  setOverride: vi.fn(),
  listOverrideCounts: vi.fn(),
}))
vi.mock('../../src/admin/settings/permissionsApi', () => permissionsApi)
vi.mock('../../src/auth/AuthProvider', () => ({
  useAuth: () => ({ state: { status: 'signedIn', email: 'ja@x.pl', rola: 'admin', theme: 'stolarz', active: true } }),
}))

import { PERMISSIONS } from '../../src/permissions/catalog'
import { APP_MODULES } from '../../src/admin/menu'
import { GrantsContext } from '../../src/permissions/grants'
const { default: UsersPage } = await import('../../src/admin/users/UsersPage')

const me = { id: 'u0', email: 'ja@x.pl', is_active: true, created_at: '2026-10-16T10:00:00Z' }
const anna = { id: 'u1', email: 'anna@x.pl', is_active: true, created_at: '2026-10-15T10:00:00Z' }
const old = { id: 'u2', email: 'stary@x.pl', is_active: false, created_at: '2026-10-01T10:00:00Z' }

async function renderPage(role: 'admin' | 'stolarz' = 'admin', rows: unknown[] = [me, anna, old], superuser = false) {
  api.listAccounts.mockResolvedValue(rows)
  const grants = { admin: true, superuser, email: 'ja@x.pl', keys: new Set<string>(), modules: new Set(APP_MODULES) }
  render(
    <GrantsContext.Provider value={grants as never}>
      <UsersPage role={role} />
    </GrantsContext.Provider>,
  )
  await screen.findByText('anna@x.pl')
}

const rowOf = (email: string) => screen.getByText(email).closest('tr')!

describe('UsersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    permissionsApi.getRoleDefaults.mockResolvedValue(Object.fromEntries(PERMISSIONS.map((p) => [p.key, p.carpenterDefault])))
    permissionsApi.listOverrideCounts.mockResolvedValue({})
    permissionsApi.getOverrides.mockResolvedValue({})
    permissionsApi.setOverride.mockResolvedValue(undefined)
  })

  test('lists accounts with status and date; own row has no actions; inactive at the end', async () => {
    await renderPage()
    expect(screen.getByRole('heading', { name: 'Managerowie' })).toBeInTheDocument()
    expect(within(rowOf('anna@x.pl')).getByText('15.10.2026')).toBeInTheDocument()
    expect(within(rowOf('ja@x.pl')).getByText('(Ty)')).toBeInTheDocument()
    expect(within(rowOf('ja@x.pl')).queryByRole('button')).toBeNull()
    expect(within(rowOf('stary@x.pl')).getByText('Deaktywowane')).toBeInTheDocument()
    expect(screen.getAllByRole('row').at(-1)).toBe(rowOf('stary@x.pl'))
    await userEvent.click(screen.getByLabelText('Ukryj deaktywowane'))
    expect(screen.queryByText('stary@x.pl')).toBeNull()
  })

  test('creates a carpenter with a generated password', async () => {
    api.createAccount.mockResolvedValue({ user: { id: 'u9', email: 'nowy@x.pl' } })
    await renderPage('stolarz')
    expect(screen.getByRole('heading', { name: 'Stolarze' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj stolarza' }))
    await userEvent.type(screen.getByLabelText('E-mail'), ' nowy@x.pl ')
    await userEvent.click(screen.getByRole('button', { name: 'Wygeneruj' }))
    const password = (screen.getByLabelText('Hasło startowe') as HTMLInputElement).value
    expect(password).toHaveLength(14)
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(api.createAccount).toHaveBeenCalledWith('stolarz', 'nowy@x.pl', password)
    expect(await screen.findByText('Konto utworzone. Przekaż hasło osobiście.')).toBeInTheDocument()
    expect(api.listAccounts).toHaveBeenCalledTimes(2)
  })

  test('validates e-mail and password length; shows server errors', async () => {
    api.createAccount.mockRejectedValue(new Error('Konto z tym adresem już istnieje'))
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Dodaj managera' }))
    await userEvent.type(screen.getByLabelText('E-mail'), 'zly')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByText('Podaj poprawny e-mail')).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('E-mail'))
    await userEvent.type(screen.getByLabelText('E-mail'), 'anna@x.pl')
    await userEvent.type(screen.getByLabelText('Hasło startowe'), '1234567')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(screen.getByText('Hasło musi mieć co najmniej 8 znaków')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Hasło startowe'), '8')
    await userEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    expect(await screen.findByText('Konto z tym adresem już istnieje')).toBeInTheDocument()
  })

  test('deactivation and deletion require typing the word; activation does not', async () => {
    api.setAccountActive.mockResolvedValue({ ok: true })
    api.deleteAccount.mockResolvedValue({ ok: true })
    await renderPage()
    await userEvent.click(within(rowOf('anna@x.pl')).getByRole('button', { name: 'Deaktywuj' }))
    let dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Deaktywuj' })).toBeDisabled()
    await userEvent.type(within(dialog).getByRole('textbox'), 'Deaktywuj')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deaktywuj' }))
    expect(api.setAccountActive).toHaveBeenCalledWith('u1', false)
    await userEvent.click(within(rowOf('stary@x.pl')).getByRole('button', { name: 'Aktywuj' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.setAccountActive).toHaveBeenCalledWith('u2', true)
    await userEvent.click(within(rowOf('stary@x.pl')).getByRole('button', { name: 'Usuń' }))
    dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Przenieść do kosza?')).toBeInTheDocument()
    expect(dialog).toHaveTextContent('Aby przenieść „stary@x.pl” do kosza, wpisz')
    expect(dialog).toHaveTextContent('Konto nie będzie mogło się zalogować. Można je przywrócić w koszu.')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Usuń')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    expect(api.deleteAccount).toHaveBeenCalledWith('u2')
  })

  test('superuser sees the badge and grant/revoke buttons on other admins only; plain admin sees neither', async () => {
    api.setAccountSuperuser.mockResolvedValue({ ok: true })
    const rows = [{ ...me, is_superuser: true }, { ...anna, is_superuser: false }, { ...old, is_superuser: true }]
    await renderPage('admin', rows, true)
    expect(within(rowOf('ja@x.pl')).getByText('Superużytkownik')).toBeInTheDocument()
    expect(within(rowOf('ja@x.pl')).queryByRole('button')).toBeNull()
    expect(within(rowOf('anna@x.pl')).queryByText('Superużytkownik')).toBeNull()
    expect(within(rowOf('stary@x.pl')).getByRole('button', { name: 'Odbierz superużytkownika' })).toBeInTheDocument()
    await userEvent.click(within(rowOf('anna@x.pl')).getByRole('button', { name: 'Nadaj superużytkownika' }))
    let dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Nadaj' })).toBeDisabled()
    await userEvent.type(within(dialog).getByRole('textbox'), 'Nadaj')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Nadaj' }))
    expect(api.setAccountSuperuser).toHaveBeenCalledWith('u1', true)
    await userEvent.click(within(rowOf('stary@x.pl')).getByRole('button', { name: 'Odbierz superużytkownika' }))
    dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Odbierz')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Odbierz' }))
    expect(api.setAccountSuperuser).toHaveBeenCalledWith('u2', false)
  })

  test('plain admin and carpenter lists show no superuser controls', async () => {
    const rows = [me, { ...anna, is_superuser: true }]
    await renderPage('admin', rows, false)
    expect(screen.queryByText('Superużytkownik')).toBeNull()
    expect(screen.queryByRole('button', { name: /superużytkownika/ })).toBeNull()
  })

  test('superuser does not see the controls on the carpenters page', async () => {
    await renderPage('stolarz', [me, { ...anna, is_superuser: true }], true)
    expect(screen.queryByText('Superużytkownik')).toBeNull()
    expect(screen.queryByRole('button', { name: /superużytkownika/ })).toBeNull()
  })

  test('delete of an account with data shows the deactivate hint', async () => {
    api.deleteAccount.mockRejectedValue(new Error('Konto ma przypisane dane — możesz je tylko deaktywować.'))
    await renderPage()
    await userEvent.click(within(rowOf('anna@x.pl')).getByRole('button', { name: 'Usuń' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByRole('textbox'), 'Usuń')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }))
    expect(await screen.findByText('Konto ma przypisane dane — możesz je tylko deaktywować.')).toBeInTheDocument()
  })

  test('admin sets a new password for another account', async () => {
    api.setAccountPassword.mockResolvedValue({ ok: true })
    await renderPage()
    await userEvent.click(within(rowOf('anna@x.pl')).getByRole('button', { name: 'Ustaw nowe hasło' }))
    const dialog = screen.getByRole('dialog', { name: 'Nowe hasło dla anna@x.pl' })
    await userEvent.type(within(dialog).getByLabelText('Nowe hasło'), 'Haslo-1234')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ustaw hasło' }))
    expect(api.setAccountPassword).toHaveBeenCalledWith('u1', 'Haslo-1234')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText('Hasło zmienione. Przekaż je osobiście.')).toBeInTheDocument()
  })

  test('shows load error', async () => {
    api.listAccounts.mockRejectedValue(new Error('Brak uprawnień do zarządzania tymi kontami.'))
    render(<UsersPage role="admin" />)
    expect(await screen.findByText('Brak uprawnień do zarządzania tymi kontami.')).toBeInTheDocument()
  })

  test('carpenter list shows exceptions and expands the full effective permissions', async () => {
    permissionsApi.listOverrideCounts.mockResolvedValue({ u1: 2 })
    permissionsApi.getOverrides.mockResolvedValue({ 'accessories.edit': true, 'quotes.own': false })
    await renderPage('stolarz', [anna, old])
    expect(await within(rowOf('anna@x.pl')).findByText('Wyjątki: 2')).toBeInTheDocument()
    expect(within(rowOf('stary@x.pl')).getByText('Jak rola')).toBeInTheDocument()

    await userEvent.click(within(rowOf('anna@x.pl')).getByRole('button', { name: 'Uprawnienia' }))
    const table = await screen.findByRole('table', { name: 'Uprawnienia: anna@x.pl' })
    expect(within(table).getAllByRole('row')).toHaveLength(17)
    const permissionRow = (label: string) => within(table).getByText(label).closest('tr')!
    const state = (label: string) => within(permissionRow(label)).getAllByRole('cell')[1]
    expect(state('Edycja słownika akcesoriów')).toHaveTextContent('ON')
    expect(within(permissionRow('Edycja słownika akcesoriów')).getByText('Wyjątek')).toBeInTheDocument()
    expect(state('Podgląd parametrów systemu')).toHaveTextContent('ON')
    expect(within(permissionRow('Podgląd parametrów systemu')).queryByText('Wyjątek')).toBeNull()
    expect(state('Tworzenie i edycja własnych projektów')).toHaveTextContent('OFF')

    await userEvent.selectOptions(within(table).getByLabelText('Wyjątek: Tworzenie i edycja własnych projektów'), 'Jak rola (ON)')
    expect(permissionsApi.setOverride).toHaveBeenCalledWith('u1', 'quotes.own', null)
    expect(state('Tworzenie i edycja własnych projektów')).toHaveTextContent('ON')
    expect(within(rowOf('anna@x.pl')).getByText('Wyjątki: 1')).toBeInTheDocument()

    await userEvent.click(within(rowOf('anna@x.pl')).getByRole('button', { name: 'Ukryj uprawnienia' }))
    expect(screen.queryByRole('table', { name: 'Uprawnienia: anna@x.pl' })).toBeNull()
  })

  test('administrator list has no permissions column', async () => {
    await renderPage('admin')
    expect(screen.queryByRole('columnheader', { name: 'Uprawnienia' })).toBeNull()
    expect(within(rowOf('anna@x.pl')).queryByRole('button', { name: 'Uprawnienia' })).toBeNull()
    expect(permissionsApi.listOverrideCounts).not.toHaveBeenCalled()
  })
})
