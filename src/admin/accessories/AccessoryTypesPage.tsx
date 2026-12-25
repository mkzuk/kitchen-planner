import { useEffect, useState, type FormEvent } from 'react'
import ConfirmWordDialog, { type ConfirmWordRequest } from '../dictionary/ConfirmWordDialog'
import { listAccessories } from './api'
import { createAccessoryType, deleteAccessoryType, listAccessoryTypes, type AccessoryType } from './types'

const inputClass = 'w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
const buttonClass = 'rounded-md px-3 py-1 text-sm'
const primaryButton = `${buttonClass} bg-akcent text-na-akcencie hover:brightness-110 disabled:opacity-60`
const secondaryButton = `${buttonClass} border border-slad hover:bg-bez disabled:opacity-50`

function TypeForm({ onSave, onCancel }: { onSave: (name: string) => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return setError('Podaj nazwę')
    setSaving(true)
    setError(null)
    try {
      await onSave(name.trim())
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mb-4 flex flex-wrap items-end gap-3 rounded-xl bg-bez-jasny p-4 shadow-sm">
      <div className="min-w-48 flex-1">
        <label htmlFor="accessory-type-name" className="mb-1 block text-sm text-drewno-jasne">Nazwa typu</label>
        <input id="accessory-type-name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
      </div>
      <button type="submit" disabled={saving} className={primaryButton}>Zapisz</button>
      <button type="button" onClick={onCancel} className={secondaryButton}>Anuluj</button>
      {error && <p role="alert" className="w-full text-sm text-blad">{error}</p>}
    </form>
  )
}

export default function AccessoryTypesPage() {
  const [types, setTypes] = useState<AccessoryType[] | null>(null)
  const [usage, setUsage] = useState<Map<string, number>>(new Map())
  const [loadError, setLoadError] = useState(false)
  const [adding, setAdding] = useState(false)
  const [rowError, setRowError] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<ConfirmWordRequest | null>(null)

  useEffect(() => {
    Promise.all([listAccessoryTypes(), listAccessories()]).then(([list, accessories]) => {
      setTypes(list)
      setUsage(accessories.reduce((m, a) => m.set(a.type_id, (m.get(a.type_id) ?? 0) + 1), new Map<string, number>()))
    }, () => setLoadError(true))
  }, [])

  async function add(name: string) {
    const created = await createAccessoryType(name)
    setTypes((list) => [...(list ?? []), created].sort((a, b) => a.name.localeCompare(b.name, 'pl')))
    setAdding(false)
  }

  function remove(t: AccessoryType) {
    setConfirmation({
      title: 'Przenieść do kosza?',
      message: `Aby przenieść „${t.name}” do kosza, wpisz`,
      warning: 'Pozycję można przywrócić w koszu.',
      danger: false,
      word: 'Usuń',
      onConfirm: async () => {
        setRowError(null)
        try {
          await deleteAccessoryType(t.id)
          setTypes((list) => (list ?? []).filter((x) => x.id !== t.id))
        } catch (e) {
          setRowError((e as Error).message)
        }
      },
    })
  }

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto font-serif text-2xl font-bold">Typy akcesoriów</h1>
        <button onClick={() => setAdding(true)} disabled={adding} className={primaryButton}>Dodaj typ</button>
      </div>
      {adding && <TypeForm onSave={add} onCancel={() => setAdding(false)} />}
      {rowError && <p role="alert" className="mb-3 text-sm text-blad">{rowError}</p>}
      {loadError ? (
        <p className="text-blad">Nie udało się wczytać typów akcesoriów. Spróbuj ponownie.</p>
      ) : types === null ? (
        <p className="text-drewno-jasne">Ładowanie…</p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-bez-jasny shadow-sm">
          <table className="w-full text-left">
            <thead className="border-b border-slad text-sm text-drewno-jasne">
              <tr>
                <th className="p-3 font-normal">Nazwa</th>
                <th className="p-3 font-normal">Akcesoriów</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {types.map((t) => {
                const used = usage.get(t.id) ?? 0
                const blocker = t.code ? 'Szafki wymagają tego typu (nogi, zawieszki)' : used > 0 ? 'Ten typ mają akcesoria' : undefined
                return (
                  <tr key={t.id} className="border-b border-slad/50 last:border-0">
                    <td className="p-3">{t.name}</td>
                    <td className="p-3 tabular-nums">{used}</td>
                    <td className="p-3 text-right">
                      <button onClick={() => remove(t)} disabled={!!blocker} title={blocker} className={secondaryButton}>
                        Usuń
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {confirmation && <ConfirmWordDialog request={confirmation} onClose={() => setConfirmation(null)} />}
    </section>
  )
}
