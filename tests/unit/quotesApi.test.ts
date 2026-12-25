import { beforeEach, describe, expect, test, vi } from 'vitest'

const visible = vi.hoisted(() => vi.fn())
const deleted = vi.hoisted(() => vi.fn())
const remove = vi.hoisted(() => vi.fn(() => ({ eq: deleted })))
const selectEq = vi.hoisted(() => vi.fn(() => visible()))
const select = vi.hoisted(() => vi.fn(() => ({ eq: selectEq })))
const rpc = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/db', () => ({ db: { from: () => ({ delete: remove, select }), rpc } }))

const { deleteQuote, getQuote, saveQuote } = await import('../../src/admin/quotes/api')

describe('deleteQuote', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    deleted.mockResolvedValue({ error: null })
  })

  test('succeeds when the project is gone afterwards and fails when it is still visible, so nothing marked is not reported as deleted', async () => {
    visible.mockResolvedValue({ data: [], error: null })
    await expect(deleteQuote('q1')).resolves.toBeUndefined()
    expect(deleted).toHaveBeenCalledWith('id', 'q1')
    expect(select).toHaveBeenCalledWith('id')
    expect(selectEq).toHaveBeenCalledWith('id', 'q1')
    visible.mockResolvedValue({ data: [{ id: 'q1' }], error: null })
    await expect(deleteQuote('q1')).rejects.toThrow('Nie udało się usunąć projektu — brak uprawnień.')
  })

  test('shows the database message when the delete is refused', async () => {
    deleted.mockResolvedValue({ error: { code: '42501', message: 'Brak uprawnień.' } })
    await expect(deleteQuote('q1')).rejects.toThrow()
    expect(select).not.toHaveBeenCalled()
  })
})

test('a loaded project item carries its own width and depth only when set', async () => {
  const base = { wall: null, offset_mm: null, island_side: null, height_mm: null, host_position: null, materials: {}, own_accessories: false, visible_sides: null, quote_item_accessories: [] }
  const row = {
    id: 'q1',
    worktop_m: 0,
    coefficient: 2,
    profiles: null,
    quote_items: [
      { ...base, position: 0, cabinet_id: 'c1', width_mm: 450, depth_mm: 330 },
      { ...base, position: 1, cabinet_id: 'c1', width_mm: null, depth_mm: null },
    ],
  }
  visible.mockReturnValue({ single: () => Promise.resolve({ data: row, error: null }) })
  const { items } = await getQuote('q1')
  expect(items[0]).toMatchObject({ width_mm: 450, depth_mm: 330 })
  expect(items[1]).not.toHaveProperty('width_mm')
  expect(items[1]).not.toHaveProperty('depth_mm')
})

