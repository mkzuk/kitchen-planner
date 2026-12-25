import { useEffect, useState } from 'react'
import { todayIso } from '../dictionary/prices'
import { getFurnitureSettings } from '../plates/api'
import type { Quote } from '../quotes/api'
import type { QuoteRefs } from '../quotes/quoteRefs'
import { listOpenProductions, loadDaysOff } from './api'
import { workshopLoad, type OpenStage } from './model/capacity'
import { shortDay, workdaysLabel } from './model/dates'
import { estimateProduction } from './model/estimate'
import type { ProductionNorms } from './model/schedule'
import { stageTotals } from './model/stageTotals'

export default function EstimateHint({ quote, refs, startDate, dueDate }: { quote: Quote; refs: QuoteRefs; startDate: string; dueDate: string }) {
  const [norms, setNorms] = useState<ProductionNorms | null>(null)
  const [open, setOpen] = useState<{ stages: OpenStage[] }[]>([])

  useEffect(() => {
    let active = true
    Promise.resolve()
      .then(() => Promise.all([getFurnitureSettings(), listOpenProductions().catch(() => []), loadDaysOff()]))
      .then(([s, productions]) => active && s && (setOpen(productions), setNorms(s)))
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  if (!norms) return null
  const today = todayIso()
  const estimate = estimateProduction(stageTotals(quote, refs, norms.custom_assembly_minutes), norms, startDate, today, workshopLoad(open, norms, today))
  if (!estimate) return null
  const within = estimate.lacquer_days ? `, w tym ${estimate.lacquer_days} w lakierni` : estimate.delivery_days ? `, w tym ${estimate.delivery_days} na dostawę materiału` : ''
  return (
    <p className="text-sm text-drewno-jasne">
      {`Z norm warsztatu: ok. ${workdaysLabel(estimate.workdays)}${within} (start ${shortDay(estimate.start)}, koniec ${shortDay(estimate.end)}).${estimate.load_delay_days ? ` Inne realizacje wydłużają plan o ${workdaysLabel(estimate.load_delay_days)}.` : ''}`}
      {dueDate && dueDate < estimate.end && <span className="block text-blad">Termin ukończenia jest wcześniejszy, niż wychodzi z norm.</span>}
    </p>
  )
}
