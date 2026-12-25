import type { PointerEvent } from 'react'

type Props = {
  onPointerDown(event: PointerEvent<HTMLElement>): void
  onPointerMove(event: PointerEvent<HTMLElement>): void
  onPointerUp(event: PointerEvent<HTMLElement>): void
  onPointerCancel(): void
  onDoubleClick(): void
}

export default function ResizeHandle(handlers: Props) {
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Zmień wysokość"
      title="Przeciągnij, aby zmienić wysokość; dwuklik przywraca"
      className="flex h-4 cursor-ns-resize touch-none items-center justify-center"
      {...handlers}
    >
      <span aria-hidden className="h-1 w-12 rounded-full bg-slad" />
    </div>
  )
}
