import { expect, test, vi } from 'vitest'

const select = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/db', () => ({ db: { from: () => ({ select }) } }))

const { fetchEnabledModules } = await import('../../src/permissions/api')

test('a module is enabled unless its row says otherwise, as in module_enabled()', async () => {
  select.mockResolvedValue({ data: [], error: null })
  await expect(fetchEnabledModules()).resolves.toEqual(['production', 'backups'])
  select.mockResolvedValue({ data: [{ module: 'production', enabled: true }], error: null })
  await expect(fetchEnabledModules()).resolves.toEqual(['production', 'backups'])
  select.mockResolvedValue({ data: [{ module: 'production', enabled: false }], error: null })
  await expect(fetchEnabledModules()).resolves.toEqual(['backups'])
  select.mockResolvedValue({ data: [{ module: 'backups', enabled: false }], error: null })
  await expect(fetchEnabledModules()).resolves.toEqual(['production'])
})
