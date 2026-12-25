import { beforeEach, describe, expect, test, vi } from 'vitest'

const result = vi.hoisted(() => ({ error: null as { code: string; message: string } | null }))
vi.mock('../../src/lib/db', () => ({
  db: { from: () => ({ delete: () => ({ eq: () => Promise.resolve({ error: result.error }) }) }) },
}))

const { blockerMessage } = await import('../../src/admin/dictionary/trashErrors')
const { accessoryErrorMessage } = await import('../../src/admin/accessories/errors')
const { cabinetErrorMessage } = await import('../../src/admin/cabinets/errors')
const { drawerErrorMessage } = await import('../../src/admin/drawers/errors')
const { plateErrorMessage } = await import('../../src/admin/plates/errors')
const { worktopErrorMessage } = await import('../../src/admin/worktops/errors')
const { deleteClient } = await import('../../src/admin/clients/api')
const { deleteAccessoryType } = await import('../../src/admin/accessories/types')
const { deleteOfferFront } = await import('../../src/admin/offerFronts/api')

const blocker = 'Używa tego projekt „Kuchnia Nowak”'

describe('blockerMessage', () => {
  test('passes on only the database blocker messages of a foreign key violation', () => {
    expect(blockerMessage({ code: '23503', message: blocker })).toBe(blocker)
    expect(blockerMessage({ code: '23503', message: 'Klient ma projekty — najpierw usuń jego projekty.' })).toBe('Klient ma projekty — najpierw usuń jego projekty.')
    expect(blockerMessage({ code: '23503', message: 'insert or update violates foreign key constraint' })).toBeNull()
    expect(blockerMessage({ code: '23505', message: blocker })).toBeNull()
    expect(blockerMessage({})).toBeNull()
  })
})

describe('error mappers show what blocks a delete', () => {
  beforeEach(() => {
    result.error = { code: '23503', message: blocker }
  })

  test.each([
    ['accessory', accessoryErrorMessage],
    ['cabinet', cabinetErrorMessage],
    ['drawer', drawerErrorMessage],
    ['plate', plateErrorMessage],
    ['worktop', worktopErrorMessage],
  ])('%s mapper', (_name, map) => {
    expect(map({ code: '23503', message: blocker })).toBe(blocker)
    expect(map({ code: '23503', message: 'foreign key' })).not.toBe('foreign key')
  })

  test.each([
    ['client', deleteClient],
    ['accessory type', deleteAccessoryType],
    ['offer front', deleteOfferFront],
  ])('%s delete', async (_name, remove) => {
    await expect(remove('x')).rejects.toThrow(blocker)
    result.error = { code: '23503', message: 'foreign key' }
    await expect(remove('x')).rejects.not.toThrow(/Używa tego/)
  })
})
