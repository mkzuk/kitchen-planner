import { useEffect, useId, useRef, useState, type FormEvent } from 'react'

export type ConfirmWordRequest = {
  title: string
  message: string
  word: string
  warning?: string
  danger?: boolean
  option?: { label: string; disabled?: boolean; note?: string }
  onConfirm: (optionChecked: boolean) => Promise<void> | void
}

const normalize = (s: string) => s.trim().toLocaleLowerCase('pl')

export default function ConfirmWordDialog({ request, onClose }: { request: ConfirmWordRequest; onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [optionChecked, setOptionChecked] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const matches = normalize(typed) === normalize(request.word)

  useEffect(() => {
    input.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!matches || busy) return
    setBusy(true)
    try {
      await request.onConfirm(optionChecked && !request.option?.disabled)
    } finally {
      onClose()
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl bg-bez-jasny p-6 shadow-lg"
      >
        <h2 id={titleId} className="mb-3 font-serif text-xl font-bold">{request.title}</h2>
        <p className="mb-2">
          {request.message} <strong>{request.word}</strong>
        </p>
        {request.warning && <p className={`mb-3 text-sm ${request.danger ? 'text-blad' : 'text-drewno-jasne'}`}>{request.warning}</p>}
        {request.option && (
          <p className="mb-3 text-sm">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={optionChecked}
                disabled={request.option.disabled}
                onChange={(e) => setOptionChecked(e.target.checked)}
              />
              {request.option.label}
            </label>
            {request.option.disabled && request.option.note && <span className="ml-2 text-drewno-jasne">{request.option.note}</span>}
          </p>
        )}
        <input
          ref={input}
          aria-label={`Wpisz ${request.word}`}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          className="mb-4 w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent"
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-slad px-3 py-1 text-sm hover:bg-bez">
            Anuluj
          </button>
          <button
            type="submit"
            disabled={!matches || busy}
            className="rounded-md bg-akcent px-3 py-1 text-sm text-na-akcencie hover:brightness-110 disabled:opacity-40"
          >
            {request.word}
          </button>
        </div>
      </form>
    </div>
  )
}
