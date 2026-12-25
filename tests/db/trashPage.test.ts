import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, test } from 'vitest'
import { seedAdmin } from '../../src/lib/seedAdmin'
import { adminClient, createTestUser, ensureSharedDefaults, mountingFor, newAccessory, signedInClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

let admin: SupabaseClient
let adminEmail: string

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

const fields = (name: string, extra: Record<string, unknown> = {}) => ({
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
  ...extra,
})

type Row = { kind: string; id: string; name: string; detail: string; status: string; deleted_at: string; deleted_by_email: string }

const list = async () => {
  const { data, error } = await admin.rpc('trash_list')
  if (error) throw error
  return data as Row[]
}

beforeAll(async () => {
  await ensureSharedDefaults()
  adminEmail = `admin-${crypto.randomUUID()}@example.com`
  await seedAdmin(service(), adminEmail, 'Haslo-123456')
  admin = await signedInClient(adminEmail, 'Haslo-123456')
})

describe('trash_list', () => {
  test('lists trashed rows of every kind newest first with who deleted them', async () => {
    const clientName = unique('Klient')
    const quoteName = unique('Kuchnia')
    const client = await insertId('clients', { name: clientName })
    const quote = await rpcId('create_quote', { p_name: quoteName })
    const saved = await admin.rpc('save_quote', { p_id: quote, p_fields: fields(quoteName, { client_id: client, client_name: clientName }), p_items: [] })
    expect(saved.error).toBeNull()

    const cabinetName = unique('Szafka')
    const cabinet = await rpcId('create_cabinet', {
      p_name: cabinetName,
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 510,
      p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
      p_accessories: await mountingFor('lower'),
    })
    const drawerName = unique('Szuflada')
    const drawer = await rpcId('create_drawer', { p_name: drawerName, p_back_height_mm: 84, p_accessories: [] })
    const accessoryName = unique('Akcesorium')
    const accessory = await newAccessory('legs', { name: accessoryName })
    const typeName = unique('Typ')
    const plateName = unique('Płyta')
    const worktopName = unique('Blat')
    const finishName = unique('Wykończenie')
    const frontName = unique('Front')
    const serviceName = unique('Usługa')

    const entries: [string, string, string, string][] = [
      ['quotes', 'quote', quote, quoteName],
      ['clients', 'client', client, clientName],
      ['cabinets', 'cabinet', cabinet, cabinetName],
      ['drawers', 'drawer', drawer, drawerName],
      ['accessories', 'accessory', accessory, accessoryName],
      ['accessory_types', 'accessory_type', await insertId('accessory_types', { name: typeName }), typeName],
      ['plate_categories', 'plate_category', await insertId('plate_categories', { name: plateName, price: 80, vat_rate: 23 }), plateName],
      ['worktop_categories', 'worktop_category', await insertId('worktop_categories', { name: worktopName, price: 250, vat_rate: 23 }), worktopName],
      ['front_finishes', 'front_finish', await insertId('front_finishes', { name: finishName, price: 100, unit: 'm2', vat_rate: 23 }), finishName],
      ['offer_fronts', 'offer_front', await insertId('offer_fronts', { name: frontName, price: 1000, vat_rate: 23 }), frontName],
      ['services', 'service', await insertId('services', { name: serviceName, unit: 'godz', price: 80, vat_rate: 23 }), serviceName],
    ]
    for (const [table, , id] of entries) {
      expect((await admin.from(table).delete().eq('id', id)).error, table).toBeNull()
    }

    const ids = new Set(entries.map(([, , id]) => id))
    const rows = (await list()).filter((r) => ids.has(r.id))
    expect(rows.map((r) => r.id)).toEqual([...entries].reverse().map(([, , id]) => id))
    for (const [, kind, id, name] of entries) {
      const row = rows.find((r) => r.id === id)!
      expect(row.kind).toBe(kind)
      expect(row.name).toBe(name)
      expect(row.deleted_by_email).toBe(adminEmail)
      expect(row.deleted_at).toBeTruthy()
    }
    const project = rows.find((r) => r.id === quote)!
    expect(project.detail).toBe(clientName)
    expect(project.status).toBe('active')
    const plain = rows.find((r) => r.id === drawer)!
    expect(plain.detail).toBe('')
    expect(plain.status).toBe('')
  })

  test('live rows are not listed and a missing deleter shows an empty e-mail', async () => {
    const live = await newAccessory('legs')
    const gone = await newAccessory('legs')
    expect((await admin.from('accessories').delete().eq('id', gone)).error).toBeNull()
    expect((await service().from('accessories').update({ deleted_by: null }).eq('id', gone)).error).toBeNull()
    const rows = await list()
    expect(rows.find((r) => r.id === live)).toBeUndefined()
    expect(rows.find((r) => r.id === gone)?.deleted_by_email).toBe('')
  })

  test('carpenters are refused', async () => {
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const carpenter = await signedInClient(user.email, user.password)
    expect((await carpenter.rpc('trash_list')).error?.code).toBe('42501')
  })
})

describe('trash_restore', () => {
  const restore = (kind: string, id: string) => admin.rpc('trash_restore', { p_kind: kind, p_id: id })
  const trash = async (table: string, id: string) => expect((await admin.from(table).delete().eq('id', id)).error, table).toBeNull()
  const row = async (table: string, id: string, columns = 'deleted_at, deleted_by, updated_at') =>
    (await service().from(table).select(columns).eq('id', id).single()).data! as unknown as Record<string, unknown>
  const cabinet = async (name = unique('Szafka')) =>
    rpcId('create_cabinet', {
      p_name: name,
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 510,
      p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
      p_accessories: await mountingFor('lower'),
    })

  test('brings a project back with its trashed cabinet and lists it; the live client is untouched', async () => {
    const clientName = unique('Klient')
    const client = await insertId('clients', { name: clientName })
    const cabinetName = unique('Szafka')
    const cab = await cabinet(cabinetName)
    const quoteName = unique('Kuchnia')
    const quote = await rpcId('create_quote', { p_name: quoteName })
    const saved = await admin.rpc('save_quote', {
      p_id: quote,
      p_fields: fields(quoteName, { client_id: client, client_name: clientName }),
      p_items: [{ cabinet_id: cab, wall: null, offset_mm: null }],
    })
    expect(saved.error).toBeNull()
    await trash('quotes', quote)
    await trash('cabinets', cab)
    const clientBefore = await row('clients', client)

    const { data, error } = await restore('quote', quote)
    expect(error).toBeNull()
    expect(data).toEqual([
      { kind: 'quote', id: quote, name: quoteName },
      { kind: 'cabinet', id: cab, name: cabinetName },
    ])
    expect((await row('quotes', quote)).deleted_at).toBeNull()
    expect((await row('cabinets', cab)).deleted_at).toBeNull()
    expect(await row('clients', client)).toEqual(clientBefore)
  })

  test('an accessory brings its trashed type back', async () => {
    const typeName = unique('Typ')
    const type = await insertId('accessory_types', { name: typeName })
    const accessoryName = unique('Akcesorium')
    const accessory = await insertId('accessories', { name: accessoryName, price: 1, type_id: type })
    await trash('accessories', accessory)
    await trash('accessory_types', type)

    const { data, error } = await restore('accessory', accessory)
    expect(error).toBeNull()
    expect(data).toEqual([
      { kind: 'accessory', id: accessory, name: accessoryName },
      { kind: 'accessory_type', id: type, name: typeName },
    ])
    expect((await row('accessory_types', type, 'deleted_at')).deleted_at).toBeNull()
  })

  test('a cabinet brings back its drawer and their shared accessory once', async () => {
    const runnerName = unique('Prowadnica')
    const runner = await newAccessory('runner', { name: runnerName })
    const drawerName = unique('Szuflada')
    const drawer = await rpcId('create_drawer', { p_name: drawerName, p_back_height_mm: 84, p_accessories: [{ accessory_id: runner, quantity: 2 }] })
    const cabinetName = unique('Szafka')
    const cab = await rpcId('create_cabinet', {
      p_name: cabinetName,
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 510,
      p_sections: [{ kind: 'drawer', drawer_id: drawer }],
      p_accessories: [...(await mountingFor('lower')), { accessory_id: runner, quantity: 1 }],
    })
    await trash('cabinets', cab)
    await trash('drawers', drawer)
    await trash('accessories', runner)

    const { data, error } = await restore('cabinet', cab)
    expect(error).toBeNull()
    expect(data).toHaveLength(3)
    expect(data[0]).toEqual({ kind: 'cabinet', id: cab, name: cabinetName })
    expect(data).toEqual(expect.arrayContaining([
      { kind: 'drawer', id: drawer, name: drawerName },
      { kind: 'accessory', id: runner, name: runnerName },
    ]))
  })

  test('a service comes back unless a live service took its name', async () => {
    const name = unique('Frezowanie')
    const restored = await insertId('services', { name, unit: 'szt', price: 150, vat_rate: 23 })
    await trash('services', restored)
    expect(await restore('service', restored)).toMatchObject({ error: null, data: [{ kind: 'service', id: restored, name }] })

    const clashing = await insertId('services', { name: unique('Gięcie'), unit: 'mb', price: 90, vat_rate: 23 })
    await trash('services', clashing)
    const clashName = (await row('services', clashing, 'name')).name as string
    await insertId('services', { name: clashName.toUpperCase(), unit: 'mb', price: 90, vat_rate: 23 })
    const { error } = await restore('service', clashing)
    expect(error?.code).toBe('23505')
    expect(error?.message).toBe(`Istnieje już usługa o nazwie „${clashName}” — zmień jego nazwę i spróbuj ponownie.`)
  })

  test('a project brings its trashed extra service back', async () => {
    const serviceName = unique('Frezowanie')
    const svc = await insertId('services', { name: serviceName, unit: 'szt', price: 150, vat_rate: 23 })
    const quoteName = unique('Kuchnia')
    const quote = await rpcId('create_quote', { p_name: quoteName })
    const services = [{ service_id: svc, quantity: 1, price: 150, vat_rate: 23 }]
    expect((await admin.rpc('save_quote', { p_id: quote, p_fields: fields(quoteName), p_items: [], p_services: services })).error).toBeNull()
    await trash('quotes', quote)
    await trash('services', svc)

    const { data, error } = await restore('quote', quote)
    expect(error).toBeNull()
    expect(data).toEqual([
      { kind: 'quote', id: quote, name: quoteName },
      { kind: 'service', id: svc, name: serviceName },
    ])
  })

  test('a name clash restores nothing', async () => {
    const typeName = unique('Typ')
    const type = await insertId('accessory_types', { name: typeName })
    const name = unique('Zawias')
    const accessory = await insertId('accessories', { name, price: 1, type_id: type })
    await trash('accessories', accessory)
    await trash('accessory_types', type)
    await newAccessory('legs', { name: name.toUpperCase() })

    const { error } = await restore('accessory', accessory)
    expect(error?.code).toBe('23505')
    expect(error?.message).toBe(`Istnieje już akcesorium o nazwie „${name}” — zmień jego nazwę i spróbuj ponownie.`)
    expect((await row('accessories', accessory)).deleted_at).not.toBeNull()
    expect((await row('accessory_types', type, 'deleted_at')).deleted_at).not.toBeNull()
  })

  test('one-off cabinets never clash with a restored cabinet', async () => {
    const name = unique('Szafka')
    const listed = await cabinet(name)
    await trash('cabinets', listed)
    const oneOff = await cabinet()
    expect((await service().from('cabinets').update({ name, listed: false }).eq('id', oneOff)).error).toBeNull()

    const { data, error } = await restore('cabinet', listed)
    expect(error).toBeNull()
    expect(data).toEqual([{ kind: 'cabinet', id: listed, name }])
  })

  test('a one-off cabinet is not a trash item: it comes back only with its project, unlisted', async () => {
    const once = await cabinet()
    const quoteName = unique('Kuchnia')
    const quote = await rpcId('create_quote', { p_name: quoteName })
    expect((await admin.rpc('save_quote', { p_id: quote, p_fields: fields(quoteName), p_items: [{ cabinet_id: once, wall: null, offset_mm: null }] })).error).toBeNull()
    expect((await service().from('cabinets').update({ listed: false }).eq('id', once)).error).toBeNull()
    await trash('quotes', quote)
    expect((await row('cabinets', once)).deleted_at).not.toBeNull()

    const rows = await list()
    expect(rows.find((r) => r.id === quote)).toBeDefined()
    expect(rows.find((r) => r.id === once)).toBeUndefined()
    expect((await restore('cabinet', once)).error?.code).toBe('P0002')
    expect((await admin.rpc('trash_purge', { p_kind: 'cabinet', p_id: once })).error?.code).toBe('P0002')

    const { data, error } = await restore('quote', quote)
    expect(error).toBeNull()
    expect(data).toEqual([{ kind: 'quote', id: quote, name: quoteName }])
    expect((await row('cabinets', once)).deleted_at).toBeNull()
  })

  test('restoring keeps updated_at and clears who deleted it', async () => {
    const front = await insertId('offer_fronts', { name: unique('Front'), price: 1000, vat_rate: 23 })
    await trash('offer_fronts', front)
    const before = await row('offer_fronts', front)
    expect(before.deleted_by).not.toBeNull()

    expect((await restore('offer_front', front)).error).toBeNull()
    expect(await row('offer_fronts', front)).toEqual({ deleted_at: null, deleted_by: null, updated_at: before.updated_at })
  })

  test('a live or unknown id is refused', async () => {
    const live = await newAccessory('legs')
    expect((await restore('accessory', live)).error?.code).toBe('P0002')
    expect((await restore('accessory', crypto.randomUUID())).error?.code).toBe('P0002')
    expect((await restore('nonsense', live)).error?.code).toBe('P0002')

    const purged = await newAccessory('legs')
    await trash('accessories', purged)
    expect((await admin.rpc('trash_purge', { p_kind: 'accessory', p_id: purged })).error).toBeNull()
    expect((await restore('accessory', purged)).error?.code).toBe('P0002')
  })

  test('carpenters are refused', async () => {
    const gone = await newAccessory('legs')
    await trash('accessories', gone)
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const carpenter = await signedInClient(user.email, user.password)
    expect((await carpenter.rpc('trash_restore', { p_kind: 'accessory', p_id: gone })).error?.code).toBe('42501')
    expect((await row('accessories', gone)).deleted_at).not.toBeNull()
  })
})

describe('trash_purge', () => {
  const purge = (kind: string, id: string, withDependencies?: boolean) =>
    admin.rpc('trash_purge', { p_kind: kind, p_id: id, ...(withDependencies === undefined ? {} : { p_with_dependencies: withDependencies }) })
  const candidates = async (quote: string) => {
    const { data, error } = await admin.rpc('trash_purge_candidates', { p_quote: quote })
    if (error) throw error
    return data as { kind: string; id: string; name: string }[]
  }
  const trash = async (table: string, id: string) => expect((await admin.from(table).delete().eq('id', id)).error, table).toBeNull()
  const exists = async (table: string, id: string) => ((await service().from(table).select('id').eq('id', id)).data ?? []).length > 0
  const cabinet = async (name = unique('Szafka')) =>
    rpcId('create_cabinet', {
      p_name: name,
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 510,
      p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
      p_accessories: await mountingFor('lower'),
    })
  const item = (cabinet_id: string, accessories: string[] = []) => ({
    cabinet_id,
    wall: null,
    offset_mm: null,
    ...(accessories.length ? { extra_accessories: accessories.map((accessory_id) => ({ accessory_id, quantity: 1 })) } : {}),
  })
  const project = async (items: unknown[], extra: Record<string, unknown> = {}) => {
    const name = unique('Kuchnia')
    const id = await rpcId('create_quote', { p_name: name })
    const saved = await admin.rpc('save_quote', { p_id: id, p_fields: fields(name, extra), p_items: items })
    expect(saved.error).toBeNull()
    return { id, name }
  }
  const oneOff = async (cabinetId: string) =>
    expect((await service().from('cabinets').update({ listed: false }).eq('id', cabinetId)).error).toBeNull()

  test('deletes a trashed dictionary row for good', async () => {
    const frontName = unique('Front')
    const front = await insertId('offer_fronts', { name: frontName, price: 1000, vat_rate: 23 })
    await trash('offer_fronts', front)
    const { data, error } = await purge('offer_front', front)
    expect(error).toBeNull()
    expect(data).toEqual([{ kind: 'offer_front', id: front, name: frontName }])
    expect(await exists('offer_fronts', front)).toBe(false)
  })

  test('deletes a trashed service with its price history for good', async () => {
    const name = unique('Usługa')
    const id = await insertId('services', { name, unit: 'm2', price: 40, vat_rate: 23 })
    await trash('services', id)
    const { data, error } = await purge('service', id)
    expect(error).toBeNull()
    expect(data).toEqual([{ kind: 'service', id, name }])
    expect(await exists('services', id)).toBe(false)
    expect(((await service().from('service_prices').select('id').eq('item_id', id)).data ?? []).length).toBe(0)
  })

  test('a service used by a project cannot be trashed while the project lives nor purged while it is trashed; the project takes it along', async () => {
    const serviceName = unique('Gięcie')
    const svc = await insertId('services', { name: serviceName, unit: 'mb', price: 90, vat_rate: 23 })
    const quote = await project([])
    expect((await admin.rpc('save_quote', { p_id: quote.id, p_fields: fields(quote.name), p_items: [], p_services: [{ service_id: svc, quantity: 2, price: 90, vat_rate: 23 }] })).error).toBeNull()
    const live = await admin.from('services').delete().eq('id', svc)
    expect(live.error?.code).toBe('23503')
    expect(live.error?.message).toBe(`Używa tego projekt „${quote.name}”`)

    await trash('quotes', quote.id)
    await trash('services', svc)
    const { error } = await purge('service', svc)
    expect(error?.code).toBe('23503')
    expect(error?.message).toBe(`Używa tego usunięty projekt „${quote.name}”`)

    expect(await candidates(quote.id)).toEqual([{ kind: 'service', id: svc, name: serviceName }])
    const purged = await purge('quote', quote.id, true)
    expect(purged.error).toBeNull()
    expect(purged.data).toEqual([
      { kind: 'quote', id: quote.id, name: quote.name },
      { kind: 'service', id: svc, name: serviceName },
    ])
    expect(await exists('services', svc)).toBe(false)
  })

  test('a row restored in the meantime is refused and stays', async () => {
    const accessory = await newAccessory('legs')
    await trash('accessories', accessory)
    expect((await admin.rpc('trash_restore', { p_kind: 'accessory', p_id: accessory })).error).toBeNull()
    expect((await purge('accessory', accessory)).error?.code).toBe('P0002')
    expect(await exists('accessories', accessory)).toBe(true)

    const quote = await project([])
    await trash('quotes', quote.id)
    expect((await admin.rpc('trash_restore', { p_kind: 'quote', p_id: quote.id })).error).toBeNull()
    expect((await purge('quote', quote.id, true)).error?.code).toBe('P0002')
    expect(await exists('quotes', quote.id)).toBe(true)
  })

  test('refuses a row a trashed project still uses, naming it', async () => {
    const accessory = await newAccessory('legs')
    const quote = await project([item(await cabinet(), [accessory])])
    await trash('quotes', quote.id)
    await trash('accessories', accessory)

    const { error } = await purge('accessory', accessory)
    expect(error?.code).toBe('23503')
    expect(error?.message).toBe(`Używa tego usunięty projekt „${quote.name}”`)
    expect(await exists('accessories', accessory)).toBe(true)
  })

  test('a project goes with its one-off cabinets, and with its unique dependencies when asked', async () => {
    const clientName = unique('Klient')
    const client = await insertId('clients', { name: clientName })
    const once = await cabinet()
    const listedName = unique('Szafka')
    const listed = await cabinet(listedName)
    const onlyName = unique('Akcesorium')
    const only = await newAccessory('legs', { name: onlyName })
    const shared = await newAccessory('legs')
    const a = await project([item(once, [only, shared]), item(listed)], { client_id: client, client_name: clientName })
    const c = await project([item(await cabinet(), [shared])])
    await oneOff(once)
    await trash('quotes', c.id)
    await trash('quotes', a.id)
    await trash('cabinets', listed)
    await trash('accessories', only)
    await trash('accessories', shared)
    await trash('clients', client)

    expect(await candidates(a.id)).toEqual([
      { kind: 'cabinet', id: listed, name: listedName },
      { kind: 'accessory', id: only, name: onlyName },
      { kind: 'client', id: client, name: clientName },
    ])
    expect(await exists('quotes', a.id)).toBe(true)
    expect(await exists('cabinets', once)).toBe(true)

    const purged = await purge('quote', a.id, true)
    expect(purged.error).toBeNull()
    expect(purged.data).toEqual([
      { kind: 'quote', id: a.id, name: a.name },
      { kind: 'cabinet', id: listed, name: listedName },
      { kind: 'accessory', id: only, name: onlyName },
      { kind: 'client', id: client, name: clientName },
    ])
    for (const [table, id] of [['quotes', a.id], ['cabinets', once], ['cabinets', listed], ['accessories', only], ['clients', client]]) {
      expect(await exists(table, id), table).toBe(false)
    }
    expect(await exists('accessories', shared)).toBe(true)
    expect(await exists('quotes', c.id)).toBe(true)
  })

  test('what a candidate cabinet alone uses is a candidate; what another trashed cabinet uses is not', async () => {
    const drawerName = unique('Szuflada')
    const drawer = await rpcId('create_drawer', { p_name: drawerName, p_back_height_mm: 84, p_accessories: [] })
    const shared = await newAccessory('runner')
    const cabinetName = unique('Szafka')
    const own = await rpcId('create_cabinet', {
      p_name: cabinetName,
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 510,
      p_sections: [{ kind: 'drawer', drawer_id: drawer }],
      p_accessories: [...(await mountingFor('lower')), { accessory_id: shared, quantity: 1 }],
    })
    const other = await rpcId('create_cabinet', {
      p_name: unique('Szafka'),
      p_cabinet_type: 'lower',
      p_width_mm: 600,
      p_depth_mm: 510,
      p_sections: [{ kind: 'door', leaf_count: 1, items: [] }],
      p_accessories: [...(await mountingFor('lower')), { accessory_id: shared, quantity: 1 }],
    })
    const a = await project([item(own)])
    await trash('quotes', a.id)
    await trash('cabinets', own)
    await trash('cabinets', other)
    await trash('drawers', drawer)
    await trash('accessories', shared)

    expect(await candidates(a.id)).toEqual([
      { kind: 'cabinet', id: own, name: cabinetName },
      { kind: 'drawer', id: drawer, name: drawerName },
    ])
    expect((await purge('quote', a.id, true)).error).toBeNull()
    expect(await exists('drawers', drawer)).toBe(false)
    expect(await exists('accessories', shared)).toBe(true)
    expect(await exists('cabinets', other)).toBe(true)
  })

  test('without the flag dependencies stay', async () => {
    const once = await cabinet()
    const only = await newAccessory('legs')
    const a = await project([item(once, [only])])
    await oneOff(once)
    await trash('quotes', a.id)
    await trash('accessories', only)
    expect(await candidates(a.id)).toEqual([expect.objectContaining({ id: only })])

    expect(await purge('quote', a.id)).toMatchObject({ error: null, data: [{ kind: 'quote', id: a.id, name: a.name }] })
    expect(await exists('quotes', a.id)).toBe(false)
    expect(await exists('cabinets', once)).toBe(false)
    expect(await exists('accessories', only)).toBe(true)
    expect(await purge('accessory', only)).toMatchObject({ error: null, data: [expect.objectContaining({ kind: 'accessory', id: only })] })
    expect(await exists('accessories', only)).toBe(false)
  })

  test('a live or unknown id is refused; carpenters are refused', async () => {
    const live = await newAccessory('legs')
    expect((await purge('accessory', live)).error?.code).toBe('P0002')
    expect((await purge('accessory', crypto.randomUUID())).error?.code).toBe('P0002')
    expect((await purge('nonsense', live)).error?.code).toBe('P0002')
    const liveQuote = await project([])
    expect((await admin.rpc('trash_purge_candidates', { p_quote: liveQuote.id })).error?.code).toBe('P0002')
    expect(await exists('accessories', live)).toBe(true)

    const gone = await project([])
    await trash('quotes', gone.id)
    const user = await createTestUser()
    await service().from('profiles').update({ rola: 'stolarz' }).eq('id', user.id)
    const carpenter = await signedInClient(user.email, user.password)
    expect((await carpenter.rpc('trash_purge', { p_kind: 'quote', p_id: gone.id })).error?.code).toBe('42501')
    expect((await carpenter.rpc('trash_purge_candidates', { p_quote: gone.id })).error?.code).toBe('42501')
    expect(await exists('quotes', gone.id)).toBe(true)
  })
})
