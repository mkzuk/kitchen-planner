import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { IslandSide, Rect } from '../model/island'
import { wallLength, WALL_LABELS, type Box, type Footprint, type Layer, type Passage, type Placement, type Room, type Wall } from '../model/room'

export type PlanItem = {
  key: number
  number: number
  label: string
  box: Box
  layer: Layer
  placement: Placement | null
  rect: Footprint | null
  overlap: boolean
  host_layer?: Layer
}
export type PlanTarget = Placement | { island_side: IslandSide }
export type PlanIsland = { bounds: Rect; center: [number, number]; rotation: 0 | 90; overlap: boolean; empty: boolean }

const SIDE_GAP_MM = 230
const BAND_MM = 150

function sideLabels(island: PlanIsland): [string, number, number][] {
  const { x, y, w, h } = island.bounds
  const top: [number, number] = [x + w / 2, y - SIDE_GAP_MM]
  const right: [number, number] = [x + w + SIDE_GAP_MM, y + h / 2]
  const bottom: [number, number] = [x + w / 2, y + h + SIDE_GAP_MM]
  const left: [number, number] = [x - SIDE_GAP_MM, y + h / 2]
  const at = island.rotation === 90 ? { a: right, b: bottom, c: left, d: top } : { a: top, b: right, c: bottom, d: left }
  return (['a', 'b', 'c', 'd'] as const).map((side) => [side, ...at[side]])
}

const PAD = 200
const NUDGE_MM = 50
const CLICK_SLOP_PX = 4

const ALONG_WALL: Record<Wall, Record<string, number>> = {
  north: { ArrowRight: 1, ArrowLeft: -1 },
  east: { ArrowDown: 1, ArrowUp: -1 },
  south: { ArrowLeft: 1, ArrowRight: -1 },
  west: { ArrowUp: 1, ArrowDown: -1 },
}

const INTO_ROOM: Record<Wall, [number, number]> = { north: [0, 1], east: [-1, 0], south: [0, -1], west: [1, 0] }

const DRAW_ORDER: Record<Layer, number> = { floor: 0, tall: 0, upper: 1, topper: 2, overhead: 3 }
const FILL: Record<Layer, string> = { floor: 'var(--color-bez)', tall: 'var(--color-slad)', upper: 'transparent', topper: 'transparent', overhead: 'transparent' }

