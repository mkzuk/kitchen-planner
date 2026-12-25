import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const fiber = vi.hoisted(() => ({
  configure: vi.fn(),
  render: vi.fn(),
  unmount: vi.fn(),
}))
vi.mock('@react-three/fiber', () => ({
  extend: vi.fn(),
  createRoot: () => ({ configure: fiber.configure, render: fiber.render, unmount: fiber.unmount }),
}))
vi.mock('../../src/admin/cabinets/preview/webgl', () => ({ hasWebGL: () => true }))
vi.mock('../../src/admin/quotes/room/RoomScene', () => ({ RoomLights: () => null, RoomModel: () => null, SceneReady: () => null }))

const { renderRoomViews } = await import('../../src/admin/quotes/room/roomViews')

const input = { room: { width_mm: 3600, length_mm: 3000 }, height_mm: 2600, items: [], walls: [] }

describe('renderRoomViews', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    fiber.configure.mockResolvedValue(undefined)
  })
  afterEach(() => vi.useRealTimers())

  test('gives up when the scene never becomes ready, and releases the renderer', async () => {
    const result = renderRoomViews(input)
    const settled = vi.fn()
    result.catch(settled)
    await vi.advanceTimersByTimeAsync(9_999)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await expect(result).rejects.toThrow(/3D/)
    expect(fiber.unmount).toHaveBeenCalledOnce()
  })

  test('a renderer that cannot be configured is still released', async () => {
    fiber.configure.mockRejectedValue(new Error('no context'))
    await expect(renderRoomViews(input)).rejects.toThrow('no context')
    expect(fiber.unmount).toHaveBeenCalledOnce()
  })
})
