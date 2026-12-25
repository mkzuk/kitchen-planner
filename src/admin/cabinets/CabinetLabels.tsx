import { useState } from 'react'
import { CABINET_LABELS } from './cabinetLib'

const buttonClass = 'rounded-md px-3 py-1 text-sm'

export function LabelPicker({ value, onChange }: { value: string[]; onChange: (labels: string[]) => void }) {
  const toggle = (label: string) => onChange(CABINET_LABELS.filter((l) => (l === label ? !value.includes(l) : value.includes(l))))
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-sm text-drewno-jasne">Etykiety</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {CABINET_LABELS.map((label) => (
          <label key={label} className="flex items-center gap-1">
            <input type="checkbox" checked={value.includes(label)} onChange={() => toggle(label)} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function LabelChips({ labels }: { labels: string[] }) {
  if (!labels.length) return null
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {labels.map((l) => (
        <span key={l} className="rounded bg-bez px-1.5 py-0.5 text-xs font-normal text-drewno-jasne">{l}</span>
      ))}
    </span>
  )
}

export function LabelsDialog({ name, initial, onSave, onClose }: { name: string; initial: string[]; onSave: (labels: string[]) => Promise<void>; onClose: () => void }) {
  const [labels, setLabels] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="cabinet-labels-title" className="mx-auto max-w-lg rounded-xl bg-bez-jasny p-4 shadow-lg">
        <h2 id="cabinet-labels-title" className="mb-3 font-serif text-xl font-bold">{`Etykiety: ${name}`}</h2>
        <LabelPicker value={labels} onChange={setLabels} />
        {error && <p role="alert" className="mt-2 text-sm text-blad">{error}</p>}
        <div className="mt-4 flex gap-2">
          <button onClick={() => onSave(labels).catch((e: Error) => setError(e.message))} className={`${buttonClass} bg-akcent text-na-akcencie hover:brightness-110`}>Zapisz</button>
          <button onClick={onClose} className={`${buttonClass} border border-slad hover:bg-bez`}>Anuluj</button>
        </div>
      </div>
    </div>
  )
}
