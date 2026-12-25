import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { auth, setAuth, useMockAuth } from './authMock'
import { PERMISSIONS } from '../../src/permissions/catalog'

vi.mock('../../src/auth/AuthProvider', () => ({ useAuth: () => useMockAuth() }))
const permissions = vi.hoisted(() => ({ fetchMyPermissions: vi.fn(), fetchEnabledModules: vi.fn() }))
vi.mock('../../src/permissions/api', () => permissions)
vi.mock('../../src/admin/production/api', () => ({ listOpenProductions: vi.fn().mockResolvedValue([]), listAllProductions: vi.fn().mockResolvedValue([]) }))

vi.mock('../../src/admin/backups/api', () => ({ listBackups: vi.fn().mockResolvedValue([]), createBackup: vi.fn(), downloadBackup: vi.fn(), deleteBackup: vi.fn() }))
vi.mock('../../src/admin/settings/ProductionTab', () => ({ default: () => <p>production-tab</p> }))
vi.mock('../../src/admin/trash/api', () => ({ listTrash: vi.fn().mockResolvedValue([]) }))
vi.mock('../../src/admin/modules/api', () => ({ listModules: vi.fn().mockResolvedValue([{ module: 'production', enabled: true }]), setModuleEnabled: vi.fn() }))

const { default: App } = await import('../../src/App')

const renderAt = (path: string) => render(<App router="memory" initialPath={path} />)
const admin = { status: 'signedIn', email: 'admin@x.pl', rola: 'admin', theme: 'stolarz', active: true, superuser: false } as const
const superuser = { ...admin, superuser: true } as const
const carpenter = { status: 'signedIn', email: 's@x.pl', rola: 'stolarz', theme: 'stolarz', active: true, superuser: false } as const

