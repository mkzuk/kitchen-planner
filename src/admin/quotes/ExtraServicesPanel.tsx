import { formatPrice } from '../accessories/price'
import { priceOn, type PriceEntry } from '../dictionary/prices'
import { grossFromInput } from '../dictionary/vat'
import { plural } from '../production/model/stageView'
import { UNIT_LABELS, type Service } from '../services/api'
import { newServiceKey, type ServiceRow } from './model/extraServices'
import PanelTitle from './PanelTitle'
import { panelBodyId } from './useCollapsedPanels'

const input = 'rounded-md border border-slad bg-pole px-2 py-1 focus:outline-2 focus:outline-akcent disabled:opacity-70'
const button = 'rounded-md px-3 py-1 text-sm border border-slad hover:bg-bez disabled:opacity-40'

export default function ExtraServicesPanel({ rows, services, prices, priceDate, editable, disabled, collapsed, onToggle, onChange }: {
  rows: ServiceRow[]
  services: Service[]
  prices: PriceEntry[]
  priceDate: string
  editable: boolean
  disabled: boolean
  collapsed: boolean
  onToggle: () => void
  onChange: (rows: ServiceRow[]) => void
}) {
  const byId = new Map(services.map((s) => [s.id, s]))
  const locked = !editable || disabled
  const update = (key: number, patch: Partial<ServiceRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const pick = (key: number, id: string) => {
    const s = byId.get(id)
    update(key, s ? { service_id: id, price: (priceOn(prices, id, priceDate) ?? s.price).toFixed(2).replace('.', ','), vat_rate: s.vat_rate } : { service_id: '' })
  }
  const choices = (row: ServiceRow) =>
    services
      .filter((s) => s.id === row.service_id || (s.is_active && !rows.some((r) => r.service_id === s.id)))
      .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  const canAdd = services.filter((s) => s.is_active && !rows.some((r) => r.service_id === s.id)).length > rows.filter((r) => !r.service_id).length
  return (
    <section className="flex flex-col gap-3 rounded-xl bg-bez-jasny p-4 shadow-sm">
      <div className="flex flex-wrap items-end gap-3">
        <PanelTitle id="services" name="Usługi dodatkowe" className="mr-auto self-center" collapsed={collapsed} onToggle={onToggle} hint={`${rows.length} ${plural(rows.length, 'usługa', 'usługi', 'usług')}`} />
        {editable && !collapsed && (
          <button
            onClick={() => onChange([...rows, { key: newServiceKey(), service_id: '', quantity: '1', price: '', vat_rate: 23, note: '' }])}
            disabled={disabled || !canAdd}
            className={button}
          >
            Dodaj usługę
          </button>
        )}
      </div>
      <div id={panelBodyId('services')} hidden={collapsed} className="overflow-x-auto">
        {rows.length === 0 ? (
          <p className="text-sm text-drewno-jasne">{services.some((s) => s.is_active) ? 'Brak usług dodatkowych w projekcie.' : 'Brak usług w cenniku — dodaj je w Słowniki › Cennik usług.'}</p>
        ) : (
          <table aria-label="Usługi dodatkowe w projekcie" className="w-full text-left text-sm">
            <thead className="border-b border-slad text-drewno-jasne">
              <tr>
                <th className="p-2 font-normal">Usługa</th>
                <th className="p-2 font-normal">Ilość</th>
                <th className="p-2 font-normal">Cena netto za jednostkę</th>
                <th className="p-2 font-normal">Uwagi</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const service = byId.get(r.service_id)
                const gross = grossFromInput(r.price, r.vat_rate)
                return (
                  <tr key={r.key} className="border-b border-slad/50 align-top">
                    <td className="p-2">
                      <select aria-label={`Usługa ${i + 1}`} value={r.service_id} disabled={locked} onChange={(e) => pick(r.key, e.target.value)} className={`${input} min-w-56`}>
                        <option value="">— wybierz —</option>
                        {choices(r).map((s) => (
                          <option key={s.id} value={s.id}>{`${s.name} (${UNIT_LABELS[s.unit]})`}</option>
                        ))}
                      </select>
                    </td>
                    <td className="whitespace-nowrap p-2">
                      <input aria-label={`Ilość usługi ${i + 1}`} inputMode="decimal" value={r.quantity} disabled={locked} onChange={(e) => update(r.key, { quantity: e.target.value })} className={`${input} w-20 text-right`} />{' '}
                      <span className="text-drewno-jasne">{service ? UNIT_LABELS[service.unit] : ''}</span>
                    </td>
                    <td className="p-2">
                      <input aria-label={`Cena netto usługi ${i + 1}`} inputMode="decimal" value={r.price} disabled={locked} onChange={(e) => update(r.key, { price: e.target.value })} className={`${input} w-28 text-right`} />
                      {gross !== null && <span className="block text-xs text-drewno-jasne">{`brutto ${formatPrice(gross)}`}</span>}
                    </td>
                    <td className="p-2">
                      <input aria-label={`Uwagi do usługi ${i + 1}`} value={r.note} disabled={locked} onChange={(e) => update(r.key, { note: e.target.value })} className={`${input} w-full min-w-40`} />
                    </td>
                    <td className="p-2 text-right">
                      {editable && (
                        <button aria-label={`Usuń usługę ${i + 1}`} onClick={() => onChange(rows.filter((x) => x.key !== r.key))} disabled={disabled} className="rounded-md border border-slad px-2 py-1 text-sm hover:bg-bez disabled:opacity-30">✕</button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
