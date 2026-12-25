import type { DataClient } from './seedAdmin.ts'
import { PERMISSIONS } from '../permissions/catalog.ts'

const CATALOGUE_MARKER = 'starter_catalogue_v1'
const WORKTOPS_MARKER = 'starter_worktops_v1'
const DRAWERS_MARKER = 'starter_drawers_v1'
const CABINETS_MARKER = 'starter_cabinets_v1'
export const INIT_MARKERS = [CATALOGUE_MARKER, WORKTOPS_MARKER, DRAWERS_MARKER, CABINETS_MARKER]
const DEFAULT_VAT = 23
const DEFAULT_QUOTE_COEFFICIENT = 2.5

const STARTER_PLATES = [
  { name: 'Płyta 18 mm (45 zł/m²)', price: 45 },
  { name: 'Płyta 18 mm droższa (90 zł/m²)', price: 90 },
]

const STARTER_WORKTOPS = [
  { name: 'Blat 600 × 38 mm', price: 155 },
  { name: 'Blat 920 × 38 mm', price: 155 },
]

const STARTER_DRAWERS = [
  { name: 'Szuflada niska Blum', back_height_mm: 84, accessories: [{ name: 'Blum Tandem 250–600 Blumotion', quantity: 1 }] },
  { name: 'Szuflada wysoka Blum', back_height_mm: 199, accessories: [{ name: 'Blum Tandem 250–600 Blumotion', quantity: 1 }] },
]

const HIGH = { drawer: 'Szuflada wysoka Blum' }
const shelves = (shelf_count: number) => ({ shelf_count })

type StarterItem = { drawer: string } | { shelf_count: number }
type StarterSection = { drawer: string } | { leaf_count: number; items: StarterItem[] }
const door = (items: StarterItem[], leaf_count = 1): StarterSection => ({ leaf_count, items })

const HINGE = 'Zawias CLIP TOP Blumotion'
const LEGS = { name: 'Nóżki AXILO (60–200 mm)', quantity: 4 }
const HANGERS = { name: 'Zawieszki Camar 806 (2 szt. + zaślepki)', quantity: 1 }

const STARTER_CABINETS: {
  name: string
  cabinet_type: 'upper' | 'lower' | 'tall'
  width_mm: number
  depth_mm: number
  sections: StarterSection[]
  accessories: { name: string; quantity: number }[]
}[] = [
  { name: 'D60 – 1 front, 1 półka', cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [door([shelves(1)])], accessories: [{ name: HINGE, quantity: 2 }, LEGS] },
  { name: 'D60 – 3 szuflady wysokie', cabinet_type: 'lower', width_mm: 600, depth_mm: 510, sections: [HIGH, HIGH, HIGH], accessories: [LEGS] },
  { name: 'G50 – 1 front, 2 półki', cabinet_type: 'upper', width_mm: 500, depth_mm: 350, sections: [door([shelves(2)])], accessories: [{ name: HINGE, quantity: 2 }, HANGERS] },
  {
    name: 'S60 – 2 fronty, półki',
    cabinet_type: 'tall',
    width_mm: 600,
    depth_mm: 560,
    sections: [door([shelves(3)]), door([shelves(2)])],
    accessories: [{ name: HINGE, quantity: 6 }, LEGS],
  },
]

const STARTER_ACCESSORIES = [
  { name: 'Zawias CLIP TOP standard', price: 6, type: 'Zawias' },
  { name: 'Zawias CLIP TOP Blumotion', price: 20, type: 'Zawias' },
  { name: 'Uchwyt wiercony', price: 14, type: 'Uchwyt' },
]

type Result = {
  settingsCreated: boolean
  permissionsAdded: number
  catalogueSeeded: boolean
  worktopsSeeded: boolean
  drawersSeeded: boolean
  cabinetsSeeded: boolean
}

function check(error: { code?: string } | null, allowDuplicate = false) {
  if (error && !(allowDuplicate && error.code === '23505')) throw error
}

async function insertMissingRows(client: DataClient, table: string, rows: Record<string, unknown>[]) {
  for (const row of rows) {
    const { error } = await client.from(table).insert({ ...row, vat_rate: DEFAULT_VAT })
    check(error, true)
  }
}

async function starterAccessories(client: DataClient) {
  const typeId = new Map<string, string>()
  for (const type of new Set(STARTER_ACCESSORIES.map((a) => a.type))) {
    const existing = await idByName(client, 'accessory_types', type)
    if (existing) {
      typeId.set(type, existing)
      continue
    }
    const { data, error } = await client.from('accessory_types').insert({ name: type }).select('id').single()
    check(error)
    typeId.set(type, data!.id as string)
  }
  return STARTER_ACCESSORIES.map(({ type, ...row }) => ({ ...row, type_id: typeId.get(type) }))
}

