import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { PERMISSIONS } from '../../src/permissions/catalog'

const api = vi.hoisted(() => ({
  getRoleDefaults: vi.fn(),
  setRoleDefault: vi.fn().mockResolvedValue(undefined),
  listCarpenters: vi.fn(),
  getOverrides: vi.fn(),
  setOverride: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../src/admin/settings/permissionsApi', () => api)

const { default: PermissionsTab } = await import('../../src/admin/settings/PermissionsTab')

const defaults = Object.fromEntries(PERMISSIONS.map((p) => [p.key, p.carpenterDefault]))

describe('PermissionsTab', () => {
  beforeEach(() => {
    api.getRoleDefaults.mockResolvedValue({ ...defaults })
    api.listCarpenters.mockResolvedValue([{ id: 'u1', email: 'lukasz@x.pl' }])
    api.getOverrides.mockResolvedValue({})
    api.setRoleDefault.mockClear()
    api.setOverride.mockClear()
  })

  test('shows 16 permissions with locked admin column', async () => {
    render(<PermissionsTab />)
    const table = await screen.findByRole('table', { name: 'Uprawnienia ról' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(16)
    for (const row of rows) {
      const admin = within(row).getByRole('checkbox', { name: /Admin/ })
      expect(admin).toBeChecked()
      expect(admin).toBeDisabled()
    }
  })

  test('toggling carpenter default calls setRoleDefault', async () => {
    render(<PermissionsTab />)
    const box = await screen.findByRole('checkbox', { name: 'Stolarz: Tworzenie i edycja własnych projektów' })
    expect(box).toBeChecked()
    await userEvent.click(box)
    expect(api.setRoleDefault).toHaveBeenCalledWith('quotes.own', false)
  })

  test('override select calls setOverride with true, false and null', async () => {
    render(<PermissionsTab />)
    await userEvent.selectOptions(await screen.findByLabelText('Stolarz'), 'lukasz@x.pl')
    const select = await screen.findByLabelText('Wyjątek: Edycja słownika akcesoriów')
    expect(within(select).getByRole('option', { name: 'Jak rola (OFF)' })).toBeInTheDocument()
    await userEvent.selectOptions(select, 'ON')
    expect(api.setOverride).toHaveBeenLastCalledWith('u1', 'accessories.edit', true)
    await userEvent.selectOptions(select, 'OFF')
    expect(api.setOverride).toHaveBeenLastCalledWith('u1', 'accessories.edit', false)
    await userEvent.selectOptions(select, 'Jak rola (OFF)')
    expect(api.setOverride).toHaveBeenLastCalledWith('u1', 'accessories.edit', null)
  })

  test('shows empty state when there are no carpenters', async () => {
    api.listCarpenters.mockResolvedValue([])
    render(<PermissionsTab />)
    expect(await screen.findByText('Brak kont stolarzy')).toBeInTheDocument()
  })

  test('shows save error', async () => {
    api.setRoleDefault.mockRejectedValueOnce(new Error('x'))
    render(<PermissionsTab />)
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Stolarz: Tworzenie i edycja własnych projektów' }))
    await waitFor(() => expect(screen.getByText('Nie udało się zapisać uprawnień. Spróbuj ponownie.')).toBeInTheDocument())
  })
  test('switching carpenter does not show the previous carpenter overrides', async () => {
    api.listCarpenters.mockResolvedValue([
      { id: 'u1', email: 'a@x.pl' },
      { id: 'u2', email: 'b@x.pl' },
    ])
    api.getOverrides.mockImplementation((id: string) =>
      id === 'u1' ? Promise.resolve({ 'accessories.edit': true }) : new Promise(() => {}),
    )
    render(<PermissionsTab />)
    const carpenter = await screen.findByLabelText('Stolarz')
    await userEvent.selectOptions(carpenter, 'a@x.pl')
    await waitFor(() => expect(screen.getByLabelText('Wyjątek: Edycja słownika akcesoriów')).toHaveValue('on'))
    await userEvent.selectOptions(carpenter, 'b@x.pl')
    expect(screen.queryByLabelText('Wyjątek: Edycja słownika akcesoriów')).toBeNull()
  })
})