describe('routing', () => {
  beforeEach(() => {
    setAuth({ status: 'signedOut' })
    permissions.fetchMyPermissions.mockReset().mockResolvedValue(['quotes.own', 'settings.view'])
    permissions.fetchEnabledModules.mockReset().mockResolvedValue(['production', 'backups'])
  })

  test('start page lets admins and carpenters sign in; clients come later', () => {
    renderAt('/')
    expect(screen.getByRole('heading', { name: 'Konfigurator mebli' })).toBeInTheDocument()
    expect(screen.getByText('Kto korzysta?')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Manager/ })).toHaveAttribute('href', '/admin/logowanie')
    expect(screen.getByRole('link', { name: /Stolarz/ })).toHaveAttribute('href', '/admin/logowanie')
    const tile = screen.getByText('Klient').closest('[data-role-tile]') as HTMLElement
    expect(tile.closest('a, button')).toBeNull()
    expect(within(tile).getByText('wkrótce')).toBeInTheDocument()
  })

  test('unauthenticated panel route redirects to login', () => {
    renderAt('/admin/stolarze')
    expect(screen.getByRole('heading', { name: 'Logowanie' })).toBeInTheDocument()
  })

  test('accounts without an active admin or carpenter role see no access', () => {
    for (const state of [
      { ...carpenter, rola: null },
      { ...carpenter, rola: 'klient' },
      { ...carpenter, active: false },
    ] as const) {
      setAuth(state)
      const { unmount } = renderAt('/admin')
      expect(screen.getByRole('heading', { name: 'Brak dostępu' })).toBeInTheDocument()
      expect(screen.queryByRole('navigation')).toBeNull()
      unmount()
    }
  })

  test('a carpenter enters the panel and sees only what their permissions allow', async () => {
    setAuth(carpenter)
    renderAt('/admin')
    expect(await screen.findByRole('heading', { name: 'Projekty w realizacji' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation')
    expect(within(nav).getByRole('link', { name: 'Klienci' })).toHaveAttribute('href', '/admin/klienci')
    expect(within(nav).getByRole('link', { name: 'Parametry domyślne' })).toBeInTheDocument()
    expect(within(nav).queryByRole('button', { name: 'Użytkownicy' })).toBeNull()
    await userEvent.click(within(nav).getByRole('button', { name: 'Słowniki mebli i ustawienia' }))
    expect(within(nav).getAllByRole('link').map((l) => l.getAttribute('href')).filter((h) => h!.includes('slowniki'))).toEqual(['/admin/slowniki/uslugi'])
  })

  test('pages outside the carpenter permissions show no access inside the panel', async () => {
    setAuth(carpenter)
    for (const path of ['/admin/uzytkownicy/uprawnienia', '/admin/uzytkownicy/managerowie', '/admin/uzytkownicy/stolarze', '/admin/slowniki/meble', '/admin/slowniki/parametry', '/admin/dane-firmy']) {
      const { unmount } = renderAt(path)
      expect(await screen.findByRole('heading', { name: 'Brak uprawnień' }), path).toBeInTheDocument()
      expect(screen.getByRole('navigation')).toBeInTheDocument()
      unmount()
    }
  })

  test('carpenters.manage opens the carpenter accounts, but not the admin accounts', async () => {
    permissions.fetchMyPermissions.mockResolvedValue(['carpenters.manage'])
    setAuth(carpenter)
    let view = renderAt('/admin/uzytkownicy/stolarze')
    expect(await screen.findByRole('heading', { name: 'Stolarze' })).toBeInTheDocument()
    view.unmount()
    view = renderAt('/admin/uzytkownicy/managerowie')
    expect(await screen.findByRole('heading', { name: 'Brak uprawnień' })).toBeInTheDocument()
    view.unmount()
  })

  test('the old administrators address opens the managers page', async () => {
    setAuth(admin)
    renderAt('/admin/uzytkownicy/administratorzy')
    expect(await screen.findByRole('heading', { name: 'Managerowie' })).toBeInTheDocument()
  })

  test('admin sees grouped menu', async () => {
    setAuth(admin)
    renderAt('/admin')
    expect(await screen.findByRole('heading', { name: 'Projekty w realizacji' })).toBeInTheDocument()
    expect(screen.getByText('admin@x.pl')).toBeInTheDocument()
    expect(permissions.fetchMyPermissions).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Konfigurator mebli' })).toHaveAttribute('href', '/admin')
    const nav = screen.getByRole('navigation')
    expect(within(nav).queryByRole('button', { name: 'Ustawienia' })).toBeNull()
    for (const group of ['Projekty', 'Lista']) {
      expect(within(nav).getByRole('button', { name: group })).toHaveAttribute('aria-expanded', 'true')
    }
    for (const group of ['Użytkownicy', 'Słowniki mebli i ustawienia']) {
      expect(within(nav).getByRole('button', { name: group })).toHaveAttribute('aria-expanded', 'false')
    }
    await userEvent.click(within(nav).getByRole('button', { name: 'Użytkownicy' }))
    expect(within(nav).getByRole('button', { name: 'Konta' })).toHaveAttribute('aria-expanded', 'true')
    expect(within(nav).getByRole('link', { name: 'Managerowie' })).toHaveAttribute('href', '/admin/uzytkownicy/managerowie')
    expect(within(nav).getByRole('link', { name: 'Stolarze' })).toHaveAttribute('href', '/admin/uzytkownicy/stolarze')
    expect(within(nav).getByRole('link', { name: 'Klienci zewnętrzni' })).toHaveAttribute('href', '/admin/uzytkownicy/klienci')
    expect(within(nav).getByRole('link', { name: 'Uprawnienia' })).toHaveAttribute('href', '/admin/uzytkownicy/uprawnienia')
    await userEvent.click(within(nav).getByRole('button', { name: 'Słowniki mebli i ustawienia' }))
    for (const group of ['Akcesoria', 'Meble']) {
      expect(within(nav).getByRole('button', { name: group })).toHaveAttribute('aria-expanded', 'true')
    }
    expect(within(nav).getByRole('link', { name: 'Lista akcesoriów' })).toHaveAttribute('href', '/admin/slowniki/akcesoria')
    expect(within(nav).getByRole('link', { name: 'Typy akcesoriów' })).toHaveAttribute('href', '/admin/slowniki/typy-akcesoriow')
    expect(within(nav).getByRole('link', { name: 'Materiały i parametry' })).toHaveAttribute('href', '/admin/slowniki/parametry')
    await userEvent.click(within(nav).getByRole('link', { name: 'Szafki' }))
    expect(await screen.findByRole('heading', { name: 'Słownik szafek' })).toBeInTheDocument()
    await userEvent.click(within(nav).getByRole('button', { name: 'Projekty' }))
    expect(within(nav).getByRole('link', { name: 'Wszystkie' })).toHaveAttribute('href', '/admin/projekty/wszystkie')
    expect(within(nav).getByRole('link', { name: 'Klienci' })).toHaveAttribute('href', '/admin/klienci')
    expect(within(nav).getByRole('link', { name: 'W realizacji' })).toHaveAttribute('href', '/admin/projekty/aktualne')
    const [quotes, dictionaries, users] = ['Projekty', 'Słowniki mebli i ustawienia', 'Użytkownicy'].map((name) => within(nav).getByRole('button', { name }))
    expect(quotes.compareDocumentPosition(dictionaries) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(dictionaries.compareDocumentPosition(users) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(nav).getByRole('link', { name: 'Parametry domyślne' })).toHaveAttribute('href', '/admin/projekty/parametry')
    expect(within(nav).getByRole('link', { name: 'Dane firmy' })).toHaveAttribute('href', '/admin/dane-firmy')
    const clients = within(nav).getByRole('link', { name: 'Klienci' })
    expect(clients.compareDocumentPosition(users) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(users.compareDocumentPosition(within(nav).getByRole('link', { name: 'Dane firmy' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(nav).getByRole('link', { name: 'Kosz' })).toHaveAttribute('href', '/admin/kosz')
    expect(within(nav).getByRole('link', { name: 'Dane firmy' }).compareDocumentPosition(within(nav).getByRole('link', { name: 'Kosz' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(nav).queryByRole('link', { name: 'Moduły' })).toBeNull()
  })

  test('only a superuser opens the modules page, listed right before the trash', async () => {
    setAuth(admin)
    let view = renderAt('/admin/moduly')
    expect(await screen.findByRole('heading', { name: 'Brak uprawnień' })).toBeInTheDocument()
    view.unmount()
    setAuth(superuser)
    view = renderAt('/admin/moduly')
    expect(await screen.findByRole('heading', { name: 'Moduły' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation')
    const modules = within(nav).getByRole('link', { name: 'Moduły' })
    expect(modules).toHaveAttribute('href', '/admin/moduly')
    expect(within(nav).getByRole('link', { name: 'Dane firmy' }).compareDocumentPosition(modules) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(modules.compareDocumentPosition(within(nav).getByRole('link', { name: 'Kosz' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    view.unmount()
  })

  test('a disabled realizations module is closed to everyone except a superuser', async () => {
    permissions.fetchEnabledModules.mockResolvedValue([])
    for (const state of [admin, carpenter]) {
      setAuth(state)
      for (const path of ['/admin/realizacje', '/admin/realizacje/harmonogram', '/admin/realizacje/q1']) {
        const { unmount } = renderAt(path)
        expect(await screen.findByRole('heading', { name: 'Brak uprawnień' }), path).toBeInTheDocument()
        expect(within(screen.getByRole('navigation')).queryByRole('button', { name: /^Realizacje/ })).toBeNull()
        unmount()
      }
    }
    setAuth(superuser)
    renderAt('/admin/realizacje')
    expect(await screen.findByRole('heading', { name: 'Realizacje — otwarte (0), opóźnione (0)' })).toBeInTheDocument()
    const group = within(screen.getByRole('navigation')).getByRole('button', { name: /^Realizacje/ })
    expect(await within(group).findByText('ukryte dla innych')).toBeInTheDocument()
  })

  test('the backups page opens for an admin and is closed to a carpenter with every permission', async () => {
    setAuth(admin)
    let view = renderAt('/admin/kopia-zapasowa')
    expect(await screen.findByRole('heading', { name: 'Kopia zapasowa' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation')).getByRole('link', { name: 'Kopia zapasowa' })).toHaveAttribute('href', '/admin/kopia-zapasowa')
    view.unmount()
    permissions.fetchMyPermissions.mockResolvedValue(PERMISSIONS.map((p) => p.key))
    setAuth(carpenter)
    view = renderAt('/admin/kopia-zapasowa')
    expect(await screen.findByRole('heading', { name: 'Brak uprawnień' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation')).queryByRole('link', { name: 'Kopia zapasowa' })).toBeNull()
    view.unmount()
    setAuth(admin)
    permissions.fetchEnabledModules.mockResolvedValue([])
    view = renderAt('/admin/kopia-zapasowa')
    expect(await screen.findByRole('heading', { name: 'Brak uprawnień' })).toBeInTheDocument()
    view.unmount()
  })

  test('a failed module load shows the permissions alert', async () => {
    permissions.fetchEnabledModules.mockRejectedValue(new Error('boom'))
    setAuth(admin)
    renderAt('/admin')
    expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się wczytać uprawnień')
  })

  test('admin opens the trash page', async () => {
    setAuth(admin)
    renderAt('/admin/kosz')
    expect(await screen.findByRole('heading', { name: 'Kosz' })).toBeInTheDocument()
  })

  test('admin opens all realizations from the menu', async () => {
    setAuth(admin)
    renderAt('/admin/realizacje/wszystkie')
    expect(await screen.findByRole('heading', { name: 'Realizacje — wszystkie (0), otwarte (0), opóźnione (0)' })).toBeInTheDocument()
    expect(await screen.findByText('Brak realizacji')).toBeInTheDocument()
    const nav = screen.getByRole('navigation')
    expect(within(nav).getByRole('link', { name: 'Wszystkie' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Otwarte' })).toHaveAttribute('href', '/admin/realizacje')
  })

  test('the realization norms open from the Realizacje menu for whoever may edit settings', async () => {
    setAuth(admin)
    const { unmount } = renderAt('/admin/realizacje/normy')
    expect(await screen.findByRole('heading', { name: 'Normy realizacji' })).toBeInTheDocument()
    expect(screen.getByText('production-tab')).toBeInTheDocument()
    expect(within(screen.getByRole('navigation')).getByRole('link', { name: 'Normy' })).toHaveAttribute('aria-current', 'page')
    unmount()
    setAuth(carpenter)
    renderAt('/admin/realizacje/normy')
    expect(await screen.findByRole('heading', { name: 'Brak uprawnień' })).toBeInTheDocument()
  })

  test('admin opens the open realizations from the menu', async () => {
    setAuth(admin)
    renderAt('/admin/realizacje')
    expect(await screen.findByRole('heading', { name: 'Realizacje — otwarte (0), opóźnione (0)' })).toBeInTheDocument()
    expect(await screen.findByText('Brak otwartych realizacji')).toBeInTheDocument()
    expect(within(screen.getByRole('navigation')).getByRole('link', { name: 'Otwarte' })).toHaveAttribute('aria-current', 'page')
  })

  test('group of the active page is expanded and marks the page', async () => {
    setAuth(admin)
    renderAt('/admin/uzytkownicy/klienci')
    const nav = await screen.findByRole('navigation')
    expect(within(nav).getByRole('button', { name: 'Użytkownicy' })).toHaveAttribute('aria-expanded', 'true')
    expect(within(nav).getByRole('button', { name: 'Konta' })).toHaveAttribute('aria-expanded', 'true')
    expect(within(nav).getByRole('link', { name: 'Klienci zewnętrzni' })).toHaveAttribute('aria-current', 'page')
  })

  test('old addresses redirect to the new menu', async () => {
    setAuth(admin)
    for (const [from, heading] of [
      ['/admin/stolarze', 'Stolarze'],
      ['/admin/slownik-szafek', 'Słownik szafek'],
      ['/admin/wyceny', 'Projekty w realizacji'],
      ['/admin/wyceny/archiwalne', 'Projekty'],
      ['/admin/projekty/archiwalne', 'Projekty'],
      ['/admin/wyceny/parametry', 'Parametry domyślne projektów'],
      ['/admin/ustawienia/wyceny', 'Parametry domyślne projektów'],
    ] as const) {
      const { unmount } = renderAt(from)
      expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument()
      unmount()
    }
  })

  test('signed-in user on login page is redirected to the first page of the panel', async () => {
    setAuth(admin)
    renderAt('/admin/logowanie')
    expect(await screen.findByRole('heading', { name: 'Projekty w realizacji' })).toBeInTheDocument()
  })

  test('sign out returns to start', async () => {
    for (const state of [admin, carpenter, { ...carpenter, rola: null }] as const) {
      setAuth(state)
      auth.signOut.mockImplementation(async () => {
        queueMicrotask(() => setAuth({ status: 'signedOut' }))
      })
      const { unmount } = renderAt('/admin')
      if (state.rola) await userEvent.click(await screen.findByRole('button', { name: new RegExp(state.email.replace('.', '\\.')) }))
      await userEvent.click(screen.getByRole('button', { name: 'Wyloguj' }))
      expect(auth.signOut).toHaveBeenCalled()
      await new Promise((r) => setTimeout(r, 50))
      expect(screen.getByText('Kto korzysta?')).toBeInTheDocument()
      unmount()
    }
  })

  test('unknown path redirects to start', () => {
    renderAt('/nie-ma-takiej')
    expect(screen.getByText('Kto korzysta?')).toBeInTheDocument()
  })
})
