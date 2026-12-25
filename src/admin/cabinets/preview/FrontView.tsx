import type { CabinetModel } from '../model/cabinetModel'
import type { CabinetLegs } from '../model/legs'

export default function FrontView({ model, label, legs }: { model: CabinetModel; label: string; legs?: CabinetLegs | null }) {
  const sides = model.parts.filter((p) => p.name === 'Bok')
  const width = sides.length ? sides[1].origin[0] + sides[1].size[0] : Math.max(...model.parts.map((p) => p.origin[0] + p.size[0]))
  const H = model.height_mm
  const flip = (y: number, h: number) => H - y - h
  const pad = 20
  const fronts = model.parts.filter((p) => p.role === 'front')
  const shelves = model.parts.filter((p) => p.role === 'shelf')
  const legHeight = legs?.height_mm ?? 0
  const legXs = [...new Set(legs?.at.map(([x]) => x))]

  return (
    <svg role="img" aria-label={`${label} — widok z przodu`} viewBox={`${-pad} ${-pad} ${width + 2 * pad} ${H + legHeight + 2 * pad}`} className="h-full w-full">
      {legs &&
        legXs.map((x) => <rect key={`l${x}`} data-leg x={x - legs.diameter_mm / 2} y={H} width={legs.diameter_mm} height={legHeight} fill="var(--color-drewno)" />)}
      <rect x={0} y={0} width={width} height={H} fill="var(--color-bez)" stroke="var(--color-drewno)" strokeWidth={4} />
      {shelves.map((p, i) => (
        <line key={`s${i}`} x1={p.origin[0]} x2={p.origin[0] + p.size[0]} y1={flip(p.origin[1], p.size[1] / 2)} y2={flip(p.origin[1], p.size[1] / 2)} stroke="var(--color-drewno-jasne)" strokeWidth={4} strokeDasharray="16 10" />
      ))}
      {fronts.map((p, i) => (
        <rect
          key={`f${i}`}
          x={p.origin[0]}
          y={flip(p.origin[1], p.size[1])}
          width={p.size[0]}
          height={p.size[1]}
          rx={4}
          fill="var(--color-akcent)"
          fillOpacity={p.name === 'Drzwi' ? 0.12 : 0.22}
          stroke="var(--color-akcent)"
          strokeWidth={4}
        />
      ))}
    </svg>
  )
}