async function insertStarterDrawers(client: DataClient) {
  for (const drawer of STARTER_DRAWERS) {
    const created = await client
      .from('drawers')
      .insert({ name: drawer.name, back_height_mm: drawer.back_height_mm })
      .select('id')
      .maybeSingle()
    check(created.error, true)
    if (!created.data) continue
    for (const item of drawer.accessories) {
      const accessory = await client.from('accessories').select('id').eq('name', item.name).maybeSingle()
      check(accessory.error)
      if (!accessory.data) continue
      check((await client.from('drawer_accessories').insert({ drawer_id: created.data.id, accessory_id: accessory.data.id, quantity: item.quantity })).error)
    }
  }
}

async function idByName(client: DataClient, table: string, name: string): Promise<string | null> {
  const { data, error } = await client.from(table).select('id').ilike('name', name).maybeSingle()
  check(error)
  return data?.id ?? null
}

async function insertStarterCabinets(client: DataClient) {
  const drawerIds = new Map<string, string | null>()
  const drawerId = async (name: string) => {
    if (!drawerIds.has(name)) drawerIds.set(name, await idByName(client, 'drawers', name))
    return drawerIds.get(name) ?? null
  }
  const item = async (i: StarterItem) => ('drawer' in i ? { kind: 'drawer', drawer_id: await drawerId(i.drawer) } : { kind: 'shelf', ...i })
  for (const cabinet of STARTER_CABINETS) {
    const sections = []
    for (const s of cabinet.sections) {
      if ('drawer' in s) sections.push({ kind: 'drawer', drawer_id: await drawerId(s.drawer) })
      else sections.push({ kind: 'door', leaf_count: s.leaf_count, items: await Promise.all(s.items.map(item)) })
    }
    const accessories = []
    for (const a of cabinet.accessories) {
      const accessoryId = await idByName(client, 'accessories', a.name)
      if (accessoryId) accessories.push({ accessory_id: accessoryId, quantity: a.quantity })
    }
    const { error } = await client.rpc('create_cabinet', {
      p_name: cabinet.name,
      p_cabinet_type: cabinet.cabinet_type,
      p_width_mm: cabinet.width_mm,
      p_depth_mm: cabinet.depth_mm,
      p_sections: sections,
      p_accessories: accessories,
    })
    if (error && error.code !== '23505' && error.code !== '23514') throw error
  }
}

async function once(client: DataClient, key: string, seed: () => Promise<void>): Promise<boolean> {
  const marker = await client.from('init_markers').select('key').eq('key', key).maybeSingle()
  check(marker.error)
  if (marker.data) return false
  await seed()
  check((await client.from('init_markers').insert({ key })).error)
  return true
}

export async function initDatabase(client: DataClient): Promise<Result> {
  const settings = await client
    .from('furniture_settings')
    .upsert(
      { id: true, vat_accessories: DEFAULT_VAT, vat_plates: DEFAULT_VAT, vat_worktops: DEFAULT_VAT, quote_coefficient: DEFAULT_QUOTE_COEFFICIENT },
      { ignoreDuplicates: true },
    )
    .select('id')
  check(settings.error)

  const permissions = await client
    .from('role_permissions')
    .upsert(
      PERMISSIONS.map((p) => ({ permission: p.key, enabled: p.carpenterDefault })),
      { onConflict: 'permission', ignoreDuplicates: true },
    )
    .select('permission')
  check(permissions.error)

  const catalogueSeeded = await once(client, CATALOGUE_MARKER, async () => {
    await insertMissingRows(client, 'plate_categories', STARTER_PLATES)
    await insertMissingRows(client, 'accessories', await starterAccessories(client))
  })
  const worktopsSeeded = await once(client, WORKTOPS_MARKER, () =>
    insertMissingRows(client, 'worktop_categories', STARTER_WORKTOPS),
  )
  const drawersSeeded = await once(client, DRAWERS_MARKER, () => insertStarterDrawers(client))
  const cabinetsSeeded = await once(client, CABINETS_MARKER, () => insertStarterCabinets(client))

  return {
    settingsCreated: (settings.data ?? []).length > 0,
    permissionsAdded: (permissions.data ?? []).length,
    catalogueSeeded,
    worktopsSeeded,
    drawersSeeded,
    cabinetsSeeded,
  }
}