test('a loaded project item carries its slide limit only when set', async () => {
  const base = { wall: null, offset_mm: null, island_side: null, height_mm: null, host_position: null, materials: {}, own_accessories: false, visible_sides: null, quote_item_accessories: [] }
  const row = {
    id: 'q1',
    worktop_m: 0,
    coefficient: 2,
    profiles: null,
    quote_items: [
      { ...base, position: 0, cabinet_id: 'c1', slide_mm: 400 },
      { ...base, position: 1, cabinet_id: 'c1', slide_mm: null },
    ],
  }
  visible.mockReturnValue({ single: () => Promise.resolve({ data: row, error: null }) })
  const { items } = await getQuote('q1')
  expect(items[0]).toMatchObject({ slide_mm: 400 })
  expect(items[1]).not.toHaveProperty('slide_mm')
  expect(select).toHaveBeenCalledWith(expect.stringMatching(/quote_items\([^()]*\bslide_mm\b/))
})

test('a loaded project keeps cabinet and drawer accessory rows of an item apart', async () => {
  const base = { wall: null, offset_mm: null, island_side: null, height_mm: null, host_position: null, materials: {}, own_accessories: false, visible_sides: null }
  const row = {
    id: 'q1',
    worktop_m: 0,
    coefficient: 2,
    profiles: null,
    quote_items: [
      {
        ...base,
        position: 0,
        cabinet_id: 'c1',
        own_drawer_accessories: true,
        quote_item_accessories: [
          { kind: 'drawer', accessory_id: 'fast', quantity: 2 },
          { kind: 'cabinet', accessory_id: 'hinge', quantity: 1 },
        ],
      },
      { ...base, position: 1, cabinet_id: 'c2', own_drawer_accessories: true, quote_item_accessories: [] },
      { ...base, position: 2, cabinet_id: 'c3', own_drawer_accessories: false, quote_item_accessories: [{ kind: 'cabinet', accessory_id: 'hinge', quantity: 1 }] },
    ],
  }
  visible.mockReturnValue({ single: () => Promise.resolve({ data: row, error: null }) })
  const { items } = await getQuote('q1')
  expect(items[0]).toMatchObject({ extra_accessories: [{ accessory_id: 'hinge', quantity: 1 }], own_drawer_accessories: true, drawer_accessories: [{ accessory_id: 'fast', quantity: 2 }] })
  expect(items[1]).toMatchObject({ own_drawer_accessories: true, drawer_accessories: [] })
  expect(items[1]).not.toHaveProperty('extra_accessories')
  expect(items[2]).toMatchObject({ extra_accessories: [{ accessory_id: 'hinge', quantity: 1 }] })
  expect(items[2]).not.toHaveProperty('own_drawer_accessories')
  expect(items[2]).not.toHaveProperty('drawer_accessories')
})

test('a loaded project lists its extra services in order with numeric quantities and prices', async () => {
  const row = {
    id: 'q1',
    worktop_m: 0,
    coefficient: 2,
    profiles: null,
    quote_items: [],
    quote_services: [
      { position: 2, service_id: 'g', quantity: '1.50', price: '90.00', vat_rate: '8.00', note: '' },
      { position: 1, service_id: 'k', quantity: '2.00', price: '150.00', vat_rate: '23.00', note: 'w cokole' },
    ],
  }
  visible.mockReturnValue({ single: () => Promise.resolve({ data: row, error: null }) })
  expect((await getQuote('q1')).services).toEqual([
    { service_id: 'k', quantity: 2, price: 150, vat_rate: 23, note: 'w cokole' },
    { service_id: 'g', quantity: 1.5, price: 90, vat_rate: 8, note: '' },
  ])
})

test('a loaded project lists its extra panels in order, none when it has none, and saving sends them', async () => {
  const row = {
    id: 'q1',
    worktop_m: 0,
    coefficient: 2,
    profiles: null,
    quote_items: [],
    quote_panels: [
      { position: 2, name: 'Półka', length_mm: 564, width_mm: 300, quantity: 3, edges_length: 1, edges_width: 0, role: 'carcass' },
      { position: 1, name: 'Blenda', length_mm: 720, width_mm: 100, quantity: 2, edges_length: 2, edges_width: 0, role: 'front' },
    ],
  }
  visible.mockReturnValue({ single: () => Promise.resolve({ data: row, error: null }) })
  const panels = [
    { name: 'Blenda', length_mm: 720, width_mm: 100, quantity: 2, edges_length: 2, edges_width: 0, role: 'front' },
    { name: 'Półka', length_mm: 564, width_mm: 300, quantity: 3, edges_length: 1, edges_width: 0, role: 'carcass' },
  ]
  const loaded = await getQuote('q1')
  expect(loaded.panels).toEqual(panels)
  expect(select).toHaveBeenCalledWith(expect.stringContaining('quote_panels(position, name, length_mm, width_mm, quantity, edges_length, edges_width, role)'))
  rpc.mockResolvedValue({ error: null })
  await saveQuote('q1', loaded, [], [], [], loaded.panels)
  expect(rpc).toHaveBeenCalledWith('save_quote', { p_id: 'q1', p_fields: loaded, p_items: [], p_custom: [], p_services: [], p_panels: panels })
  visible.mockReturnValue({ single: () => Promise.resolve({ data: { ...row, quote_panels: undefined }, error: null }) })
  expect((await getQuote('q1')).panels).toEqual([])
})
