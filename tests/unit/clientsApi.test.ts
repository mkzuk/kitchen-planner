import { beforeEach, describe, expect, test, vi } from 'vitest'

const visible = vi.hoisted(() => vi.fn())
const deleted = vi.hoisted(() => vi.fn())
const remove = vi.hoisted(() => vi.fn(() => ({ eq: deleted })))
const selectEq = vi.hoisted(() => vi.fn(() => visible()))
const select = vi.hoisted(() => vi.fn(() => ({ eq: selectEq })))
vi.mock('../../src/lib/db', () => ({ db: { from: () => ({ delete: remove, select }) } }))

const { deleteClient } = await import('../../src/admin/clients/api')

describe('deleteClient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    deleted.mockResolvedValue({ error: null })
  })

  test('succeeds when the client is gone afterwards and fails when it is still visible, so nothing marked is not reported as deleted', async () => {
    visible.mockResolvedValue({ data: [], error: null })
    await expect(deleteClient('k1')).resolves.toBeUndefined()
    expect(deleted).toHaveBeenCalledWith('id', 'k1')
    expect(select).toHaveBeenCalledWith('id')
    expect(selectEq).toHaveBeenCalledWith('id', 'k1')
    visible.mockResolvedValue({ data: [{ id: 'k1' }], error: null })
    await expect(deleteClient('k1')).rejects.toThrow('Nie udało się usunąć klienta — brak uprawnień.')
  })

  test('shows the database message when projects still use the client', async () => {
    deleted.mockResolvedValue({ error: { code: '23503', message: 'Klient ma projekty — najpierw usuń jego projekty.' } })
    await expect(deleteClient('k1')).rejects.toThrow('Klient ma projekty — najpierw usuń jego projekty.')
    expect(select).not.toHaveBeenCalled()
  })
})
