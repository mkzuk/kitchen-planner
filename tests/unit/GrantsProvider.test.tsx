import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({ fetchEnabledModules: vi.fn(), fetchMyPermissions: vi.fn() }))
vi.mock('../../src/permissions/api', () => api)

const { GrantsProvider } = await import('../../src/permissions/GrantsProvider')
const { useGrants } = await import('../../src/permissions/grants')

function Probe() {
  const g = useGrants()
  return <p>{`modules:${[...g.modules].join(',')} hidden:${[...(g.hiddenModules ?? [])].join(',')}`}</p>
}

beforeEach(() => vi.clearAllMocks())

test('a superuser keeps every module and learns which are switched off for others', async () => {
  api.fetchEnabledModules.mockResolvedValue([])
  render(
    <GrantsProvider admin superuser email="s@x.pl">
      <Probe />
    </GrantsProvider>,
  )
  await waitFor(() => expect(screen.getByText('modules:production,backups hidden:production,backups')).toBeInTheDocument())
})
