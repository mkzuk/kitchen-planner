import { useState, type FormEvent } from 'react'
import type { Cabinet } from '../cabinets/cabinetLib'
import type { CabinetModel } from '../cabinets/model/cabinetModel'
import { edgeAxes } from '../cabinets/model/edgeBanding'
import type { PanelSizes } from './model/materials'
import { applyPanelOverrides, editablePanels, oversizePanels, oversizeText } from './model/panelOverrides'

const AXIS_LABELS = ['szerokość', 'wysokość', 'głębokość']
const buttonClass = 'rounded-md px-3 py-1 text-sm'
const MAX_MM = 5000

const minMm = (thickness: number) => Math.floor(thickness) + 1
const typedMm = (text: string, min: number) => (/^\d+$/.test(text.trim()) && Number(text) >= min && Number(text) <= MAX_MM ? Number(text) : null)

export default function CabinetPanelsDialog({ name, model, cabinet, frozen, onSave, onRestore, onClose }: {
  name: string
  model: CabinetModel
  cabinet: Pick<Cabinet, 'width_mm' | 'depth_mm'>
  frozen: boolean
  onSave: (panels: PanelSizes) => void
  onRestore: () => void
  onClose: () => void
}) {
  const panels = editablePanels(model)
  const computed = panels.map((p) => p.dims.map(Math.round) as [number, number])
  const [texts, setTexts] = useState(() => computed.map((dims) => dims.map(String)))
  const [error, setError] = useState<string | null>(null)
  const typed = texts.map((pair, i) => pair.map((t) => typedMm(t, minMm(panels[i].thickness))))
  const valid = Object.fromEntries(panels.flatMap((p, i) => (typed[i][0] !== null && typed[i][1] !== null ? [[p.key, { dims: typed[i] as [number, number] }]] : [])))
  const oversize = oversizePanels(applyPanelOverrides(model, { panels: valid }), cabinet)

  const setText = (row: number, col: number, value: string) => {
    setError(null)
    setTexts((t) => t.map((pair, i) => (i === row ? pair.map((v, j) => (j === col ? value : v)) : pair)))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const wrong = typed.findIndex((pair) => pair.some((v) => v === null))
    if (wrong >= 0) return setError(`${panels[wrong].label}: wymiar od ${minMm(panels[wrong].thickness)} do ${MAX_MM} mm`)
    const changed = typed.some((pair, i) => pair.some((v, j) => v !== computed[i][j]))
    if (!frozen && !changed) return onClose()
    onSave(Object.fromEntries(panels.map((p, i) => [p.key, { dims: typed[i] as [number, number] }])))
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="cabinet-panels-title" className="mx-auto max-w-xl rounded-xl bg-bez-jasny p-4 shadow-lg">
        <h2 id="cabinet-panels-title" className="mb-1 font-serif text-xl font-bold">{`Formatki: ${name}`}</h2>
        <p className="mb-4 text-sm text-drewno-jasne">
          {frozen ? 'Formatki tej szafki są edytowane ręcznie.' : 'Po zapisaniu zmienionych wymiarów szafka przestanie się przeliczać — jej szerokość, głębokość i wysokość zostaną zablokowane do czasu „Przywróć formatki”.'}
        </p>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <table aria-label="Formatki szafki" className="w-full text-left text-sm">
            <thead className="text-xs text-drewno-jasne">
              <tr>
                <th className="py-1 font-normal">Formatka</th>
                <th className="px-1 py-1 font-normal">Wymiary (mm)</th>
                <th className="px-1 py-1 font-normal">Grubość</th>
              </tr>
            </thead>
            <tbody>
              {panels.map((p, i) => {
                const axes = edgeAxes(p.part)
                const warnings = oversize.filter((o) => o.key === p.key)
                return (
                  <tr key={p.key} className="border-t border-slad/40 align-top">
                    <th scope="row" className="py-2 pr-2 font-normal">{p.label}</th>
                    <td className="px-1 py-1">
                      <span className="flex items-center gap-1">
                        {axes.map((axis, j) => (
                          <span key={axis} className="contents">
                            {j > 0 && <span aria-hidden="true">×</span>}
                            <input
                              aria-label={`${p.label} — ${AXIS_LABELS[axis]}`}
                              title={AXIS_LABELS[axis]}
                              inputMode="numeric"
                              value={texts[i][j]}
                              onChange={(e) => setText(i, j, e.target.value)}
                              className="w-20 rounded-md border border-slad bg-pole px-1 py-0.5 text-sm"
                            />
                          </span>
                        ))}
                      </span>
                      {warnings.map((o) => (
                        <p key={o.dimension} className="mt-1 text-xs text-blad">{oversizeText(o)}</p>
                      ))}
                    </td>
                    <td className="px-1 py-2 tabular-nums text-drewno-jasne">{`${p.thickness} mm`}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {error && <p role="alert" className="text-sm text-blad">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={`${buttonClass} bg-akcent text-na-akcencie hover:brightness-110`}>Zapisz</button>
            <button type="button" onClick={onClose} className={`${buttonClass} border border-slad hover:bg-bez`}>Anuluj</button>
            {frozen && <button type="button" onClick={onRestore} className={`${buttonClass} ml-auto border border-slad hover:bg-bez`}>Przywróć formatki</button>}
          </div>
        </form>
      </div>
    </div>
  )
}
