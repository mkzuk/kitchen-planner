import { createRoot, extend, type RootState } from '@react-three/fiber'
import * as THREE from 'three'
import { Box3, PerspectiveCamera, Vector3, type Object3D } from 'three'
import { hasWebGL } from '../../cabinets/preview/webgl'
import type { Room, Wall } from '../model/room'
import { RoomLights, RoomModel, SceneReady } from './RoomScene'
import type { WallSceneItem } from './sceneItems'

export type RoomViewsInput = { room: Room; height_mm: number; items: WallSceneItem[]; walls: Wall[] }
export type RoomViews = { overview: string; walls: { wall: Wall; src: string }[] }

const OVERVIEW = { width: 1600, height: 1000 }
const WALL_VIEW = { width: 1600, height: 900 }
const FOV = 40
const READY_TIMEOUT_MS = 10_000
const OVERVIEW_POSITION = new Vector3(2.5, 3.2, 5.5)
const OVERVIEW_MARGIN = 1.15
const WALL_MARGIN = 1.15
const TOWARDS_ROOM: Record<Wall, [number, number, number]> = { north: [0, 0, 1], south: [0, 0, -1], west: [1, 0, 0], east: [-1, 0, 0] }

function contentBox(scene: Object3D, withFloor: boolean) {
  const box = new Box3()
  const room = scene.getObjectByName('room')
  room?.updateWorldMatrix(true, true)
  room?.children.forEach((child) => (withFloor || child.name !== 'floor') && box.expandByObject(child))
  return box
}

function aimOverview(camera: PerspectiveCamera, scene: Object3D) {
  const box = contentBox(scene, true)
  const size = box.getSize(new Vector3())
  const center = box.getCenter(new Vector3())
  const fitHeight = Math.max(size.x, size.y, size.z) / (2 * Math.atan((Math.PI * camera.fov) / 360))
  const distance = OVERVIEW_MARGIN * Math.max(fitHeight, fitHeight / camera.aspect)
  camera.position.copy(OVERVIEW_POSITION.clone().sub(center).normalize().multiplyScalar(distance).add(center))
  camera.near = distance / 100
  camera.far = distance * 100
  camera.lookAt(center)
}

function aimAtWall(wall: Wall) {
  return (camera: PerspectiveCamera, scene: Object3D) => {
    const box = contentBox(scene, false)
    const center = box.getCenter(new Vector3())
    const back = new Vector3(...TOWARDS_ROOM[wall])
    const up = new Vector3(0, 1, 0)
    const right = new Vector3().crossVectors(back.clone().negate(), up)
    const tanV = Math.tan((camera.fov * Math.PI) / 360) / WALL_MARGIN
    const tanH = tanV * camera.aspect
    let distance = 0
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const v = new Vector3(x, y, z).sub(center)
          const toward = v.dot(back)
          distance = Math.max(distance, toward + Math.abs(v.dot(right)) / tanH, toward + Math.abs(v.dot(up)) / tanV)
        }
    camera.position.copy(back.multiplyScalar(distance).add(center))
    camera.near = distance / 100
    camera.far = distance * 100
    camera.lookAt(center)
  }
}

export async function renderRoomViews({ room, height_mm, items, walls }: RoomViewsInput): Promise<RoomViews> {
  if (!hasWebGL()) throw new Error('WebGL is not available')
  extend(THREE as unknown as Parameters<typeof extend>[0])
  const canvas = document.createElement('canvas')
  canvas.width = OVERVIEW.width
  canvas.height = OVERVIEW.height
  const root = createRoot(canvas)
  const shoot = (id: string, view: { width: number; height: number }, shown: WallSceneItem[], wall: Wall | null, aim: (camera: PerspectiveCamera, scene: Object3D) => void) =>
    new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('The 3D scene was not ready in time')), READY_TIMEOUT_MS)
      const onReady = ({ gl, scene }: RootState) => {
        clearTimeout(timeout)
        try {
          const camera = new PerspectiveCamera(FOV, view.width / view.height)
          gl.setPixelRatio(1)
          gl.setSize(view.width, view.height, false)
          gl.setClearColor('#ffffff', 1)
          aim(camera, scene)
          camera.updateProjectionMatrix()
          gl.render(scene, camera)
          resolve(gl.domElement.toDataURL('image/png'))
        } catch (e) {
          reject(e)
        }
      }
      root.render(
        <group key={id}>
          <RoomLights />
          <RoomModel room={room} height_mm={height_mm} items={shown} walls={wall ? [wall] : undefined} />
          <SceneReady onReady={onReady} />
        </group>,
      )
    })
  try {
    await root.configure({ gl: { preserveDrawingBuffer: true, antialias: true }, size: { ...OVERVIEW, top: 0, left: 0 }, dpr: 1, frameloop: 'never', flat: true })
    const overview = await shoot('overview', OVERVIEW, items, null, aimOverview)
    const views = []
    for (const wall of walls) views.push({ wall, src: await shoot(wall, WALL_VIEW, items.filter((i) => i.wall === wall), wall, aimAtWall(wall)) })
    return { overview, walls: views }
  } finally {
    root.unmount()
  }
}
