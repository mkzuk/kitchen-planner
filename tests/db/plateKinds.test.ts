import { describe, expect, test } from 'vitest'
import { adminClient } from './helpers'

const service = () => adminClient()
const unique = (label: string) => `${label} ${crypto.randomUUID()}`

describe('plate kinds', () => {
  test('a plate is a board by default, a front board or an HDF for backs; the starter HDF and front boards have their kinds', async () => {
    const { data } = await service().from('plate_categories').insert({ name: unique('Płyta'), price: 100, vat_rate: 23 }).select('id, kind').single()
    expect(data!.kind).toBe('board')
    expect((await service().from('plate_categories').update({ kind: 'hdf' }).eq('id', data!.id).select('kind').single()).data).toEqual({ kind: 'hdf' })
    expect((await service().from('plate_categories').update({ kind: 'mdf' }).eq('id', data!.id)).error).not.toBeNull()
    expect((await service().from('plate_categories').select('kind').eq('name', 'HDF 3 mm').single()).data).toEqual({ kind: 'hdf' })
    expect((await service().from('plate_categories').update({ kind: 'front' }).eq('id', data!.id).select('kind').single()).data).toEqual({ kind: 'front' })
    expect((await service().from('plate_categories').select('kind').eq('name', 'Front: akryl mat').single()).data).toEqual({ kind: 'front' })
  })
})
