import { useState } from 'react'
import { inputClass } from './ui'

export default function DateField({ label, value, disabled = false, onCommit }: { label: string; value: string; disabled?: boolean; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)

  function commit() {
    if (draft === null) return
    setDraft(null)
    if (draft && draft !== value) onCommit(draft)
  }

  return (
    <input
      type="date"
      aria-label={label}
      value={draft ?? value}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
      className={`${inputClass} max-w-44`}
    />
  )
}
