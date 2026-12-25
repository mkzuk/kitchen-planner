import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({ listModules: vi.fn(), setModuleEnabled: vi.fn() }))
vi.mock('../../src/admin/modules/api', () => api)

const { default: ModulesPage } = await import('../../src/admin/modules/ModulesPage')
const { GrantsContext } = await import('../../src/permissions/grants')

describe('ModulesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.listModules.mockResolvedValue([{ module: 'production', enabled: true }])
    api.setModuleEnabled.mockResolvedValue(undefined)
  })

  test('a superuser switches the realizations module off and on', async () => {
    render(<ModulesPage />)
    expect(screen.getByRole('heading', { name: 'Moduły' })).toBeInTheDocument()
    expect(screen.getByText('Wyłączony moduł znika z menu dla wszystkich oprócz superużytkowników.')).toBeInTheDocument()
    const box = await screen.findByRole('checkbox', { name: 'Realizacje' })
    expect(box).toBeChecked()
    await userEvent.click(box)
    expect(api.setModuleEnabled).toHaveBeenLastCalledWith('production', false)
    expect(box).not.toBeChecked()
    expect(await screen.findByRole('status')).toHaveTextContent('Zapisano')
    await userEvent.click(box)
    expect(api.setModuleEnabled).toHaveBeenLastCalledWith('production', true)
    expect(box).toBeChecked()
  })

  test('lists the backups module next to realizations', async () => {
    api.listModules.mockResolvedValue([
      { module: 'production', enabled: true },
      { module: 'backups', enabled: false },
    ])
    render(<ModulesPage />)
    expect(await screen.findByRole('checkbox', { name: 'Kopia zapasowa' })).not.toBeChecked()
  })

  test('a failed save keeps the previous state and shows the error', async () => {
    api.setModuleEnabled.mockRejectedValue(new Error('Nie udało się zapisać modułu.'))
    render(<ModulesPage />)
    const box = await screen.findByRole('checkbox', { name: 'Realizacje' })
    await userEvent.click(box)
    expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się zapisać modułu.')
    expect(box).toBeChecked()
  })

  test('a failed load shows the error', async () => {
    api.listModules.mockRejectedValue(new Error('Nie udało się wczytać modułów.'))
    render(<ModulesPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się wczytać modułów.')
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  test('saving refreshes the hidden-module marker in the menu', async () => {
    const reloadModules = vi.fn()
    render(
      <GrantsContext.Provider value={{ admin: true, superuser: true, email: 'a@x.pl', keys: new Set(), modules: new Set(['production'] as const), reloadModules }}>
        <ModulesPage />
      </GrantsContext.Provider>,
    )
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Realizacje' }))
    expect(api.setModuleEnabled).toHaveBeenCalledWith('production', false)
    expect(reloadModules).toHaveBeenCalled()
  })
})
