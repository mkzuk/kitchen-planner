import { lazy, Suspense, useState, type ReactNode } from 'react'
import { formatPrice } from '../../accessories/price'
import { accessoriesGross, accessoryVatOf, type VatOf } from '../../drawers/cost'
import { grossPrice } from '../../dictionary/vat'
import { accessoryBreakdown, DISHWASHER_FRONT_HINT, type AccessoryLine, type Cabinet } from '../cabinetLib'
import { cutList, PLATE_MIN_THICKNESS, type CabinetModel } from '../model/cabinetModel'
import type { CabinetLegs } from '../model/legs'
import FrontView from './FrontView'
import { hasWebGL, SceneBoundary } from './webgl'
import DisclosureSummary from '../../DisclosureSummary'
import ExpandablePanel from '../../ExpandablePanel'

const CabinetScene = lazy(() => import('./CabinetScene'))


const format = (mm: number) => mm.toLocaleString('pl-PL', { maximumFractionDigits: 1 })
const area = (m2: number) => m2.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function AccessoryList({ title, lines, total, vatOf }: { title: string; lines: AccessoryLine[]; total: number; vatOf: VatOf }) {
  return (
    <div>
      <h3 className="mb-1 text-xs text-drewno-jasne">{`${title} (ceny brutto)`}</h3>
      {lines.length === 0 ? (
        <p className="text-sm text-drewno-jasne">—</p>
      ) : (
        <ul aria-label={title} className="flex flex-col gap-0.5 text-sm">
          {lines.map((a) => (
            <li key={a.accessory_id} className="flex justify-between gap-3 tabular-nums">
              <span>{`${a.name} × ${a.quantity}`}</span>
              <span>{formatPrice(grossPrice(a.total, vatOf(a.accessory_id)))}</span>
            </li>
          ))}
          <li className="flex justify-between gap-3 border-t border-slad/50 pt-0.5 font-medium tabular-nums">
            <span>Razem brutto</span>
            <span>{formatPrice(accessoriesGross(lines, vatOf))}</span>
          </li>
          <li className="text-right text-xs text-drewno-jasne tabular-nums">{`netto ${formatPrice(total)}`}</li>
        </ul>
      )}
    </div>
  )
}

export type PreviewPanel = { name: string; a: number; b: number; thickness: number | null; quantity: number; m2: number; plate_name: string; net: number | null }

function plateTotals(panels: PreviewPanel[]): [string, number, number][] {
  const totals = new Map<string, [number, number]>()
  for (const p of panels) {
    if (p.net === null) continue
    const [m2, net] = totals.get(p.plate_name) ?? [0, 0]
    totals.set(p.plate_name, [m2 + p.m2, net + p.net])
  }
  return [...totals].map(([name, [m2, net]]) => [name, m2, Math.round(net * 100) / 100])
}

type Props = {
  model: CabinetModel
  label: string
  cabinet?: Pick<Cabinet, 'accessories' | 'sections'>
  vatOf?: VatOf
  plate?: { name: string; price: number } | null
  inQuote?: boolean
  colors?: (string | undefined)[]
  panels?: PreviewPanel[]
  legs?: CabinetLegs | null
  slideControl?: ReactNode
}

const HEIGHT_IN_QUOTE: Record<CabinetModel['cabinet_type'], string> = {
  lower: 'W projekcie szafka dolna ma wysokość szafek dolnych z ustawień projektu.',
  upper: 'W projekcie szafka górna ma wysokość szafek górnych z ustawień projektu.',
  tall: 'W projekcie wysokość słupka wpisujesz przy jego pozycji.',
  topper: 'W projekcie wysokość nadstawki wpisujesz przy jej pozycji.',
  overhead: 'W projekcie wysokość pawlacza wpisujesz przy jego pozycji.',
  dishwasher: 'Zmywarka to sam front — sięga do podłogi: wysokość szafek dolnych plus cokół z projektu.',
}

