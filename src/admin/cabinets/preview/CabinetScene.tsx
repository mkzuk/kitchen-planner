import { Bounds, Edges, OrbitControls } from '@react-three/drei'
import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CylinderGeometry, MeshStandardMaterial, type InstancedMesh } from 'three'
import type { CabinetModel, Part, PartRole } from '../model/cabinetModel'
import type { CabinetLegs } from '../model/legs'
import { legMatrices } from './legMatrices'

export const SCALE = 0.001

const ROLE_COLOR: Record<Exclude<PartRole, 'front'>, string> = {
  carcass: '#e7d9bf',
  shelf: '#eadfc6',
  back: '#cbb894',
  drawer: '#f1e8d8',
  drawer_side: '#a9b1b9',
}

function readThemeColor(name: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

export function useThemeColors() {
  const read = () => ({ accent: readThemeColor('--color-akcent', '#2f5a4b'), edge: readThemeColor('--color-drewno', '#1d2621') })
  const [colors, setColors] = useState(read)
  useEffect(() => {
    const observer = new MutationObserver(() => setColors(read()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])
  return colors
}

export function Board({ part, accent, edge, transparentFronts, color }: { part: Part; accent: string; edge: string; transparentFronts: boolean; color?: string }) {
  const [w, h, d] = part.size
  const [x, y, z] = part.origin
  if (w <= 0 || h <= 0 || d <= 0) return null
  const front = part.role === 'front'
  const opacity = front && transparentFronts ? 0.18 : 1
  return (
    <mesh position={[(x + w / 2) * SCALE, (y + h / 2) * SCALE, (z + d / 2) * SCALE]}>
      <boxGeometry args={[w * SCALE, h * SCALE, d * SCALE]} />
      <meshStandardMaterial key={opacity < 1 ? 'see-through' : 'solid'} color={color ?? (front ? accent : ROLE_COLOR[part.role as Exclude<PartRole, 'front'>])} transparent={opacity < 1} opacity={opacity} depthWrite={opacity === 1} />
      <Edges color={front && !color ? accent : edge} threshold={15} />
    </mesh>
  )
}

const LEG_GEOMETRY = new CylinderGeometry(0.5, 0.5, 1, 16)
const LEG_MATERIAL = new MeshStandardMaterial({ color: '#3a3a3a' })

export function Legs({ legs }: { legs: CabinetLegs }) {
  const ref = useRef<InstancedMesh>(null)
  const invalidate = useThree((s) => s.invalidate)
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    legMatrices(legs, SCALE).forEach((m, i) => mesh.setMatrixAt(i, m))
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingBox()
    mesh.computeBoundingSphere()
    invalidate()
  }, [legs, invalidate])
  // Shared geometry and material: dispose={null} keeps unmounting from freeing them for the other cabinets.
  return <instancedMesh key={legs.at.length} ref={ref} args={[LEG_GEOMETRY, LEG_MATERIAL, legs.at.length]} dispose={null} raycast={() => null} />
}

export default function CabinetScene({ model, transparentFronts, label, colors, legs }: { model: CabinetModel; transparentFronts: boolean; label: string; colors?: (string | undefined)[]; legs?: CabinetLegs | null }) {
  const { accent, edge } = useThemeColors()
  const sides = model.parts.filter((p) => p.name === 'Bok')
  const width = sides.length ? sides[1].origin[0] + sides[1].size[0] : Math.max(...model.parts.map((p) => p.origin[0] + p.size[0]))
  const zs = model.parts.flatMap((p) => [p.origin[2], p.origin[2] + p.size[2]])
  const [z0, z1] = sides.length ? [0, sides[0].size[2]] : [Math.min(...zs), Math.max(...zs)]
  const depth = z1 - z0
  const H = model.height_mm
  const lift = legs?.height_mm ?? 0
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  return (
    <div role="img" aria-label={`${label} — model 3D, ${width} × ${H} × ${depth} mm`} className="h-full w-full">
      <Canvas frameloop="demand" dpr={[1, 1.5]} camera={{ position: [1.4, 1.1, 2.4], fov: 32 }}>
        <ambientLight intensity={0.9} />
        <directionalLight position={[2, 3, 2.5]} intensity={1.4} />
        <directionalLight position={[-2, 1, -1]} intensity={0.4} />
        <Bounds key={`${width}x${H}x${depth}x${lift}`} fit clip observe margin={1.6}>
          <group position={[(-width / 2) * SCALE, ((lift - H) / 2) * SCALE, (-(z0 + z1) / 2) * SCALE]}>
            {model.parts.map((part, i) => (
              <Board key={`${i}-${part.role}`} part={part} accent={accent} edge={edge} transparentFronts={transparentFronts} color={colors?.[i]} />
            ))}
            {legs && <Legs legs={legs} />}
          </group>
        </Bounds>
        <OrbitControls makeDefault enablePan={false} enableDamping={!reduceMotion} />
      </Canvas>
    </div>
  )
}
