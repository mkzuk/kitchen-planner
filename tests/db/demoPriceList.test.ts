import { describe, expect, test } from 'vitest'
import { adminClient } from './helpers'

const service = () => adminClient()

describe('the demo price list', () => {
  test('its accessories are in the dictionary with their types, including new lift, drawer system and lighting types', async () => {
    const { data } = await service()
      .from('accessories')
      .select('name, price, accessory_types(name)')
      .in('name', ['Zawias CLIP TOP Blumotion', 'Blum Aventos HK top', 'Blum Merivobox wysoki z BoxCap', 'Blum Movento 270–600 Blumotion', 'Zasilacz LED 33 W', 'Nóżki AXILO (60–200 mm)', 'Wkład na sztućce', 'Uchwyt frezowany w MDF połysk'])
      .order('name')
    expect(data!.map((a) => [a.name, Number(a.price), (a.accessory_types as unknown as { name: string }).name])).toEqual([
      ['Blum Aventos HK top', 345, 'Podnośnik'],
      ['Blum Merivobox wysoki z BoxCap', 135, 'System szuflad'],
      ['Blum Movento 270–600 Blumotion', 135, 'Prowadnica'],
      ['Nóżki AXILO (60–200 mm)', 6, 'Nogi'],
      ['Uchwyt frezowany w MDF połysk', 25, 'Uchwyt'],
      ['Wkład na sztućce', 105, 'Inne'],
      ['Zasilacz LED 33 W', 40, 'Oświetlenie'],
      ['Zawias CLIP TOP Blumotion', 20, 'Zawias'],
    ])
  })

  test('its worktops and boards are in their dictionaries; boards keep their price per m²', async () => {
    const worktops = (await service().from('worktop_categories').select('name, price').in('name', ['Blat 600 × 38 mm', 'Blat 920 × 38 mm']).order('name')).data!
    expect(worktops.map((w) => [w.name, Number(w.price)])).toEqual([['Blat 600 × 38 mm', 155], ['Blat 920 × 38 mm', 155]])
    const board = (await service().from('plate_categories').select('id').eq('name', 'Płyta 18 mm (45 zł/m²)').single()).data!
    expect(Number((await service().rpc('plate_m2_price_on', { p_item: board.id, p_date: '2026-10-01' })).data)).toBeCloseTo(45, 6)
  })
})
