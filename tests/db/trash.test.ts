import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { accessoryTypeId, adminClient, createTestUser, ensureSharedDefaults, mountingFor, newAccessory, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`
const now = () => new Date().toISOString()

let admin: SupabaseClient

const createCabinet = async (type = 'lower', fields: Record<string, unknown> = {}) => {
  const { data, error } = await admin.rpc('create_cabinet', {
    p_name: unique('Szafka'),
    p_cabinet_type: type,
    p_width_mm: 600,
    p_depth_mm: 510,
    p_sections: [{ kind: 'door', leaf_count: 1, items: [{ kind: 'shelf', shelf_count: 1 }] }],
    p_accessories: await mountingFor(type),
    ...fields,
  })
  if (error) throw error
  return data as string
}

const insertId = async (table: string, row: Record<string, unknown>) => {
  const { data, error } = await service().from(table).insert(row).select('id').single()
  if (error) throw error
  return data.id as string
}

const rpcId = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await admin.rpc(fn, args)
  if (error) throw error
  return data as string
}

const TABLES: [string, () => Promise<string>][] = [
  ['accessories', () => newAccessory('legs')],
  ['quotes', () => rpcId('create_quote', { p_name: unique('Kuchnia') })],
  ['clients', () => insertId('clients', { name: unique('Klient') })],
  ['cabinets', () => createCabinet()],
  ['drawers', () => rpcId('create_drawer', { p_name: unique('Szuflada'), p_back_height_mm: 84, p_accessories: [] })],
  ['accessory_types', () => insertId('accessory_types', { name: unique('Typ') })],
  ['plate_categories', () => insertId('plate_categories', { name: unique('Płyta'), price: 80, vat_rate: 23 })],
  ['worktop_categories', () => insertId('worktop_categories', { name: unique('Blat'), price: 250, vat_rate: 23 })],
  ['front_finishes', () => insertId('front_finishes', { name: unique('Wykończenie'), price: 100, unit: 'm2', vat_rate: 23 })],
  ['offer_fronts', () => insertId('offer_fronts', { name: unique('Front'), price: 1000, vat_rate: 23 })],
  ['services', () => insertId('services', { name: unique('Usługa'), unit: 'szt', price: 150, vat_rate: 23 })],
]

const saveQuote = async (id: string, name: string, cabinets: string[]) => {
  const { error } = await admin.rpc('save_quote', {
    p_id: id,
    p_fields: {
      name,
      client_name: '',
      client_phone: '',
      client_address: '',
      plate_category_id: null,
      worktop_category_id: null,
      worktop_m: 0,
      coefficient: 2,
      lower_height_mm: 720,
      upper_height_mm: 720,
      room_width_mm: 4000,
      room_length_mm: 3000,
      room_height_mm: 2600,
    },
    p_items: cabinets.map((cabinet_id) => ({ cabinet_id, wall: null, offset_mm: null })),
  })
  if (error) throw error
}

const projectWith = async (cabinets: string[], name = unique('Kuchnia')) => {
  const id = await rpcId('create_quote', { p_name: name })
  await saveQuote(id, name, cabinets)
  return id
}

const baseFields = {
  client_name: '',
  client_phone: '',
  client_address: '',
  plate_category_id: null,
  worktop_category_id: null,
  worktop_m: 0,
  coefficient: 2,
  lower_height_mm: 720,
  upper_height_mm: 720,
  room_width_mm: 4000,
  room_length_mm: 3000,
  room_height_mm: 2600,
}

const marker = async (table: string, id: string) =>
  (await service().from(table).select('deleted_at, deleted_by').eq('id', id).single()).data!

beforeAll(async () => {
  await ensureSharedDefaults()
  const email = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), email, 'Haslo-123456')
  admin = await signedInClient(email, 'Haslo-123456')
})

describe('trashed rows are invisible', () => {
  test.each(TABLES)('a marked %s row disappears for signed-in users and stays for the service role', async (table, insertRow) => {
    const id = await insertRow()
    expect((await admin.from(table).select('id').eq('id', id)).data).toHaveLength(1)
    expect((await service().from(table).update({ deleted_at: now() }).eq('id', id)).error).toBeNull()
    expect((await admin.from(table).select('id').eq('id', id)).data).toEqual([])
    expect((await service().from(table).select('id').eq('id', id)).data).toHaveLength(1)
  })

  test('children of a trashed cabinet or drawer are hidden too', async () => {
    const cabinet = await createCabinet()
    const children = ['cabinet_sections', 'cabinet_accessories', 'cabinet_door_items'] as const
    for (const table of children) {
      expect((await admin.from(table).select('cabinet_id').eq('cabinet_id', cabinet)).data!.length).toBeGreaterThan(0)
    }
    await service().from('cabinets').update({ deleted_at: now() }).eq('id', cabinet)
    for (const table of children) {
      expect((await admin.from(table).select('cabinet_id').eq('cabinet_id', cabinet)).data).toEqual([])
    }

    const runner = await newAccessory('runner')
    const drawer = await rpcId('create_drawer', { p_name: unique('Szuflada'), p_back_height_mm: 84, p_accessories: [{ accessory_id: runner, quantity: 2 }] })
    expect((await admin.from('drawer_accessories').select('drawer_id').eq('drawer_id', drawer)).data).toHaveLength(1)
    await service().from('drawers').update({ deleted_at: now() }).eq('id', drawer)
    expect((await admin.from('drawer_accessories').select('drawer_id').eq('drawer_id', drawer)).data).toEqual([])
  })

  test('a trashed name can be reused once, live names stay unique', async () => {
    const name = unique('Zawias')
    const hinge = await accessoryTypeId('hinge')
    const first = (await admin.from('accessories').insert({ name, price: 1, type_id: hinge }).select('id').single()).data!.id
    await service().from('accessories').update({ deleted_at: now() }).eq('id', first)
    expect((await admin.from('accessories').insert({ name, price: 1, type_id: hinge })).error).toBeNull()
    expect((await admin.from('accessories').insert({ name, price: 1, type_id: hinge })).error?.code).toBe('23505')

    const quote = unique('Kuchnia')
    const firstQuote = await rpcId('create_quote', { p_name: quote })
    await service().from('quotes').update({ deleted_at: now() }).eq('id', firstQuote)
    expect((await admin.rpc('create_quote', { p_name: quote })).error).toBeNull()
  })

  test('marking a row keeps its updated_at', async () => {
    const id = await newAccessory('legs')
    const before = (await service().from('accessories').select('updated_at').eq('id', id).single()).data!.updated_at
    expect((await service().from('accessories').update({ deleted_at: now() }).eq('id', id)).error).toBeNull()
    expect((await service().from('accessories').select('updated_at').eq('id', id).single()).data!.updated_at).toBe(before)
  })

  test('signed-in users cannot set the marker themselves', async () => {
    const id = await newAccessory('legs')
    expect((await admin.from('accessories').update({ deleted_at: now() }).eq('id', id)).error).not.toBeNull()
    expect((await service().from('accessories').select('deleted_at').eq('id', id).single()).data!.deleted_at).toBeNull()
  })

  test('accessory_names view hides trashed accessories', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const carpenter = await signedInClient(user.email, user.password)
    const id = await newAccessory('handle')
    expect((await carpenter.from('accessory_names').select('id').eq('id', id)).data).toHaveLength(1)
    await service().from('accessories').update({ deleted_at: now() }).eq('id', id)
    expect((await carpenter.from('accessory_names').select('id').eq('id', id)).data).toEqual([])
  })
})

describe('deleting marks instead of removing', () => {
  let adminId: string
  beforeAll(async () => {
    adminId = (await admin.auth.getUser()).data.user!.id
  })

  test.each(TABLES)('an authenticated delete of %s marks the row with who and when', async (table, insertRow) => {
    const id = await insertRow()
    expect((await admin.from(table).delete().eq('id', id)).error).toBeNull()
    const data = await marker(table, id)
    expect(data.deleted_at).not.toBeNull()
    expect(data.deleted_by).toBe(adminId)
    expect((await admin.from(table).select('id').eq('id', id)).data).toEqual([])
  })

  test('the service role still deletes for real', async () => {
    const id = await newAccessory('legs')
    expect((await service().from('accessories').delete().eq('id', id)).error).toBeNull()
    expect((await service().from('accessories').select('id').eq('id', id)).data).toEqual([])
  })

  test('a dictionary row used by a live project cannot be trashed and the message names it', async () => {
    const legs = await newAccessory('legs')
    const cabinetName = unique('D60')
    const cabinet = await createCabinet('lower', { p_name: cabinetName, p_accessories: [{ accessory_id: legs, quantity: 4 }] })
    const quoteName = unique('Kuchnia Nowak')
    await projectWith([cabinet], quoteName)

    const r = await admin.from('accessories').delete().eq('id', legs)
    expect(r.error?.code).toBe('23503')
    expect(r.error?.message).toBe(`Używa tego szafka „${cabinetName}”`)
    const c = await admin.from('cabinets').delete().eq('id', cabinet)
    expect(c.error?.code).toBe('23503')
    expect(c.error?.message).toBe(`Używa tego projekt „${quoteName}”`)
    expect((await marker('accessories', legs)).deleted_at).toBeNull()
    expect((await marker('cabinets', cabinet)).deleted_at).toBeNull()
  })

  test('a trashed project does not block trashing what it used', async () => {
    const cabinet = await createCabinet()
    const quote = await projectWith([cabinet])
    expect((await admin.from('quotes').delete().eq('id', quote)).error).toBeNull()
    expect((await admin.from('cabinets').delete().eq('id', cabinet)).error).toBeNull()
    expect((await marker('cabinets', cabinet)).deleted_at).not.toBeNull()
  })

  test('a client with live projects cannot be trashed', async () => {
    const client = await insertId('clients', { name: unique('Klient') })
    const quote = await rpcId('create_quote', { p_name: unique('Kuchnia') })
    await service().from('quotes').update({ client_id: client }).eq('id', quote)
    const { error } = await admin.from('clients').delete().eq('id', client)
    expect(error?.code).toBe('23503')
    expect(error?.message).toBe('Klient ma projekty — najpierw usuń jego projekty.')
    expect((await marker('clients', client)).deleted_at).toBeNull()
  })

  test('a project deleted together with its client marks both', async () => {
    const client = await insertId('clients', { name: unique('Klient') })
    const quote = await rpcId('create_quote', { p_name: unique('Kuchnia') })
    await service().from('quotes').update({ client_id: client }).eq('id', quote)
    expect((await admin.from('quotes').delete().eq('id', quote)).error).toBeNull()
    expect((await admin.from('clients').delete().eq('id', client)).error).toBeNull()
    expect((await marker('quotes', quote)).deleted_at).not.toBeNull()
    expect((await marker('clients', client)).deleted_at).not.toBeNull()
  })

  test('one-off cabinets follow their project only when no live project uses them', async () => {
    const cabinet = await createCabinet('lower', { p_listed: false })
    const first = await projectWith([cabinet])
    const second = await rpcId('copy_quote', { p_id: first })
    expect((await admin.from('quotes').delete().eq('id', first)).error).toBeNull()
    expect((await marker('cabinets', cabinet)).deleted_at).toBeNull()
    expect((await admin.from('quotes').delete().eq('id', second)).error).toBeNull()
    const data = await marker('cabinets', cabinet)
    expect(data.deleted_at).not.toBeNull()
    expect(data.deleted_by).toBe(adminId)
  })

  test('archived projects can be trashed, projects in realization cannot', async () => {
    const archived = await projectWith([await createCabinet()])
    expect((await admin.rpc('archive_quote', { p_id: archived })).error).toBeNull()
    expect((await admin.from('quotes').delete().eq('id', archived)).error).toBeNull()
    expect((await marker('quotes', archived)).deleted_at).not.toBeNull()

    const producing = await projectWith([await createCabinet('lower', { p_assembly_minutes: 20 })])
    expect((await admin.rpc('complete_quote', { p_id: producing })).error).toBeNull()
    const { error } = await admin.rpc('start_production', {
      p_id: producing,
      p_banding_external: false,
      p_stages: [
        { stage: 'cutting', kind: 'workshop', total: 112, planned_start: '2026-11-02', planned_end: '2026-11-04' },
        { stage: 'banding', kind: 'workshop', total: 90, planned_start: '2026-11-03', planned_end: '2026-11-05' },
        { stage: 'drilling', kind: 'workshop', total: 112, planned_start: '2026-11-04', planned_end: '2026-11-06' },
        { stage: 'assembly', kind: 'workshop', total: 14, total_minutes: 210, planned_start: '2026-11-05', planned_end: '2026-11-09' },
        { stage: 'packing', kind: 'workshop', total: 14, planned_start: '2026-11-06', planned_end: '2026-11-10' },
      ],
    })
    expect(error).toBeNull()
    expect((await admin.from('quotes').delete().eq('id', producing)).error).toBeNull()
    expect((await admin.from('quotes').select('id').eq('id', producing)).data).toHaveLength(1)
    expect((await marker('quotes', producing)).deleted_at).toBeNull()
  })

  test('signed-in users cannot insert a row that is already marked', async () => {
    const marked = { deleted_at: now() }
    const rows: [string, Record<string, unknown>][] = [
      ['accessories', { name: unique('Nóżka'), price: 1, type_id: await accessoryTypeId('legs') }],
      ['plate_categories', { name: unique('Płyta'), price: 80, vat_rate: 23 }],
      ['worktop_categories', { name: unique('Blat'), price: 250, vat_rate: 23 }],
      ['front_finishes', { name: unique('Wykończenie'), price: 100, unit: 'm2', vat_rate: 23 }],
      ['offer_fronts', { name: unique('Front'), price: 1000, vat_rate: 23 }],
      ['services', { name: unique('Usługa'), unit: 'szt', price: 150, vat_rate: 23 }],
    ]
    for (const [table, row] of rows) {
      expect((await admin.from(table).insert({ ...row, ...marked })).error?.code, table).toBe('42501')
    }
  })
})

describe('every blocker names what still uses the row', () => {
  const projectUsing = async (extra: Record<string, unknown> = {}, items: Record<string, unknown>[] = [], custom: unknown[] = []) => {
    const name = unique('Kuchnia Kowalski')
    const id = await rpcId('create_quote', { p_name: name })
    const { error } = await admin.rpc('save_quote', { p_id: id, p_fields: { ...baseFields, name, ...extra }, p_items: items, p_custom: custom })
    if (error) throw error
    return name
  }

  const newDrawer = (accessories: unknown[] = [], name = unique('Szuflada')) =>
    rpcId('create_drawer', { p_name: name, p_back_height_mm: 84, p_accessories: accessories })

  const cases: [string, () => Promise<{ table: string; id: string; message: string }>][] = [
    ['drawer in a cabinet section', async () => {
      const id = await newDrawer()
      const name = unique('Szafka')
      await createCabinet('lower', { p_name: name, p_sections: [{ kind: 'drawer', drawer_id: id }] })
      return { table: 'drawers', id, message: `Używa tego szafka „${name}”` }
    }],
    ['drawer in a project custom cabinet', async () => {
      const id = await newDrawer()
      const name = await projectUsing({}, [], [{ name: 'Własna', drawers: [{ drawer_id: id, quantity: 1 }] }])
      return { table: 'drawers', id, message: `Używa tego projekt „${name}”` }
    }],
    ['accessory in a drawer', async () => {
      const id = await newAccessory('runner')
      const name = unique('Szuflada')
      await newDrawer([{ accessory_id: id, quantity: 1 }], name)
      return { table: 'accessories', id, message: `Używa tego szuflada „${name}”` }
    }],
    ['accessory as an item extra', async () => {
      const id = await newAccessory('handle')
      const name = await projectUsing({}, [{ cabinet_id: await createCabinet(), extra_accessories: [{ accessory_id: id, quantity: 1 }] }])
      return { table: 'accessories', id, message: `Używa tego projekt „${name}”` }
    }],
    ['accessory in a project cabinet drawer list', async () => {
      const id = await newAccessory('runner')
      const name = await projectUsing({}, [{ cabinet_id: await createCabinet(), own_drawer_accessories: true, drawer_accessories: [{ accessory_id: id, quantity: 1 }] }])
      return { table: 'accessories', id, message: `Używa tego projekt „${name}”` }
    }],
    ['accessory in a project custom cabinet', async () => {
      const id = await newAccessory('handle')
      const name = await projectUsing({}, [], [{ name: 'Własna', accessories: [{ accessory_id: id, quantity: 1 }] }])
      return { table: 'accessories', id, message: `Używa tego projekt „${name}”` }
    }],
    ['accessory type of an accessory', async () => {
      const id = await insertId('accessory_types', { name: unique('Typ') })
      const name = unique('Uchwyt')
      expect((await admin.from('accessories').insert({ name, price: 1, type_id: id })).error).toBeNull()
      return { table: 'accessory_types', id, message: `Używa tego akcesorium „${name}”` }
    }],
    ['plate category in project materials', async () => {
      const id = await insertId('plate_categories', { name: unique('Płyta'), price: 80, vat_rate: 23 })
      const name = await projectUsing({ group_materials: { upper: { front: id } } })
      return { table: 'plate_categories', id, message: `Używa tego projekt „${name}”` }
    }],
    ['front finish in project materials', async () => {
      const id = await insertId('front_finishes', { name: unique('Wykończenie'), price: 100, unit: 'm2', vat_rate: 23 })
      const name = await projectUsing({ group_materials: { upper: { finish: id } } })
      return { table: 'front_finishes', id, message: `Używa tego projekt „${name}”` }
    }],
    ['offer front in a group', async () => {
      const id = await insertId('offer_fronts', { name: unique('Front'), price: 1000, vat_rate: 23 })
      const name = await projectUsing({ offer_mode: 'fronts', offer_group_fronts: { upper: id } })
      return { table: 'offer_fronts', id, message: `Używa tego projekt „${name}”` }
    }],
  ]

  test.each(cases)('%s blocks trashing with the exact message', async (_label, build) => {
    const { table, id, message } = await build()
    const { error } = await admin.from(table).delete().eq('id', id)
    expect(error?.code).toBe('23503')
    expect(error?.message).toBe(message)
    expect((await marker(table, id)).deleted_at).toBeNull()
  })
})

describe('a trashed project is uneditable', () => {
  test('save_quote refuses a project its owner has trashed', async () => {
    const cabinet = await createCabinet()
    const id = await projectWith([cabinet])
    const save = () => admin.rpc('save_quote', { p_id: id, p_fields: { ...baseFields, name: unique('Zmiana') }, p_items: [{ cabinet_id: cabinet, wall: null, offset_mm: null }] })
    expect((await save()).error).toBeNull()
    expect((await admin.rpc('complete_quote', { p_id: id })).error).toBeNull()
    expect((await admin.from('quotes').delete().eq('id', id)).error).toBeNull()
    expect((await save()).error?.code).toBe('42501')
    const stages = [
      { stage: 'cutting', kind: 'workshop', total: 10, planned_start: '2026-11-02', planned_end: '2026-11-04' },
      { stage: 'banding', kind: 'workshop', total: 10, planned_start: '2026-11-03', planned_end: '2026-11-05' },
      { stage: 'drilling', kind: 'workshop', total: 10, planned_start: '2026-11-04', planned_end: '2026-11-06' },
      { stage: 'assembly', kind: 'workshop', total: 2, total_minutes: 30, planned_start: '2026-11-05', planned_end: '2026-11-09' },
      { stage: 'packing', kind: 'workshop', total: 2, planned_start: '2026-11-06', planned_end: '2026-11-10' },
    ]
    expect((await admin.rpc('start_production', { p_id: id, p_banding_external: false, p_stages: stages })).error?.code).toBe('42501')
    expect((await admin.rpc('archive_quote', { p_id: id })).error?.code).toBe('42501')
  })
})

describe('trashed dictionary rows are refused like missing ones', () => {
  const trash = async (table: string, id: string) => {
    expect((await service().from(table).update({ deleted_at: now() }).eq('id', id)).error).toBeNull()
  }

  const fields = (extra: Record<string, unknown> = {}) => ({
    name: unique('Projekt'),
    client_name: '',
    client_phone: '',
    client_address: '',
    plate_category_id: null,
    worktop_category_id: null,
    worktop_m: 0,
    coefficient: 2,
    lower_height_mm: 720,
    upper_height_mm: 720,
    room_width_mm: 4000,
    room_length_mm: 3000,
    room_height_mm: 2600,
    ...extra,
  })

  const trySave = async (quote: string, extra: Record<string, unknown>, items: Record<string, unknown>[] = [], custom: unknown[] = []) =>
    (await admin.rpc('save_quote', { p_id: quote, p_fields: fields(extra), p_items: items, p_custom: custom })).error?.code

  test('save_quote refuses a trashed accessory, cabinet, drawer, plate, finish and offer front', async () => {
    const quote = await rpcId('create_quote', { p_name: unique('Kuchnia') })
    const live = await createCabinet()

    const accessory = await newAccessory('handle')
    const drawer = await rpcId('create_drawer', { p_name: unique('Szuflada'), p_back_height_mm: 84, p_accessories: [] })
    const cabinet = await createCabinet()
    const plate = await insertId('plate_categories', { name: unique('Płyta'), price: 80, vat_rate: 23 })
    const finish = await insertId('front_finishes', { name: unique('Wykończenie'), price: 100, unit: 'm2', vat_rate: 23 })
    const front = await insertId('offer_fronts', { name: unique('Front'), price: 1000, vat_rate: 23 })

    const cases: [string, string, () => Promise<string | undefined>][] = [
      ['accessories', accessory, () => trySave(quote, {}, [{ cabinet_id: live, extra_accessories: [{ accessory_id: accessory, quantity: 1 }] }])],
      ['cabinets', cabinet, () => trySave(quote, {}, [{ cabinet_id: cabinet }])],
      ['drawers', drawer, () => trySave(quote, {}, [], [{ name: 'Własna', drawers: [{ drawer_id: drawer, quantity: 1 }] }])],
      ['plate_categories', plate, () => trySave(quote, { plate_category_id: plate })],
      ['front_finishes', finish, () => trySave(quote, { front_finish_id: finish })],
      ['offer_fronts', front, () => trySave(quote, { offer_front_id: front })],
    ]
    for (const [table, id, attempt] of cases) {
      expect(await attempt(), `${table} live`).toBeUndefined()
      await trash(table, id)
      expect(await attempt(), table).toBe('23514')
    }
  })

  test('create_cabinet and create_drawer refuse a trashed accessory', async () => {
    const legs = await newAccessory('legs')
    const baseline = await rpcId('create_drawer', { p_name: unique('Szuflada'), p_back_height_mm: 84, p_accessories: [{ accessory_id: legs, quantity: 1 }] })
    expect((await service().from('drawers').delete().eq('id', baseline)).error).toBeNull()
    await trash('accessories', legs)
    const cabinet = await admin.rpc('create_cabinet', {
      p_name: unique('Szafka'),
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 510,
      p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
      p_accessories: [{ accessory_id: legs, quantity: 4 }],
    })
    expect(cabinet.error?.code).toBe('23514')
    const drawer = await admin.rpc('create_drawer', { p_name: unique('Szuflada'), p_back_height_mm: 84, p_accessories: [{ accessory_id: legs, quantity: 1 }] })
    expect(drawer.error?.code).toBe('23514')
  })

  test('copy_quote of a live project still works, and a trashed client is not viewable', async () => {
    const quote = await projectWith([await createCabinet()])
    expect((await admin.rpc('copy_quote', { p_id: quote })).error).toBeNull()

    const client = await insertId('clients', { name: unique('Klient') })
    expect((await admin.rpc('can_view_client', { p_id: client })).data).toBe(true)
    await trash('clients', client)
    expect((await admin.rpc('can_view_client', { p_id: client })).data).toBe(false)
  })
})
