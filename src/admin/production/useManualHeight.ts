import { useState, type PointerEvent, type RefObject } from 'react'

const MIN_HEIGHT = 160

function stored(key: string): number | null {
  try {
    const value = Number(localStorage.getItem(key))
    return value >= MIN_HEIGHT ? value : null
  } catch {
    return null
  }
}

function store(key: string, value: number | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, String(value))
  } catch {
    // browser storage may be unavailable
  }
}

export function useManualHeight(key: string, ref: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState<number | null>(() => stored(key))
  const [drag, setDrag] = useState<{ pointerId: number; startY: number; startHeight: number } | null>(null)

  const handle = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (!event.isPrimary || event.button !== 0 || !ref.current) return
      event.preventDefault()
      event.currentTarget.setPointerCapture?.(event.pointerId)
      setDrag({ pointerId: event.pointerId, startY: event.clientY, startHeight: height ?? ref.current.offsetHeight })
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (!drag || event.pointerId !== drag.pointerId) return
      setHeight(Math.max(MIN_HEIGHT, Math.round(drag.startHeight + event.clientY - drag.startY)))
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      if (!drag || event.pointerId !== drag.pointerId) return
      const next = Math.max(MIN_HEIGHT, Math.round(drag.startHeight + event.clientY - drag.startY))
      setDrag(null)
      setHeight(next)
      store(key, next)
    },
    onPointerCancel() {
      setDrag(null)
    },
    onDoubleClick() {
      setHeight(null)
      store(key, null)
    },
  }
  return { height, handle }
}
