import { beforeEach, describe, expect, test, vi } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/db', () => ({ db: { rpc } }))

const { loadOffsetDays } = await import('../../src/admin/production/api')

describe('loadOffsetDays', () => {
  beforeEach(() => rpc.mockReset())

  test('reads the configured offset and falls back to one day only without a value', async () => {
    rpc.mockResolvedValue({ data: 2, error: null })
    expect(await loadOffsetDays()).toBe(2)
    expect(rpc).toHaveBeenCalledWith('stage_offset_days')
    rpc.mockResolvedValue({ data: null, error: null })
    expect(await loadOffsetDays()).toBe(1)
    rpc.mockResolvedValue({ data: null, error: { message: 'boom', code: '42501' } })
    await expect(loadOffsetDays()).rejects.toThrow()
  })
})
