import { useState } from 'react'

export const DEFAULT_PAGE_SIZE = 100
export const MAX_PAGE_SIZE = 1000

export const clampSize = (n: number) => Math.min(MAX_PAGE_SIZE, Math.max(1, Math.round(n)))

function readSize(key: string): number {
  try {
    const n = Number(localStorage.getItem(key))
    return Number.isFinite(n) && n >= 1 ? clampSize(n) : DEFAULT_PAGE_SIZE
  } catch {
    return DEFAULT_PAGE_SIZE
  }
}

export function usePagination<T>(items: T[], storageKey: string, filterKey = '') {
  const [size, setSizeState] = useState(() => readSize(storageKey))
  const [at, setAt] = useState({ page: 1, filterKey })
  const total = items.length
  const pageCount = Math.max(1, Math.ceil(total / size))
  const page = at.filterKey === filterKey ? Math.min(at.page, pageCount) : 1
  const start = (page - 1) * size

  function setPage(n: number) {
    setAt({ page: Math.min(pageCount, Math.max(1, n)), filterKey })
  }

  function setSize(n: number) {
    const next = clampSize(n)
    setSizeState(next)
    setAt({ page: 1, filterKey })
    try {
      localStorage.setItem(storageKey, String(next))
    } catch {
      return
    }
  }

  return {
    pageItems: items.slice(start, start + size),
    page,
    pageCount,
    size,
    from: total === 0 ? 0 : start + 1,
    to: Math.min(total, start + size),
    total,
    setPage,
    setSize,
  }
}
