import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

vi.mock('../../src/admin/settings/VatTab', () => ({ default: () => <p>vat-tab</p> }))
vi.mock('../../src/admin/settings/FurnitureTab', () => ({ default: () => <p>plates-tab</p> }))
vi.mock('../../src/admin/settings/WorktopsTab', () => ({ default: () => <p>worktops-tab</p> }))
vi.mock('../../src/admin/settings/ProductionTab', () => ({ default: () => <p>production-tab</p> }))
vi.mock('../../src/admin/settings/OfferFrontsTab', () => ({ default: () => <p>offer-fronts-tab</p> }))

const { default: SettingsPage } = await import('../../src/admin/settings/SettingsPage')
const { GrantsContext } = await import('../../src/permissions/grants')

test('Materiały i parametry has a Materiały tab with plates, worktops and the front price list and no front finishes, and a Pozostałe tab with VAT', async () => {
  render(<SettingsPage />)
  expect(screen.getByRole('heading', { name: 'Materiały i parametry' })).toBeInTheDocument()
  const main = screen.getByRole('tablist', { name: 'Sekcje' })
  expect(within(main).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Materiały', 'Realizacje', 'Pozostałe'])
  const materials = screen.getByRole('tablist', { name: 'Materiały' })
  expect(within(materials).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Płyty', 'Blaty', 'Cennik frontów'])
  expect(screen.getByText('plates-tab')).toBeInTheDocument()
  await userEvent.click(within(materials).getByRole('tab', { name: 'Blaty' }))
  expect(screen.getByText('worktops-tab')).toBeInTheDocument()
  await userEvent.click(within(materials).getByRole('tab', { name: 'Cennik frontów' }))
  expect(screen.getByText('offer-fronts-tab')).toBeInTheDocument()
  await userEvent.click(within(main).getByRole('tab', { name: 'Realizacje' }))
  expect(screen.queryByRole('tablist', { name: 'Materiały' })).toBeNull()
  expect(screen.getByText('production-tab')).toBeInTheDocument()
  await userEvent.click(within(main).getByRole('tab', { name: 'Pozostałe' }))
  expect(screen.queryByRole('tablist', { name: 'Materiały' })).toBeNull()
  expect(screen.getByText('vat-tab')).toBeInTheDocument()
})

test('the Realizacje tab is hidden while the realizations module is off, except for a superuser', () => {
  const sections = (superuser: boolean) => {
    const { unmount } = render(
      <GrantsContext.Provider value={{ admin: true, superuser, email: 'admin@x.pl', keys: new Set(), modules: new Set() }}>
        <SettingsPage />
      </GrantsContext.Provider>,
    )
    const labels = within(screen.getByRole('tablist', { name: 'Sekcje' })).getAllByRole('tab').map((t) => t.textContent)
    unmount()
    return labels
  }
  expect(sections(false)).toEqual(['Materiały', 'Pozostałe'])
  expect(sections(true)).toEqual(['Materiały', 'Realizacje', 'Pozostałe'])
})
