import { beforeEach, expect, test, vi } from 'vitest'

const query = vi.hoisted(() => ({ select: vi.fn(), single: vi.fn() }))
vi.mock('../../src/lib/db', () => ({ db: { from: () => ({ select: query.select }) } }))

const { getFurnitureSettings } = await import('../../src/admin/plates/api')

beforeEach(() => {
  query.select.mockReset().mockReturnValue({ single: query.single })
  query.single.mockReset()
})

test('the settings read the working hours the planner uses and no longer the number of realizations at once', async () => {
  query.single.mockResolvedValue({ data: { assembly_hours_per_day: '7.50', packing_minutes: '5.00', banding_external_default: true, max_concurrent_productions: 2 }, error: null })
  const settings = await getFurnitureSettings()
  const columns = (query.select.mock.calls[0][0] as string).split(', ')
  expect(columns).toEqual(expect.arrayContaining(['assembly_hours_per_day', 'cutting_minutes', 'drilling_minutes', 'banding_m_per_hour', 'packing_minutes', 'custom_assembly_minutes', 'material_delivery_days']))
  expect(columns).not.toContain('max_concurrent_productions')
  expect(settings).toMatchObject({ assembly_hours_per_day: 7.5, packing_minutes: 5, banding_external_default: true })
  expect(settings).not.toHaveProperty('max_concurrent_productions')
})
