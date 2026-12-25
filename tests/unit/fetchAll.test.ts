import { expect, test, vi } from 'vitest'
import { fetchAll } from '../../src/lib/fetchAll'

const rows = (n: number, start = 0) => Array.from({ length: n }, (_, i) => start + i)

test('concatenates chunks in order until a short chunk', async () => {
  const chunks = [rows(1000), rows(1000, 1000), rows(5, 2000)]
  const page = vi.fn(async () => ({ data: chunks.shift()!, error: null }))
  const all = await fetchAll(page)
  expect(all).toHaveLength(2005)
  expect(all[1500]).toBe(1500)
  expect(page.mock.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
})

test('stops after a short first chunk', async () => {
  const page = vi.fn(async () => ({ data: rows(3), error: null }))
  expect(await fetchAll(page)).toEqual([0, 1, 2])
  expect(page).toHaveBeenCalledTimes(1)
})

test('rejects with the error of a later chunk', async () => {
  const error = { code: '42501', message: 'boom' }
  const page = vi.fn()
    .mockResolvedValueOnce({ data: rows(1000), error: null })
    .mockResolvedValueOnce({ data: null, error })
  await expect(fetchAll(page)).rejects.toBe(error)
})
