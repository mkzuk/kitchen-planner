export type Wall = 'north' | 'east' | 'south' | 'west'
export type Room = { width_mm: number; length_mm: number }
export type Box = { width_mm: number; depth_mm: number }
export type Placement = { wall: Wall; offset_mm: number }
export const UPPER_BOTTOM_MM = 1450

export type Layer = 'floor' | 'upper' | 'tall' | 'topper' | 'overhead'
export type Placed = Placement & Box & { layer: Layer }
export type Footprint = { x: number; y: number; w: number; h: number; rotation: number; anchor: [number, number] }

export const WALLS: Wall[] = ['north', 'east', 'south', 'west']
export const WALL_LABELS: Record<Wall, string> = { north: 'A', east: 'B', south: 'C', west: 'D' }

export const wallLength = (wall: Wall, room: Room) => (wall === 'north' || wall === 'south' ? room.width_mm : room.length_mm)

export function clampToRoom<T extends { cabinet_id: string; wall: Wall | null; offset_mm: number | null; width_mm?: number | null }>(items: T[], room: Room, boxes: Map<string, Box>): T[] {
  return items.map((i) => {
    const c = boxes.get(i.cabinet_id)
    if (!c || !i.wall || i.offset_mm === null) return i
    return { ...i, offset_mm: Math.max(0, Math.min(i.offset_mm, wallLength(i.wall, room) - (i.width_mm ?? c.width_mm))) }
  })
}

export function footprintAt(anchor: [number, number], rotation: number, { width_mm: w, depth_mm: d }: Box): Footprint {
  const [ax, ay] = anchor
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)
  const corners = [[0, 0], [w, 0], [0, d], [w, d]].map(([u, v]) => [ax + u * cos + v * sin, ay - u * sin + v * cos])
  const xs = corners.map((c) => Math.round(c[0]))
  const ys = corners.map((c) => Math.round(c[1]))
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, rotation, anchor }
}

export function footprint({ wall, offset_mm: o }: Placement, { width_mm: w, depth_mm: d }: Box, room: Room): Footprint {
  const W = room.width_mm
  const L = room.length_mm
  switch (wall) {
    case 'north':
      return { x: o, y: 0, w, h: d, rotation: 0, anchor: [o, 0] }
    case 'east':
      return { x: W - d, y: o, w: d, h: w, rotation: -Math.PI / 2, anchor: [W, o] }
    case 'south':
      return { x: W - o - w, y: L - d, w, h: d, rotation: Math.PI, anchor: [W - o, L] }
    case 'west':
      return { x: 0, y: L - o - w, w: d, h: w, rotation: Math.PI / 2, anchor: [0, L - o] }
  }
}

const clampOffset = (offset: number, wall: Wall, box: Box, room: Room) =>
  Math.round(Math.max(0, Math.min(offset, wallLength(wall, room) - box.width_mm)))

export function snapToWall([px, py]: [number, number], box: Box, room: Room): Placement {
  const distances: [Wall, number][] = [
    ['north', py],
    ['east', room.width_mm - px],
    ['south', room.length_mm - py],
    ['west', px],
  ]
  const wall = distances.reduce((best, next) => (next[1] < best[1] ? next : best))[0]
  const along = { north: px, east: py, south: room.width_mm - px, west: room.length_mm - py }[wall]
  return { wall, offset_mm: clampOffset(along - box.width_mm / 2, wall, box, room) }
}

// Overhead cabinets hang above the tall ones, so only they collide with each other.
const collides = (a: Layer, b: Layer) => a === b || (a !== 'overhead' && b !== 'overhead' && (a === 'tall' || b === 'tall'))
const intersects = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

export type Rect = { x: number; y: number; w: number; h: number }

export function autoPlace(box: Box & { layer: Layer }, placed: Placed[], room: Room, obstacles: Rect[] = []): Placement {
  const others: Rect[] = [...placed.filter((p) => collides(p.layer, box.layer)).map((p) => footprint(p, p, room)), ...(box.layer === 'upper' || box.layer === 'overhead' ? [] : obstacles)]
  for (const wall of WALLS) {
    const ends = others.map((r) => ({ north: r.x + r.w, east: r.y + r.h, south: room.width_mm - r.x, west: room.length_mm - r.y })[wall])
    for (const offset of [0, ...ends].sort((a, b) => a - b)) {
      if (offset < 0 || offset + box.width_mm > wallLength(wall, room)) continue
      const candidate = footprint({ wall, offset_mm: offset }, box, room)
      if (!others.some((r) => intersects(candidate, r))) return { wall, offset_mm: Math.round(offset) }
    }
  }
  return { wall: 'north', offset_mm: 0 }
}

export function overlapping(items: (Placed | null)[], room: Room): Set<number> {
  return overlappingRects(items.map((p) => (p ? { rect: footprint(p, p, room), layer: p.layer } : null)))
}

