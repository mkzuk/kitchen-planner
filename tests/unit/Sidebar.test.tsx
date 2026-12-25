import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter } from 'react-router'
import { beforeEach, expect, test } from 'vitest'
import Sidebar from '../../src/admin/Sidebar'
import { GrantsContext } from '../../src/permissions/grants'

const superuser = { admin: true, superuser: true, email: 'a@x.pl', keys: new Set<never>(), modules: new Set(['production'] as const) }

function renderAt(path: string, grants: typeof superuser & { hiddenModules?: ReadonlySet<'production'> } = superuser) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <GrantsContext.Provider value={grants}>
        <Sidebar />
      </GrantsContext.Provider>
      <Link to="/admin/uzytkownicy/uprawnienia">elsewhere</Link>
      <Link to="/admin/realizacje">realizacje</Link>
    </MemoryRouter>,
  )
}

beforeEach(() => localStorage.clear())

test('only the group of the active page is open; opening another group closes it', async () => {
  renderAt('/admin/uzytkownicy/klienci')
  const users = screen.getByRole('button', { name: 'Użytkownicy' })
  expect(users).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Konta' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Projekty' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('link', { name: 'Wszystkie' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Projekty' }))
  expect(screen.getByRole('button', { name: 'Projekty' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('link', { name: 'Wszystkie' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Użytkownicy' })).toHaveAttribute('aria-expanded', 'false')
  await userEvent.click(screen.getByRole('button', { name: 'Projekty' }))
  expect(screen.getByRole('button', { name: 'Projekty' })).toHaveAttribute('aria-expanded', 'false')
})

test('navigating to another page opens the group of that page', async () => {
  renderAt('/admin/uzytkownicy/klienci')
  await userEvent.click(screen.getByRole('button', { name: 'Projekty' }))
  await userEvent.click(screen.getByRole('link', { name: 'realizacje' }))
  expect(screen.getByRole('button', { name: 'Realizacje' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Projekty' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('link', { name: 'Otwarte' })).toHaveAttribute('aria-current', 'page')
  await userEvent.click(screen.getByRole('link', { name: 'elsewhere' }))
  expect(screen.getByRole('button', { name: 'Użytkownicy' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('link', { name: 'Uprawnienia' })).toHaveAttribute('aria-current', 'page')
})

test('the active nested page is highlighted, its siblings are not', () => {
  renderAt('/admin/realizacje/kalendarz')
  const calendar = screen.getByRole('link', { name: 'Kalendarz' })
  expect(calendar).toHaveAttribute('aria-current', 'page')
  expect(calendar).toHaveClass('bg-akcent/10', 'font-semibold', 'text-akcent')
  const schedule = screen.getByRole('link', { name: 'Harmonogram' })
  expect(schedule).not.toHaveClass('bg-akcent/10')
  expect(schedule).not.toHaveClass('font-semibold')
})

test('top-level entries carry icons and the active entry is marked', () => {
  renderAt('/admin/klienci')
  const nav = screen.getByRole('navigation')
  for (const name of ['Projekty', 'Realizacje', 'Słowniki mebli i ustawienia', 'Użytkownicy']) {
    expect(within(nav).getByRole('button', { name }).querySelector('svg')).not.toBeNull()
  }
  for (const name of ['Dane firmy', 'Kopia zapasowa', 'Moduły', 'Kosz']) {
    expect(within(nav).getByRole('link', { name }).querySelector('svg')).not.toBeNull()
  }
  const clients = within(nav).getByRole('link', { name: 'Klienci' })
  expect(clients.querySelector('svg')).not.toBeNull()
  expect(clients).toHaveAttribute('aria-current', 'page')
  expect(clients).toHaveClass('border-akcent')
})

test('the flyout of a page without a submenu is a link to that page', async () => {
  renderAt('/admin/uzytkownicy/klienci')
  const nav = screen.getByRole('navigation')
  await userEvent.click(screen.getByRole('button', { name: 'Zwiń menu' }))
  const icon = within(nav).getByRole('link', { name: 'Dane firmy' })
  await userEvent.hover(icon)
  const [, flyoutLink] = within(nav).getAllByRole('link', { name: 'Dane firmy' })
  expect(flyoutLink).toHaveAttribute('href', '/admin/dane-firmy')
  await userEvent.click(flyoutLink)
  expect(within(nav).getByRole('link', { name: 'Dane firmy' })).toHaveAttribute('aria-current', 'page')
  expect(nav).toHaveAttribute('data-collapsed', 'true')
})

test('the collapsed rail shows a flyout on hover and its submenu on click, and stays collapsed after navigating', async () => {
  renderAt('/admin/klienci')
  const nav = screen.getByRole('navigation')
  await userEvent.click(screen.getByRole('button', { name: 'Zwiń menu' }))
  expect(nav).toHaveAttribute('data-collapsed', 'true')
  expect(localStorage.getItem('menu.collapsed')).toBe('true')
  expect(within(nav).queryByText('Słowniki mebli i ustawienia')).toBeNull()
  const icon = within(nav).getByRole('button', { name: 'Słowniki mebli i ustawienia' })
  await userEvent.hover(icon)
  expect(within(nav).getByText('Słowniki mebli i ustawienia')).toBeInTheDocument()
  expect(within(nav).queryByRole('link', { name: 'Szafki' })).toBeNull()
  expect(icon).toHaveAttribute('aria-expanded', 'false')
  const header = within(nav).getByRole('button', { name: 'Słowniki mebli i ustawienia — pokaż podmenu' })
  await userEvent.click(header)
  expect(icon).toHaveAttribute('aria-expanded', 'true')
  expect(header).toHaveAttribute('aria-expanded', 'true')
  expect(within(nav).getByRole('link', { name: 'Szafki' })).toBeInTheDocument()
  await userEvent.click(header)
  expect(within(nav).queryByRole('link', { name: 'Szafki' })).toBeNull()
  await userEvent.click(icon)
  expect(icon).toHaveAttribute('aria-expanded', 'true')
  expect(within(nav).getByRole('link', { name: 'Szafki' })).toHaveAttribute('href', '/admin/slowniki/meble')
  await userEvent.click(within(nav).getByRole('link', { name: 'Szafki' }))
  expect(nav).toHaveAttribute('data-collapsed', 'true')
  expect(within(nav).queryByRole('link', { name: 'Szafki' })).toBeNull()
  await userEvent.unhover(icon)
  expect(within(nav).queryByText('Słowniki mebli i ustawienia')).toBeNull()
  await userEvent.hover(within(nav).getByRole('link', { name: 'Klienci' }))
  expect(within(nav).getByText('Klienci')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Rozwiń menu' }))
  expect(nav).toHaveAttribute('data-collapsed', 'false')
  expect(localStorage.getItem('menu.collapsed')).toBe('false')
})

test('mobile menu toggle hides and shows the menu list', async () => {
  renderAt('/admin')
  const toggle = screen.getByRole('button', { name: 'Menu' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  const list = screen.getByRole('list', { name: 'Menu główne' })
  expect(list.className).toMatch(/(^|\s)hidden(\s|$)/)
  expect(list.className).toMatch(/md:flex/)
  await userEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(list.className).not.toMatch(/(^|\s)hidden(\s|$)/)
})

test('a superuser sees which modules are hidden from everyone else', async () => {
  renderAt('/admin/realizacje', { ...superuser, hiddenModules: new Set(['production'] as const) })
  const nav = screen.getByRole('navigation')
  expect(within(within(nav).getByRole('button', { name: /Realizacje/ })).getByText('ukryte dla innych')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Zwiń menu' }))
  await userEvent.hover(within(nav).getByRole('button', { name: 'Realizacje' }))
  expect(within(nav).getByText('ukryte dla innych')).toBeInTheDocument()
})

test('no hidden marker while every module is on', () => {
  renderAt('/admin/realizacje')
  expect(screen.queryByText('ukryte dla innych')).toBeNull()
})

test('a hidden top-level page is marked for a superuser too', () => {
  renderAt('/admin/dane-firmy', { ...superuser, modules: new Set(['production', 'backups'] as const), hiddenModules: new Set(['backups'] as const) })
  const link = within(screen.getByRole('navigation')).getByRole('link', { name: /^Kopia zapasowa/ })
  expect(within(link).getByText('ukryte dla innych')).toBeInTheDocument()
})

