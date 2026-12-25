import { beforeEach, describe, expect, test, vi } from 'vitest'

type Call = [string, ...unknown[]]
const calls = vi.hoisted(() => [] as Call[])
const pages = vi.hoisted(() => ({ list: [] as unknown[][] }))
vi.mock('../../src/lib/db', () => {
  const builder = (): Record<string, unknown> =>
    new Proxy(
      {},
      {
        get: (_, name: string) => name === 'then' ? undefined : (...args: unknown[]) => {
          calls.push([name, ...args])
          return name === 'range' ? Promise.resolve({ data: pages.list.shift() ?? [], error: null }) : builder()
        },
      },
    )
  return { db: { from: (table: string) => (calls.push(['from', table]), builder()) } }
})

const { listCarpenters, listOverrideCounts } = await import('../../src/admin/settings/permissionsApi')

const ranges = () => calls.filter(([name]) => name === 'range').map(([, from, to]) => [from, to])

beforeEach(() => {
  calls.length = 0
})

describe('listCarpenters', () => {
  test('lists live carpenters only, sorted by email', async () => {
    pages.list = [[{ id: 'u2', email: 'zofia@x.pl' }, { id: 'u1', email: 'adam@x.pl' }]]
    await expect(listCarpenters()).resolves.toEqual([
      { id: 'u1', email: 'adam@x.pl' },
      { id: 'u2', email: 'zofia@x.pl' },
    ])
    expect(calls).toContainEqual(['eq', 'rola', 'stolarz'])
    expect(calls).toContainEqual(['is', 'deleted_at', null])
  })

  test('reads past the thousand-row response cap', async () => {
    const people = (n: number, start: number) => Array.from({ length: n }, (_, i) => ({ id: `u${start + i}`, email: `${start + i}@x.pl` }))
    pages.list = [people(1000, 0), people(1000, 1000), people(500, 2000)]
    expect(await listCarpenters()).toHaveLength(2500)
    expect(ranges()).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })
})

describe('listOverrideCounts', () => {
  test('counts overrides per user across every page', async () => {
    pages.list = [Array(1000).fill({ user_id: 'u1' }), [{ user_id: 'u1' }, { user_id: 'u2' }]]
    expect(await listOverrideCounts()).toEqual({ u1: 1001, u2: 1 })
    expect(ranges()).toEqual([[0, 999], [1000, 1999]])
  })
})
