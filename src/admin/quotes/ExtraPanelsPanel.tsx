import { MAX_EDGES } from '../cabinets/model/edgeBanding'
import { plural } from '../production/model/stageView'
import { MAX_PANELS, newPanelRow, PANEL_ROLES, type PanelRow } from './model/extraPanels'
import { ROLE_LABELS, type MaterialRole } from './model/materials'
import PanelTitle from './PanelTitle'
import { panelBodyId } from './useCollapsedPanels'

const input = 'rounded-md border border-slad bg-pole px-2 py-1 focus:outline-2 focus:outline-akcent disabled:opacity-70'
const button = 'rounded-md px-3 py-1 text-sm border border-slad hover:bg-bez disabled:opacity-40'
const EDGES = Array.from({ length: MAX_EDGES + 1 }, (_, n) => n)

export default function ExtraPanelsPanel({ rows, editable, disabled, collapsed, onToggle, onChange }: {
  rows: PanelRow[]
  editable: boolean
  disabled: boolean
  collapsed: boolean
  onToggle: () => void
  onChange: (rows: PanelRow[]) => void
}) {
  const locked = !editable || disabled
  const update = (key: number, patch: Partial<PanelRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  return (
    <section className="flex flex-col gap-3 rounded-xl bg-bez-jasny p-4 shadow-sm">
      <PanelTitle id="extra-panels" name="Formatki dodatkowe" collapsed={collapsed} onToggle={onToggle} hint={`${rows.length} ${plural(rows.length, 'formatka', 'formatki', 'formatek')}`} />
      <div id={panelBodyId('extra-panels')} hidden={collapsed} className="flex flex-col gap-3">
        {rows.length === 0 ? (
          <p className="text-sm text-drewno-jasne">Brak formatek dodatkowych.</p>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label="Formatki dodatkowe w projekcie" className="w-full text-left text-sm">
              <thead className="border-b border-slad text-drewno-jasne">
                <tr>
                  <th className="p-2 font-normal">Nazwa</th>
                  <th className="p-2 font-normal">Długość (mm)</th>
                  <th className="p-2 font-normal">Szerokość (mm)</th>
                  <th className="p-2 font-normal">Ilość</th>
                  <th className="p-2 font-normal">Okleina na długości</th>
                  <th className="p-2 font-normal">Okleina na szerokości</th>
                  <th className="p-2 font-normal">Materiał</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.key} className="border-b border-slad/50 align-top">
                    <td className="p-2">
                      <input aria-label={`Nazwa formatki ${i + 1}`} value={r.name} disabled={locked} onChange={(e) => update(r.key, { name: e.target.value })} className={`${input} w-full min-w-40`} />
                    </td>
                    {(['length_mm', 'width_mm'] as const).map((dim) => (
                      <td key={dim} className="p-2">
                        <input aria-label={`${dim === 'length_mm' ? 'Długość' : 'Szerokość'} formatki ${i + 1}`} inputMode="numeric" value={r[dim]} disabled={locked} onChange={(e) => update(r.key, { [dim]: e.target.value })} className={`${input} w-20 text-right`} />
                      </td>
                    ))}
                    <td className="p-2">
                      <input aria-label={`Ilość formatki ${i + 1}`} inputMode="numeric" value={r.quantity} disabled={locked} onChange={(e) => update(r.key, { quantity: e.target.value })} className={`${input} w-16 text-right`} />
                    </td>
                    {(['edges_length', 'edges_width'] as const).map((edge) => (
                      <td key={edge} className="p-2">
                        <select aria-label={`Okleina na ${edge === 'edges_length' ? 'długości' : 'szerokości'} formatki ${i + 1}`} value={r[edge]} disabled={locked} onChange={(e) => update(r.key, { [edge]: Number(e.target.value) })} className={input}>
                          {EDGES.map((n) => (
                            <option key={n} value={n}>{n}</option>
                          ))}
                        </select>
                      </td>
                    ))}
                    <td className="p-2">
                      <select aria-label={`Materiał formatki ${i + 1}`} value={r.role} disabled={locked} onChange={(e) => update(r.key, { role: e.target.value as MaterialRole })} className={input}>
                        {PANEL_ROLES.map((role) => (
                          <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 text-right">
                      {editable && (
                        <button aria-label={`Usuń formatkę ${i + 1}`} onClick={() => onChange(rows.filter((x) => x.key !== r.key))} disabled={disabled} className="rounded-md border border-slad px-2 py-1 text-sm hover:bg-bez disabled:opacity-30">✕</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {editable && (
          <div>
            <button onClick={() => onChange([...rows, newPanelRow()])} disabled={disabled || rows.length >= MAX_PANELS} className={button}>Dodaj formatkę</button>
          </div>
        )}
      </div>
    </section>
  )
}
