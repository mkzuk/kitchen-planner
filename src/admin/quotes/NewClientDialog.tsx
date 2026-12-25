import { useEffect, useId } from 'react'
import ClientForm, { secondaryButton } from '../clients/ClientForm'
import { createClient, type Client, type ClientInput } from '../clients/api'

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase('pl') === b.trim().toLocaleLowerCase('pl')

export default function NewClientDialog({
  initial,
  clients,
  onLink,
  onClose,
}: {
  initial: ClientInput
  clients: Client[]
  onLink: (client: Client, created: boolean) => void
  onClose: () => void
}) {
  const titleId = useId()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl rounded-xl bg-bez-jasny p-6 shadow-lg">
        <h2 id={titleId} className="mb-3 font-serif text-xl font-bold">Nowy klient</h2>
        <ClientForm
          initial={initial}
          onSave={async (input) => onLink(await createClient(input), true)}
          onCancel={onClose}
          notice={(draft) => {
            const existing = draft.name.trim() ? clients.find((c) => sameName(c.name, draft.name)) : undefined
            return (
              existing && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-blad">Taki klient jest już w bazie</span>
                  <button type="button" onClick={() => onLink(existing, false)} className={secondaryButton}>Wybierz istniejącego</button>
                </div>
              )
            )
          }}
        />
      </div>
    </div>
  )
}
