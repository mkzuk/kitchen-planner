import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { usePagination } from '../../src/admin/dictionary/usePagination'

const list = (n: number) => Array.from({ length: n }, (_, i) => i)

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

test('slices pages of 100 by default', () => {
  const { result } = renderHook(() => usePagination(list(250), 'k'))
  expect(result.current).toMatchObject({ page: 1, pageCount: 3, size: 100, from: 1, to: 100, total: 250 })
  expect(result.current.pageItems).toHaveLength(100)
  act(() => result.current.setPage(3))
  expect(result.current).toMatchObject({ page: 3, from: 201, to: 250 })
  expect(result.current.pageItems).toEqual(list(250).slice(200))
})

test('clamps the page size to 1-1000 and persists it', () => {
  const { result } = renderHook(() => usePagination(list(10), 'k'))
  act(() => result.current.setSize(0))
  expect(result.current.size).toBe(1)
  act(() => result.current.setSize(5000))
  expect(result.current.size).toBe(1000)
  act(() => result.current.setSize(25))
  expect(localStorage.getItem('k')).toBe('25')
  expect(renderHook(() => usePagination(list(10), 'k')).result.current.size).toBe(25)
})

test('falls back to 100 when storage fails or holds junk', () => {
  localStorage.setItem('k', 'abc')
  expect(renderHook(() => usePagination(list(10), 'k')).result.current.size).toBe(100)
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
  const { result } = renderHook(() => usePagination(list(10), 'k'))
  expect(result.current.size).toBe(100)
  act(() => result.current.setSize(20))
  expect(result.current.size).toBe(20)
})

test('adding or removing rows keeps the page, a new filter or page size returns to page 1', () => {
  localStorage.setItem('k', '25')
  const { result, rerender } = renderHook(({ n, filter }) => usePagination(list(n), 'k', filter), { initialProps: { n: 120, filter: '' } })
  act(() => result.current.setPage(3))
  rerender({ n: 119, filter: '' })
  expect(result.current.page).toBe(3)
  rerender({ n: 121, filter: '' })
  expect(result.current.page).toBe(3)
  rerender({ n: 40, filter: '' })
  expect(result.current.page).toBe(2)
  rerender({ n: 40, filter: 'szafka' })
  expect(result.current.page).toBe(1)
  act(() => result.current.setPage(2))
  act(() => result.current.setSize(10))
  expect(result.current.page).toBe(1)
})

test('reports an empty list as 0 of 0 on one page', () => {
  const { result } = renderHook(() => usePagination(list(0), 'k'))
  expect(result.current).toMatchObject({ page: 1, pageCount: 1, from: 0, to: 0, total: 0, pageItems: [] })
})