export function overlappingRects(items: ({ rect: Rect; layer: Layer } | null)[]): Set<number> {
  const result = new Set<number>()
  items.forEach((a, i) => {
    items.forEach((b, j) => {
      if (j <= i || !a || !b || !collides(a.layer, b.layer)) return
      if (intersects(a.rect, b.rect)) result.add(i).add(j)
    })
  })
  return result
}

export const MIN_PASSAGE_MM = 900

export type Passage = {
  mm: number
  between: { kind: 'wall'; wall: Wall } | { kind: 'cabinet'; key: number }
  from: [number, number]
  to: [number, number]
}

function nearestAlong(a0: number, a1: number, b0: number, b1: number): [number, number] {
  if (b0 >= a1) return [a1, b0]
  if (a0 >= b1) return [a0, b1]
  const mid = (Math.max(a0, b0) + Math.min(a1, b1)) / 2
  return [mid, mid]
}

export const TOUCH_MM = 50

function islandPassages(island: Rect, floorRects: (Rect & { key: number })[], room: Room): Passage[] {
  const { x, y, w, h } = island
  const cx = x + w / 2
  const cy = y + h / 2
  const walls: [Wall, Passage][] = [
    ['north', { mm: y, between: { kind: 'wall', wall: 'north' }, from: [cx, y], to: [cx, 0] }],
    ['east', { mm: room.width_mm - x - w, between: { kind: 'wall', wall: 'east' }, from: [x + w, cy], to: [room.width_mm, cy] }],
    ['south', { mm: room.length_mm - y - h, between: { kind: 'wall', wall: 'south' }, from: [cx, y + h], to: [cx, room.length_mm] }],
    ['west', { mm: x, between: { kind: 'wall', wall: 'west' }, from: [x, cy], to: [0, cy] }],
  ]
  const bySide = new Map(walls.filter(([, p]) => p.mm > TOUCH_MM))
  for (const r of floorRects) {
    const gapX = Math.max(r.x - (x + w), x - (r.x + r.w))
    const gapY = Math.max(r.y - (y + h), y - (r.y + r.h))
    const [fx, tx] = nearestAlong(x, x + w, r.x, r.x + r.w)
    const [fy, ty] = nearestAlong(y, y + h, r.y, r.y + r.h)
    const side: Wall = gapY >= gapX ? (r.y + r.h / 2 < cy ? 'north' : 'south') : r.x + r.w / 2 > cx ? 'east' : 'west'
    const passage: Passage = { mm: Math.max(gapX, gapY, 0), between: { kind: 'cabinet', key: r.key }, from: [fx, fy], to: [tx, ty] }
    const best = bySide.get(side)
    if (!best || passage.mm < best.mm) bySide.set(side, passage)
  }
  return [...bySide.values()].sort((a, b) => a.mm - b.mm)
}

export const narrowPassages = (island: Rect, floorRects: (Rect & { key: number })[], room: Room): Passage[] =>
  islandPassages(island, floorRects, room).filter((p) => p.mm < MIN_PASSAGE_MM)

export const narrowestPassage = (island: Rect, floorRects: (Rect & { key: number })[], room: Room): Passage | null =>
  islandPassages(island, floorRects, room)[0] ?? null

const METRES_PER_MM = 0.001

export const sceneToRoom = (point: { x: number; z: number }, room: Room): [number, number] => [
  Math.round(point.x / METRES_PER_MM + room.width_mm / 2),
  Math.round(point.z / METRES_PER_MM + room.length_mm / 2),
]

export const SNAP_MM = 100

const ZONES: Record<Layer, ('floor' | 'wall')[]> = { floor: ['floor'], tall: ['floor', 'wall'], upper: ['wall'], topper: [], overhead: ['wall'] }

function alongWall(wall: Wall, r: Rect, depth: number, room: Room): [number, number] | null {
  const W = room.width_mm
  const L = room.length_mm
  switch (wall) {
    case 'north':
      return r.y < depth ? [r.x, r.x + r.w] : null
    case 'east':
      return r.x + r.w > W - depth ? [r.y, r.y + r.h] : null
    case 'south':
      return r.y + r.h > L - depth ? [W - r.x - r.w, W - r.x] : null
    case 'west':
      return r.x < depth ? [L - r.y - r.h, L - r.y] : null
  }
}

export function snapToNeighbours(placement: Placement, box: Box, layer: Layer, others: { rect: Rect; layer: Layer }[], room: Room): Placement {
  const { wall, offset_mm } = placement
  const max = Math.max(0, wallLength(wall, room) - box.width_mm)
  let best = offset_mm
  let distance = SNAP_MM + 1
  for (const other of others) {
    if (!ZONES[other.layer].some((z) => ZONES[layer].includes(z))) continue
    const span = alongWall(wall, other.rect, box.depth_mm, room)
    if (!span) continue
    for (const candidate of [span[1], span[0] - box.width_mm]) {
      const d = Math.abs(candidate - offset_mm)
      if (candidate >= 0 && candidate <= max && d < distance) {
        best = candidate
        distance = d
      }
    }
  }
  return { wall, offset_mm: distance <= SNAP_MM ? best : offset_mm }
}
