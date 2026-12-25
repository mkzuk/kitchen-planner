import { afterAll, beforeAll } from 'vitest'
import { snapshotSharedRows } from './helpers'

let restore: () => Promise<void>

beforeAll(async () => {
  restore = await snapshotSharedRows()
})

afterAll(async () => {
  await restore()
})
