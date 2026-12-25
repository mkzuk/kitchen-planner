import type { CabinetType } from '../cabinets/model/cabinetModel'
import type { OfferMode } from './api'
import { GROUPS } from './model/groups'

export type OfferState = { offer_mode: OfferMode; offer_front_id: string | null; offer_group_fronts: Partial<Record<CabinetType, string>> }
type Front = { id: string; name: string; is_active: boolean }

const selectClass = 'w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent disabled:opacity-70'

export default function OfferSettings({ value, fronts, disabled, onChange }: { value: OfferState; fronts: Front[]; disabled: boolean; onChange: (value: OfferState) => void }) {
  const offered = (current: string | null | undefined) => fronts.filter((f) => f.is_active || f.id === current).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  const setGroup = (group: CabinetType, id: string) => {
    const { [group]: _dropped, ...rest } = value.offer_group_fronts
    onChange({ ...value, offer_group_fronts: id ? { ...rest, [group]: id } : rest })
  }
  const projectName = fronts.find((f) => f.id === value.offer_front_id)?.name
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="quote-offer-mode" className="mb-1 block text-sm text-drewno-jasne">Oferta dla klienta</label>
          <select id="quote-offer-mode" value={value.offer_mode} disabled={disabled} onChange={(e) => onChange({ ...value, offer_mode: e.target.value as OfferMode })} className={selectClass}>
            <option value="cost">Koszt × współczynnik</option>
            <option value="fronts">Według cennika frontów</option>
          </select>
        </div>
        {value.offer_mode === 'fronts' && (
          <div>
            <label htmlFor="quote-offer-front" className="mb-1 block text-sm text-drewno-jasne">Rodzaj frontu w ofercie</label>
            <select id="quote-offer-front" value={value.offer_front_id ?? ''} disabled={disabled} onChange={(e) => onChange({ ...value, offer_front_id: e.target.value || null })} className={selectClass}>
              <option value="">— wybierz —</option>
              {offered(value.offer_front_id).map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          </div>
        )}
      </div>
      {value.offer_mode === 'fronts' && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {GROUPS.map(([group, label]) => (
            <div key={group}>
              <label htmlFor={`quote-offer-front-${group}`} className="mb-1 block text-sm text-drewno-jasne">{`Rodzaj frontu: ${label}`}</label>
              <select id={`quote-offer-front-${group}`} value={value.offer_group_fronts[group] ?? ''} disabled={disabled} onChange={(e) => setGroup(group, e.target.value)} className={selectClass}>
                <option value="">{`jak w projekcie${projectName ? `: ${projectName}` : ''}`}</option>
                {offered(value.offer_group_fronts[group]).map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
