import { expect, test } from 'vitest'
import { PERMISSIONS } from '../../src/permissions/catalog'

test('catalog has 16 unique keys with spec defaults', () => {
  const keys = PERMISSIONS.map((p) => p.key)
  expect(keys).toHaveLength(16)
  expect(new Set(keys).size).toBe(16)
  const byKey = Object.fromEntries(PERMISSIONS.map((p) => [p.key, p.carpenterDefault]))
  expect(byKey['settings.view']).toBe(true)
  expect(byKey['quotes.own']).toBe(true)
  expect(byKey['accessories.edit']).toBe(false)
  expect(byKey['services.edit']).toBe(false)
  expect(byKey['quotes.extra_services']).toBe(false)
  expect(byKey['carpenters.manage']).toBe(false)
  expect(keys).not.toContain('backups.manage')
})