export default function RoomPlan({ room, items, island, readOnly, onChange, onMoveIsland, onRotateIsland, narrowPassages, dockAt, placeAt, highlightedKey, selectedKey, onHover, onSelect }: {
  room: Room
  items: PlanItem[]
  island: PlanIsland | null
  readOnly: boolean
  onChange: (key: number, target: PlanTarget) => void
  onMoveIsland: (center: [number, number]) => void
  onRotateIsland: () => void
  narrowPassages: Passage[]
  dockAt: (point: [number, number], item: PlanItem) => IslandSide | null
  placeAt: (point: [number, number], item: PlanItem) => Placement
  highlightedKey: number | null
  selectedKey: number | null
  onHover: (key: number | null) => void
  onSelect: (key: number | null) => void
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [dragging, setDragging] = useState<PlanItem | null>(null)
  const [islandGrab, setIslandGrab] = useState<[number, number] | null>(null)
  const press = useRef<{ key: number; x: number; y: number; moved: boolean } | null>(null)
  const W = room.width_mm
  const L = room.length_mm
  const vb = { x: -PAD, y: -PAD, w: W + 2 * PAD, h: L + 2 * PAD }

  function toMm(event: PointerEvent): [number, number] {
    const r = svgRef.current!.getBoundingClientRect()
    const scale = Math.min(r.width / vb.w, r.height / vb.h) || 1
    const left = r.left + (r.width - vb.w * scale) / 2
    const top = r.top + (r.height - vb.h * scale) / 2
    return [vb.x + (event.clientX - left) / scale, vb.y + (event.clientY - top) / scale]
  }

  function move(event: PointerEvent) {
    const point = toMm(event)
    if (islandGrab) return onMoveIsland([point[0] - islandGrab[0], point[1] - islandGrab[1]])
    if (!dragging) return
    const p = press.current
    if (p && !p.moved) {
      if (Math.hypot(event.clientX - p.x, event.clientY - p.y) < CLICK_SLOP_PX) return
      p.moved = true
    }
    const side = dockAt(point, dragging)
    onChange(dragging.key, side ? { island_side: side } : placeAt(point, dragging))
  }

  const stop = () => {
    press.current = null
    setDragging(null)
    setIslandGrab(null)
  }

  function nudgeIsland(event: KeyboardEvent) {
    const step = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key]
    if (!step || readOnly || !island) return
    event.preventDefault()
    onMoveIsland([island.center[0] + step[0] * NUDGE_MM, island.center[1] + step[1] * NUDGE_MM])
  }

  function nudge(item: PlanItem, event: KeyboardEvent) {
    if (!item.placement) return
    const placement = item.placement
    const direction = ALONG_WALL[placement.wall][event.key]
    if (!direction || readOnly) return
    event.preventDefault()
    const step = direction * NUDGE_MM
    const max = Math.max(0, wallLength(placement.wall, room) - item.box.width_mm)
    onChange(item.key, { wall: placement.wall, offset_mm: Math.max(0, Math.min(max, placement.offset_mm + step)) })
  }

  const label = (text: string, x: number, y: number, turn = 0) => (
    <text x={x} y={y} transform={turn ? `rotate(${turn}, ${x}, ${y})` : undefined} textAnchor="middle" dominantBaseline="middle" fontSize={130} fontWeight={700} fill="var(--color-drewno-jasne)">
      {text}
    </text>
  )

  return (
    <div role="group" aria-label="Plan pomieszczenia" className="rounded-lg border border-slad bg-pole p-2">
      <svg
        ref={svgRef}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        className="h-auto max-h-[480px] w-full touch-none select-none"
        onPointerMove={move}
        onPointerDown={(event) => {
          if (!(event.target as Element).closest('[data-cabinet]')) onSelect(null)
        }}
        onPointerUp={() => {
          if (press.current && !press.current.moved) onSelect(press.current.key)
          stop()
        }}
        onPointerLeave={stop}
      >
        <rect x={0} y={0} width={W} height={L} fill="var(--color-bez-jasny)" stroke="var(--color-drewno)" strokeWidth={30} />
        {label(`${WALL_LABELS.north} · ${W} mm`, W / 2, -PAD / 2)}
        {label(`${WALL_LABELS.east} · ${L} mm`, W + PAD / 2, L / 2, 90)}
        {label(WALL_LABELS.south, W / 2, L + PAD / 2)}
        {label(`${WALL_LABELS.west}`, -PAD / 2, L / 2)}
        {island && (
          <g
            role="button"
            tabIndex={readOnly ? -1 : 0}
            aria-label="Wyspa"
            className={readOnly ? '' : 'cursor-move focus:outline-none [&:focus>rect]:stroke-[var(--color-drewno)]'}
            onPointerDown={(event) => {
              if (readOnly) return
              event.preventDefault()
              svgRef.current?.setPointerCapture?.(event.pointerId)
              const [px, py] = toMm(event)
              setIslandGrab([px - island.center[0], py - island.center[1]])
            }}
            onKeyDown={nudgeIsland}
          >
            <rect
              x={island.bounds.x - BAND_MM}
              y={island.bounds.y - BAND_MM}
              width={island.bounds.w + 2 * BAND_MM}
              height={island.bounds.h + 2 * BAND_MM}
              rx={30}
              fill="var(--color-akcent)"
              fillOpacity={0.08}
              stroke={island.overlap ? 'var(--color-blad)' : 'var(--color-akcent)'}
              strokeWidth={20}
              strokeDasharray="80 50"
            />
            {readOnly ? (
              <text x={island.bounds.x + island.bounds.w / 2} y={island.bounds.y - 340} textAnchor="middle" fontSize={110} fontWeight={700} fill="var(--color-akcent)">
                Wyspa
              </text>
            ) : (
              <g data-testid="island-handle" className="cursor-move">
                <rect
                  x={island.bounds.x + island.bounds.w / 2 - 330}
                  y={island.bounds.y - 470}
                  width={660}
                  height={170}
                  rx={85}
                  fill="var(--color-bez-jasny)"
                  stroke="var(--color-akcent)"
                  strokeWidth={16}
                />
                <text x={island.bounds.x + island.bounds.w / 2} y={island.bounds.y - 385} textAnchor="middle" dominantBaseline="middle" fontSize={110} fontWeight={700} fill="var(--color-akcent)">
                  ✥ Wyspa
                </text>
              </g>
            )}
            {sideLabels(island).map(([side, lx, ly]) => (
              <text
                key={side}
                data-testid={`island-side-${side}`}
                x={lx}
                y={ly}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={100}
                fontWeight={700}
                fill="var(--color-akcent)"
              >
                {side.toUpperCase()}
              </text>
            ))}
            {island.empty && (
              <text
                x={island.bounds.x + island.bounds.w / 2}
                y={island.bounds.y + island.bounds.h / 2}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={70}
                fill="var(--color-akcent)"
              >
                Przeciągnij tu szafki dolne
              </text>
            )}
          </g>
        )}
        {island && !readOnly && (
          <g
            role="button"
            tabIndex={0}
            aria-label="Obróć wyspę"
            className="cursor-pointer focus:outline-none [&:focus>circle]:stroke-[var(--color-drewno)]"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={onRotateIsland}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              onRotateIsland()
            }}
          >
            <circle cx={island.bounds.x + island.bounds.w / 2 + 440} cy={island.bounds.y - 385} r={85} fill="var(--color-bez-jasny)" stroke="var(--color-akcent)" strokeWidth={16} />
            <text x={island.bounds.x + island.bounds.w / 2 + 440} y={island.bounds.y - 385} textAnchor="middle" dominantBaseline="central" fontSize={120} fontWeight={700} fill="var(--color-akcent)">
              ⟳
            </text>
          </g>
        )}
        {[...items].sort((a, b) => DRAW_ORDER[a.layer] - DRAW_ORDER[b.layer]).map((item) => {
          if (!item.rect) return null
          const f = item.rect
          const [dx, dy] = item.placement ? INTO_ROOM[item.placement.wall] : [0, 0]
          const shift = (item.layer === 'upper' || item.layer === 'overhead' ? -0.25 : item.layer === 'topper' ? 0 : 0.15) * item.box.depth_mm
          const along = item.layer === 'topper' ? (item.host_layer === 'upper' ? 0.3 : -0.3) * item.box.width_mm : 0
          const labelX = f.x + f.w / 2 + dx * shift + Math.cos(f.rotation) * along
          const labelY = f.y + f.h / 2 + dy * shift - Math.sin(f.rotation) * along
          const marked = selectedKey === item.key || highlightedKey === item.key
          return (
            <g
              key={item.key}
              role="button"
              tabIndex={readOnly ? -1 : 0}
              aria-label={`Szafka ${item.number}: ${item.label}`}
              data-cabinet
              data-selected={selectedKey === item.key}
              onPointerEnter={() => onHover(item.key)}
              onPointerLeave={() => onHover(null)}
              className={readOnly ? 'cursor-pointer' : 'cursor-grab focus:outline-none [&:focus>rect]:stroke-[var(--color-akcent)] [&:focus>rect]:[stroke-width:40]'}
              onPointerDown={(event) => {
                press.current = { key: item.key, x: event.clientX, y: event.clientY, moved: false }
                if (readOnly || item.layer === 'topper') return
                event.preventDefault()
                svgRef.current?.setPointerCapture?.(event.pointerId)
                setDragging(item)
              }}
              onKeyDown={(event) => nudge(item, event)}
            >
              <rect
                x={f.x}
                y={f.y}
                width={f.w}
                height={f.h}
                rx={12}
                fill={FILL[item.layer]}
                fillOpacity={dragging?.key === item.key ? 0.7 : 1}
                stroke={
                  marked ? 'var(--color-akcent)' : item.overlap ? 'var(--color-blad)' : item.layer === 'upper' ? 'var(--color-akcent)' : 'var(--color-drewno)'
                }
                strokeWidth={selectedKey === item.key ? 50 : highlightedKey === item.key ? 36 : item.overlap ? 30 : 16}
                strokeDasharray={item.layer === 'upper' ? '60 40' : item.layer === 'topper' ? '15 30' : item.layer === 'overhead' ? '100 30 15 30' : undefined}
              />
              <text x={labelX} y={labelY} textAnchor="middle" dominantBaseline="middle" fontSize={140} fill="var(--color-drewno)">
                {item.number}
              </text>
            </g>
          )
        })}
        {narrowPassages.map((p, i) => (
          <line
            key={i}
            data-testid="narrow-passage"
            x1={p.from[0]}
            y1={p.from[1]}
            x2={p.to[0]}
            y2={p.to[1]}
            stroke="var(--color-blad)"
            strokeWidth={30}
            strokeLinecap="round"
            pointerEvents="none"
          />
        ))}
      </svg>
      <p className="mt-1 text-xs text-drewno-jasne">
        Przeciągnij szafkę — przyklei się do najbliższej ściany albo strony wyspy. Strzałki przesuwają zaznaczoną wzdłuż ściany o 5 cm. Linia przerywana: szafka górna, kropkowana: nadstawka (przesuwa się razem ze swoją szafką).
        {island && !readOnly && ' Wyspę przesuwasz za napis „Wyspa” albo ramkę; strzałki przesuwają ją o 5 cm.'}
      </p>
    </div>
  )
}
