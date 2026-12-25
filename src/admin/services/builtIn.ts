import { parsePrice } from '../accessories/price'
import { parseVat } from '../dictionary/vat'

export const BUILT_IN_SERVICES = [
  { key: 'edge_banding_price', id: 'service-edge-banding', label: 'Oklejanie – usługa (zł netto za metr bieżący)', name: 'Oklejanie – usługa' },
  { key: 'pvc_edge_price', id: 'service-pvc-edge', label: 'Obrzeże PCV (zł netto za metr bieżący)', name: 'Obrzeże PCV' },
  { key: 'panel_cutting_price', id: 'service-panel-cutting', label: 'Cięcie formatki (zł netto za sztukę)', name: 'Cięcie formatki' },
  { key: 'thick_banding_price', id: 'service-thick-banding', label: 'Oklejanie 36 mm (zł netto za metr bieżący)', name: 'Oklejanie 36 mm' },
  { key: 'panel_gluing_price', id: 'service-gluing', label: 'Sklejanie formatek (zł netto za m²)', name: 'Sklejanie formatek' },
  { key: 'worktop_joint_price', id: 'service-worktop-joint', label: 'Łączenie blatów — pasówka (zł netto za sztukę)', name: 'Łączenie blatów — pasówka' },
] as const

export type BuiltInServiceKey = (typeof BUILT_IN_SERVICES)[number]['key']

export type BuiltInServiceValues = Record<BuiltInServiceKey | 'vat_services', string>

export function parseBuiltInServices(values: BuiltInServiceValues): { patch: Record<BuiltInServiceKey | 'vat_services', number> } | { error: string } {
  const patch = {} as Record<BuiltInServiceKey | 'vat_services', number>
  for (const service of BUILT_IN_SERVICES) {
    const parsed = parsePrice(values[service.key])
    if (parsed === null) return { error: `${service.name}: podaj cenę, np. 3,50` }
    patch[service.key] = parsed
  }
  const vat = parseVat(values.vat_services)
  if (vat === null) return { error: 'VAT usług: podaj stawkę od 0 do 100' }
  return { patch: { ...patch, vat_services: vat } }
}
