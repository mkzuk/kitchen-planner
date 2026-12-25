import { Bounds, OrbitControls } from '@react-three/drei'
import { Canvas, useThree, type RootState } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Box3, BoxGeometry, EdgesGeometry, Plane, Raycaster, Vector2, Vector3, type Intersection, type Object3D } from 'three'
import { Board, Legs, SCALE, useThemeColors } from '../../cabinets/preview/CabinetScene'
import { sceneToRoom, UPPER_BOTTOM_MM, WALLS, type Footprint, type Room, type Wall } from '../model/room'
import type { SceneItem } from './sceneItems'

export { UPPER_BOTTOM_MM }
export type { SceneItem }

const WALL_MM = 60
const CLICK_SLOP_PX = 4
const bottomOf = (item: SceneItem) => item.bottom_mm ?? (item.layer === 'upper' ? UPPER_BOTTOM_MM : 0)
const OUTLINE_GAP_MM = 15
const HIGHLIGHT = '#e8a33d'

type MoveHandler = (key: number, point: [number, number]) => void
type KeyHandler = (key: number | null) => void

function cabinetOf(object: Object3D | null): Object3D | null {
  for (let o = object; o; o = o.parent) if (typeof o.userData.cabinetKey === 'number') return o
  return null
}

function PointerController({ room, onMove, onHover, onSelect }: { room: Room; onMove?: MoveHandler; onHover: KeyHandler; onSelect: KeyHandler }) {
  const { camera, gl, scene, controls, events } = useThree()
  const latest = useRef({ room, onMove, onHover, onSelect })
  latest.current = { room, onMove, onHover, onSelect }

  useEffect(() => {
    const surface = (events.connected as HTMLElement | undefined) ?? gl.domElement
    const raycaster = new Raycaster()
    const plane = new Plane(new Vector3(0, 1, 0), 0)
    const grab = new Vector3()
    const orbit = controls as { enabled: boolean } | null
    let dragging: number | null = null
    let press: { key: number | null; x: number; y: number; moved: boolean } | null = null
    let hovered: number | null = null
    const hover = (key: number | null) => {
      if (key === hovered) return
      hovered = key
      latest.current.onHover(key)
    }

    const aim = (e: PointerEvent) => {
      const r = gl.domElement.getBoundingClientRect()
      raycaster.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera)
    }
    const hitAt = (e: PointerEvent): { cabinet: Object3D; hit: Intersection } | null => {
      aim(e)
      for (const hit of raycaster.intersectObjects(scene.children, true)) {
        const cabinet = cabinetOf(hit.object)
        if (cabinet) return { cabinet, hit }
      }
      return null
    }
    const cabinetAt = (e: PointerEvent) => (hitAt(e)?.cabinet.userData.cabinetKey as number | undefined) ?? null
    const down = (e: PointerEvent) => {
      const found = hitAt(e)
      const key = (found?.cabinet.userData.cabinetKey as number | undefined) ?? null
      press = { key, x: e.clientX, y: e.clientY, moved: false }
      if (!found || key === null || !latest.current.onMove) return
      // Drag in the horizontal plane of the grabbed point, keeping its offset from the cabinet centre.
      plane.constant = -found.hit.point.y
      new Box3().setFromObject(found.cabinet).getCenter(grab).sub(found.hit.point)
      e.stopImmediatePropagation()
      dragging = key
      if (orbit) orbit.enabled = false
      surface.style.cursor = 'grabbing'
    }
    const move = (e: PointerEvent) => {
      if (press && !press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= CLICK_SLOP_PX) press.moved = true
      if (dragging === null) {
        if (press) return
        const key = e.target === gl.domElement ? cabinetAt(e) : null
        hover(key)
        surface.style.cursor = key === null ? '' : latest.current.onMove ? 'grab' : 'pointer'
        return
      }
      if (!press?.moved) return
      aim(e)
      const point = raycaster.ray.intersectPlane(plane, new Vector3())
      if (point) latest.current.onMove?.(dragging, sceneToRoom(point.add(grab), latest.current.room))
    }
    const up = () => {
      if (press && !press.moved) latest.current.onSelect(press.key)
      press = null
      if (dragging === null) return
      dragging = null
      if (orbit) orbit.enabled = true
      surface.style.cursor = ''
    }
    surface.addEventListener('pointerdown', down, { capture: true })
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      surface.removeEventListener('pointerdown', down, { capture: true })
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      surface.style.cursor = ''
      latest.current.onHover(null)
    }
  }, [camera, gl, scene, controls, events])

  return null
}

