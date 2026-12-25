import type { Box, Footprint, Room } from './room'

export type IslandSide = 'a' | 'b' | 'c' | 'd'
export type Island = { x_mm: number; y_mm: number; rotation: 0 | 90 }
export type IslandMember = { key: number; side: IslandSide; box: Box }
export type Rect = { x: number; y: number; w: number; h: number }
export type IslandWarning = 'end_wider_than_island'
export type IslandLayout = { length_mm: number; depth_mm: number; depth_a_mm: number; at: Map<number, Footprint>; bounds: Rect; warnings: IslandWarning[] }

export const ISLAND_SIDES: IslandSide[] = ['a', 'b', 'c', 'd']
export const SIDE_LABELS: Record<IslandSide, string> = { a: 'A', b: 'B', c: 'C', d: 'D' }

const MIN_OUTLINE_MM = 600

const sum = (boxes: Box[]) => boxes.reduce((s, b) => s + b.width_mm, 0)
const maxDepth = (boxes: Box[]) => boxes.reduce((m, b) => Math.max(m, b.depth_mm), 0)

function turn(f: Footprint, [cx, cy]: [number, number]): Footprint {
  const point = ([x, y]: [number, number]): [number, number] => [cx - (y - cy), cy + (x - cx)]
  const [x1, y1] = point([f.x, f.y])
  const [x2, y2] = point([f.x + f.w, f.y + f.h])
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: f.h, h: f.w, rotation: f.rotation - Math.PI / 2, anchor: point(f.anchor) }
}

export function islandLayout(island: Island, members: IslandMember[]): IslandLayout {
  const side = (s: IslandSide) => members.filter((m) => m.side === s)
  const [a, b, c, d] = ISLAND_SIDES.map(side)
  const length = Math.max(sum(a.map((m) => m.box)), sum(c.map((m) => m.box)))
  const depthA = maxDepth(a.map((m) => m.box))
  const depthC = maxDepth(c.map((m) => m.box))
  const depth = depthA + depthC
  const cx = island.x_mm
  const cy = island.y_mm
  const spine = cy - depth / 2 + depthA
  const at = new Map<number, Footprint>()

  let x = cx - sum(a.map((m) => m.box)) / 2
  for (const m of a) {
    const { width_mm: w, depth_mm: dd } = m.box
    at.set(m.key, { x, y: spine - dd, w, h: dd, rotation: Math.PI, anchor: [x + w, spine] })
    x += w
  }
  x = cx - sum(c.map((m) => m.box)) / 2
  for (const m of c) {
    const { width_mm: w, depth_mm: dd } = m.box
    at.set(m.key, { x, y: spine, w, h: dd, rotation: 0, anchor: [x, spine] })
    x += w
  }
  const right = cx + length / 2
  const left = cx - length / 2
  let y = cy - sum(b.map((m) => m.box)) / 2
  for (const m of b) {
    const { width_mm: w, depth_mm: dd } = m.box
    at.set(m.key, { x: right, y, w: dd, h: w, rotation: Math.PI / 2, anchor: [right, y + w] })
    y += w
  }
  y = cy - sum(d.map((m) => m.box)) / 2
  for (const m of d) {
    const { width_mm: w, depth_mm: dd } = m.box
    at.set(m.key, { x: left - dd, y, w: dd, h: w, rotation: -Math.PI / 2, anchor: [left, y] })
    y += w
  }

  if (island.rotation === 90) for (const [k, f] of at) at.set(k, turn(f, [cx, cy]))

  const rects = [...at.values()]
  const bounds = rects.length
    ? (() => {
        const x0 = Math.min(...rects.map((r) => r.x))
        const y0 = Math.min(...rects.map((r) => r.y))
        return { x: x0, y: y0, w: Math.max(...rects.map((r) => r.x + r.w)) - x0, h: Math.max(...rects.map((r) => r.y + r.h)) - y0 }
      })()
    : { x: cx - MIN_OUTLINE_MM / 2, y: cy - MIN_OUTLINE_MM / 2, w: MIN_OUTLINE_MM, h: MIN_OUTLINE_MM }

  const warnings: IslandWarning[] = depth > 0 && [b, d].some((row) => sum(row.map((m) => m.box)) > depth) ? ['end_wider_than_island'] : []
  return { length_mm: length, depth_mm: depth, depth_a_mm: depthA, at, bounds, warnings }
}

export function nearestSide(island: Island, layout: IslandLayout, [px, py]: [number, number]): IslandSide {
  const dx = px - island.x_mm
  const dy = py - island.y_mm
  const [lx, ly] = island.rotation === 90 ? [dy, -dx] : [dx, dy]
  const half = Math.max(layout.length_mm, MIN_OUTLINE_MM) / 2
  if (lx > half) return 'b'
  if (lx < -half) return 'd'
  return ly < layout.depth_a_mm - layout.depth_mm / 2 ? 'a' : 'c'
}

export const islandOf = (q: { island_x_mm: number | null; island_y_mm: number | null; island_rotation: 0 | 90 }): Island | null =>
  q.island_x_mm === null || q.island_y_mm === null ? null : { x_mm: q.island_x_mm, y_mm: q.island_y_mm, rotation: q.island_rotation }

export function clampIsland(island: Island, layout: IslandLayout, room: Room): Island {
  const b = layout.bounds
  const shift = (start: number, size: number, limit: number) => (size >= limit ? limit / 2 - (start + size / 2) : Math.max(-start, Math.min(0, limit - start - size)))
  return { ...island, x_mm: island.x_mm + shift(b.x, b.w, room.width_mm), y_mm: island.y_mm + shift(b.y, b.h, room.length_mm) }
}
