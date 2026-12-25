import { describe, expect, test } from 'vitest'
import { adminClient } from './helpers'

const service = () => adminClient()

describe('the starter placeholders', () => {
  test('are replaced by price list items: no placeholder accessory, plate or worktop is left, and the sample cabinets are gone or withdrawn', async () => {
    const names = async (table: string, list: string[]) => ((await service().from(table).select('name').in('name', list)).data ?? []).map((r) => r.name)
    expect(await names('accessories', ['Zawias Blum 1', 'Zawias Blum 2', 'Uchwyt'])).toEqual([])
    expect(await names('plate_categories', ['Płyta laminowana 18 mm biała', 'Płyta laminowana 18 mm dąb'])).toEqual([])
    expect(await names('worktop_categories', ['Blat laminowany 38 mm'])).toEqual([])
    const samples = (await service().from('cabinets').select('name, is_active').in('name', ['D60 – drzwi', 'D60 – 3 szuflady', 'D80 – szuflada + drzwi', 'G60 – 2 półki', 'S60 – słupek z szufladami'])).data ?? []
    expect(samples.filter((c) => c.is_active)).toEqual([])
  })
})