function Outline({ at, bottom_mm, height_mm, color, strong }: { at: Footprint; bottom_mm: number; height_mm: number; color: string; strong: boolean }) {
  const [w, h, d] = [at.w, height_mm, at.h].map((v) => (v + 2 * OUTLINE_GAP_MM) * SCALE)
  const edges = useMemo(() => new EdgesGeometry(new BoxGeometry(w, h, d)), [w, h, d])
  const position: [number, number, number] = [(at.x + at.w / 2) * SCALE, (bottom_mm + height_mm / 2) * SCALE, (at.y + at.h / 2) * SCALE]
  return (
    <group position={position}>
      <lineSegments geometry={edges} raycast={() => null}>
        <lineBasicMaterial color={color} />
      </lineSegments>
      <mesh raycast={() => null}>
        <boxGeometry args={[w, h, d]} />
        <meshBasicMaterial color={color} transparent opacity={strong ? 0.3 : 0.15} depthWrite={false} />
      </mesh>
    </group>
  )
}

export function SceneReady({ onReady }: { onReady: (state: RootState) => void }) {
  const get = useThree((s) => s.get)
  useEffect(() => {
    const frame = requestAnimationFrame(() => onReady(get()))
    return () => cancelAnimationFrame(frame)
  }, [get, onReady])
  return null
}

// Measured with a flat (untone-mapped) canvas: lit faces render their material colour, the darkest vertical face ~90% of it.
export function RoomLights() {
  return (
    <>
      <hemisphereLight args={['#ffffff', '#d8d8d8', 2.8]} />
      <directionalLight position={[3, 2.5, 4]} intensity={1} />
      <directionalLight position={[-4, 3, -3]} intensity={0.45} />
    </>
  )
}

export function RoomModel({ room, height_mm, items, walls = WALLS, children }: { room: Room; height_mm: number; items: SceneItem[]; walls?: Wall[]; children?: ReactNode }) {
  const { accent, edge } = useThemeColors()
  const W = room.width_mm
  const L = room.length_mm
  const wall = (key: Wall, position: [number, number, number], size: [number, number, number]) =>
    walls.includes(key) && (
      <mesh key={key} position={position.map((v) => v * SCALE) as [number, number, number]}>
        <boxGeometry args={size.map((v) => v * SCALE) as [number, number, number]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.12} depthWrite={false} />
      </mesh>
    )
  return (
    <>
      <group name="room" position={[(-W / 2) * SCALE, 0, (-L / 2) * SCALE]}>
        <mesh name="floor" position={[(W / 2) * SCALE, -0.005, (L / 2) * SCALE]}>
          <boxGeometry args={[W * SCALE, 0.01, L * SCALE]} />
          <meshStandardMaterial color="#d9d4ca" />
        </mesh>
        {wall('north', [W / 2, height_mm / 2, -WALL_MM / 2], [W + 2 * WALL_MM, height_mm, WALL_MM])}
        {wall('south', [W / 2, height_mm / 2, L + WALL_MM / 2], [W + 2 * WALL_MM, height_mm, WALL_MM])}
        {wall('west', [-WALL_MM / 2, height_mm / 2, L / 2], [WALL_MM, height_mm, L])}
        {wall('east', [W + WALL_MM / 2, height_mm / 2, L / 2], [WALL_MM, height_mm, L])}
        {children}
        {items.map((item) => {
          const f = item.at
          return (
            <group
              key={item.key}
              userData={{ cabinetKey: item.key }}
              position={[f.anchor[0] * SCALE, bottomOf(item) * SCALE, f.anchor[1] * SCALE]}
              rotation={[0, f.rotation, 0]}
            >
              {item.model.parts.map((part, i) => (
                <Board key={`${i}-${part.role}`} part={part} accent={accent} edge={edge} transparentFronts={false} color={item.colors?.[i]} />
              ))}
              {item.legs && <Legs legs={item.legs} />}
            </group>
          )
        })}
      </group>
    </>
  )
}

export default function RoomScene({ room, height_mm, items, onMove, highlightedKey, selectedKey, onHover, onSelect }: {
  room: Room
  height_mm: number
  items: SceneItem[]
  onMove?: MoveHandler
  highlightedKey: number | null
  selectedKey: number | null
  onHover: KeyHandler
  onSelect: KeyHandler
}) {
  return (
    <div role="img" aria-label={`Pomieszczenie 3D, ${room.width_mm} × ${room.length_mm} mm, szafek: ${items.length}`} className="h-full w-full">
      <Canvas flat frameloop="demand" dpr={[1, 1.5]} camera={{ position: [2.5, 3.2, 5.5], fov: 40 }}>
        <RoomLights />
        <Bounds fit clip observe margin={1.15}>
          <RoomModel room={room} height_mm={height_mm} items={items}>
            {items
              .filter((item) => item.key === selectedKey || item.key === highlightedKey)
              .map((item) => (
                <Outline
                  key={`outline-${item.key}`}
                  at={item.at}
                  bottom_mm={bottomOf(item)}
                  height_mm={item.model.height_mm}
                  color={HIGHLIGHT}
                  strong={item.key === selectedKey}
                />
              ))}
          </RoomModel>
        </Bounds>
        <OrbitControls makeDefault enablePan={false} maxPolarAngle={Math.PI / 2.05} />
        <PointerController room={room} onMove={onMove} onHover={onHover} onSelect={onSelect} />
      </Canvas>
    </div>
  )
}
