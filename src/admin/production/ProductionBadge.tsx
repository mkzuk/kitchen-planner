import type { ProductionAssessment } from './model/delays'

export default function ProductionBadge({ assessment }: { assessment: ProductionAssessment }) {
  if (assessment.kind === 'late') return <span className="rounded-full bg-blad/10 px-2 py-0.5 text-sm text-blad">{assessment.reason}</span>
  if (assessment.kind === 'on_time') return <span className="rounded-full bg-akcent/15 px-2 py-0.5 text-sm text-akcent">na czas</span>
  return <span className="rounded-full bg-bez px-2 py-0.5 text-sm text-drewno-jasne">{assessment.reason}</span>
}
