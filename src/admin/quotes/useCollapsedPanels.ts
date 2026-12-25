import { useState } from 'react'

const KEY = 'editor.collapsed'

export const panelBodyId = (id: string) => `panel-${id}`

function stored(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

function store(ids: Set<string>): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify([...ids]))
    return true
  } catch {
    return false
  }
}

export function useCollapsedPanels() {
  const [collapsed, setCollapsed] = useState(stored)
  const toggle = (id: string) => {
    const next = new Set(collapsed)
    if (!next.delete(id)) next.add(id)
    store(next)
    setCollapsed(next)
  }
  return { isCollapsed: (id: string) => collapsed.has(id), toggle }
}
