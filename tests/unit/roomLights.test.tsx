import { isValidElement, type ReactNode } from 'react'
import { expect, test, vi } from 'vitest'

const fiber = vi.hoisted(() => ({ configure: vi.fn(), render: vi.fn(), unmount: vi.fn() }))
vi.mock('@react-three/fiber', () => ({
  extend: vi.fn(),
  createRoot: () => ({ configure: fiber.configure, render: fiber.render, unmount: fiber.unmount }),
  Canvas: ({ children }: { children: ReactNode }) => children,
  useThree: vi.fn(),
}))
vi.mock('../../src/admin/cabinets/preview/webgl', () => ({ hasWebGL: () => true }))

const { default: RoomScene, RoomLights } = await import('../../src/admin/quotes/room/RoomScene')
const { renderRoomViews } = await import('../../src/admin/quotes/room/roomViews')

const room = { width_mm: 3600, length_mm: 3000 }

function contains(node: ReactNode, type: unknown): boolean {
  if (Array.isArray(node)) return node.some((n) => contains(n, type))
  if (!isValidElement<{ children?: ReactNode }>(node)) return false
  return node.type === type || contains(node.props.children, type)
}

test('the editor scene and the print views are lit by the same room lights', async () => {
  const editor = RoomScene({ room, height_mm: 2600, items: [], highlightedKey: null, selectedKey: null, onHover: () => {}, onSelect: () => {} })
  expect(contains(editor, RoomLights)).toBe(true)

  fiber.configure.mockResolvedValue(undefined)
  fiber.render.mockImplementation(() => {
    throw new Error('stop after the first view')
  })
  await expect(renderRoomViews({ room, height_mm: 2600, items: [], walls: ['north'] })).rejects.toThrow('stop after the first view')
  expect(contains(fiber.render.mock.calls[0][0], RoomLights)).toBe(true)
})
