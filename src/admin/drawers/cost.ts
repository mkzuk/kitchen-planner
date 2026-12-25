import { grossPrice } from '../dictionary/vat'

export type DrawerAccessory = { accessory_id: string; name: string; price: number; quantity: number }

export function drawerAccessoriesCost(drawer: { accessories: Pick<DrawerAccessory, 'price' | 'quantity'>[] }): number {
  const grosze = drawer.accessories.reduce((sum, a) => sum + Math.round(a.price * 100) * a.quantity, 0)
  return grosze / 100
}

export type VatOf = (accessoryId: string) => number

export function accessoryVatOf(accessories: { id: string; vat_rate: number }[]): VatOf {
  const vat = new Map(accessories.map((a) => [a.id, a.vat_rate]))
  return (id) => vat.get(id) ?? 23
}

export function accessoriesGross(items: Pick<DrawerAccessory, 'accessory_id' | 'price' | 'quantity'>[], vatOf: VatOf): number {
  const net = new Map<string, number>()
  for (const a of items) net.set(a.accessory_id, (net.get(a.accessory_id) ?? 0) + Math.round(a.price * 100) * a.quantity)
  return [...net].reduce((sum, [id, grosze]) => sum + Math.round(grossPrice(grosze / 100, vatOf(id)) * 100), 0) / 100
}