export default function CabinetPreview({ model, label, cabinet, vatOf = accessoryVatOf([]), plate, inQuote = false, colors, panels, legs, slideControl }: Props) {
  const [webgl] = useState(hasWebGL)
  const [transparentFronts, setTransparentFronts] = useState(true)
  const rows = cutList(model.parts).map((r) => {
    const m2 = (r.a * r.b * r.quantity) / 1_000_000
    return { ...r, cost: plate && r.thickness >= PLATE_MIN_THICKNESS ? Math.round(m2 * plate.price * 100) / 100 : null, m2 }
  })
  const plateRows = rows.filter((r) => r.thickness >= PLATE_MIN_THICKNESS)
  const plateArea = Math.round(plateRows.reduce((s, r) => s + r.m2, 0) * 100) / 100
  const breakdown = cabinet ? accessoryBreakdown(cabinet) : null
  const fallback = <FrontView model={model} label={label} legs={legs} />

  return (
    <figure aria-label={label} className="flex flex-col gap-2">
      <ExpandablePanel label={`${label} — widok 3D`} className="h-60 overflow-hidden rounded-lg border border-slad bg-pole sm:h-80 lg:h-[420px]">
        {webgl ? (
          <SceneBoundary fallback={fallback}>
            <Suspense fallback={<p className="p-6 text-center text-sm text-drewno-jasne">Ładowanie podglądu…</p>}>
              <CabinetScene model={model} transparentFronts={transparentFronts} label={label} colors={colors} legs={legs} />
            </Suspense>
            <span className="pointer-events-none absolute bottom-2 left-2 text-xs text-drewno-jasne">Przeciągnij, aby obrócić</span>
          </SceneBoundary>
        ) : (
          fallback
        )}
      </ExpandablePanel>
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs text-drewno-jasne">
        <span>
          {inQuote ? `Wysokość: ${model.height_mm} mm` : `Wysokość przykładowa: ${model.height_mm} mm. ${HEIGHT_IN_QUOTE[model.cabinet_type]}`}
        </span>
        {webgl && (
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={transparentFronts} onChange={(e) => setTransparentFronts(e.target.checked)} />
            Przezroczyste fronty
          </label>
        )}
      </figcaption>
      {slideControl ?? (model.slide_mm && <p className="text-sm text-drewno-jasne">{`Prowadnice szuflad: ${model.slide_mm} mm`}</p>)}
      {breakdown && (
        <div className="grid gap-3 rounded-lg border border-slad/60 p-3 sm:grid-cols-2">
          <AccessoryList title="Akcesoria szafki" lines={breakdown.own} total={breakdown.ownTotal} vatOf={vatOf} />
          <AccessoryList title="Akcesoria szuflad" lines={breakdown.drawers} total={breakdown.drawersTotal} vatOf={vatOf} />
        </div>
      )}
      {panels ? (
        <details className="text-sm">
          <DisclosureSummary className="text-drewno-jasne">{`Formatki (${panels.reduce((n, p) => n + p.quantity, 0)} szt.)`}</DisclosureSummary>
          <table aria-label={`Formatki: ${label}`} className="mt-2 w-full text-left tabular-nums">
            <thead className="text-xs text-drewno-jasne">
              <tr>
                <th className="py-1 font-normal">Formatka</th>
                <th className="py-1 font-normal">Wymiar (mm)</th>
                <th className="py-1 font-normal">Gr.</th>
                <th className="py-1 font-normal">Płyta</th>
                <th className="py-1 text-right font-normal">Szt.</th>
                <th className="whitespace-nowrap py-1 pl-4 text-right font-normal">Koszt płyty netto</th>
              </tr>
            </thead>
            <tbody>
              {panels.map((p, i) => (
                <tr key={i} className="border-t border-slad/50">
                  <td className="py-1">{p.name}</td>
                  <td className="py-1">{`${format(p.a)} × ${format(p.b)}`}</td>
                  <td className="py-1">{p.thickness ?? ''}</td>
                  <td className="py-1">{p.plate_name}</td>
                  <td className="py-1 text-right">{p.quantity}</td>
                  <td className="whitespace-nowrap py-1 pl-4 text-right">{p.net === null ? '—' : formatPrice(p.net)}</td>
                </tr>
              ))}
              {plateTotals(panels).map(([name, m2, net]) => (
                <tr key={name} className="border-t border-slad font-medium">
                  <td className="py-1" colSpan={5}>{`${name}: ${area(m2)} m²`}</td>
                  <td className="whitespace-nowrap py-1 pl-4 text-right">{formatPrice(net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : model.cabinet_type === 'dishwasher' ? (
        <p className="text-sm text-drewno-jasne">{DISHWASHER_FRONT_HINT}</p>
      ) : (
        <details className="text-sm">
          <DisclosureSummary className="text-drewno-jasne">{`Formatki (${rows.reduce((n, r) => n + r.quantity, 0)} szt.)`}</DisclosureSummary>
          <table aria-label={`Formatki: ${label}`} className="mt-2 w-full text-left tabular-nums">
            <thead className="text-xs text-drewno-jasne">
              <tr>
                <th className="py-1 font-normal">Formatka</th>
                <th className="py-1 font-normal">Wymiar (mm)</th>
                <th className="py-1 font-normal">Gr.</th>
                <th className="py-1 text-right font-normal">Szt.</th>
                {plate && <th className="whitespace-nowrap py-1 pl-4 text-right font-normal">Koszt płyty netto</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.name}|${r.a}|${r.b}|${r.thickness}`} className="border-t border-slad/50">
                  <td className="py-1">{r.name}</td>
                  <td className="py-1">{`${format(r.a)} × ${format(r.b)}`}</td>
                  <td className="py-1">{r.thickness}</td>
                  <td className="py-1 text-right">{r.quantity}</td>
                  {plate && <td className="whitespace-nowrap py-1 pl-4 text-right">{r.cost === null ? '—' : formatPrice(r.cost)}</td>}
                </tr>
              ))}
              <tr className="border-t border-slad font-medium">
                <td className="py-1" colSpan={4}>{plate ? `Płyta razem (${plate.name}): ${area(plateArea)} m²` : `Płyta korpusu razem: ${area(plateArea)} m²`}</td>
                {plate && <td className="whitespace-nowrap py-1 pl-4 text-right">{formatPrice(Math.round(plateArea * plate.price * 100) / 100)}</td>}
              </tr>
            </tbody>
          </table>
        </details>
      )}
    </figure>
  )
}
