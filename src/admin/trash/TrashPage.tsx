import { useEffect, useMemo, useState } from 'react'
import ConfirmWordDialog, { type ConfirmWordRequest } from '../dictionary/ConfirmWordDialog'
import { formatDate } from '../quotes/dates'
import type { QuoteStatus } from '../quotes/api'
import { STATE_LABELS } from '../quotes/states'
import { listTrash, purgeCandidates, purgeFromTrash, restoreFromTrash, type TrashRef, type TrashRow } from './api'
import { purgeAccount, restoreAccount } from '../users/api'
import { KINDS, labelOf, restoredMessage, type TrashKind } from './model/kinds'

const inputClass = 'rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
const buttonClass = 'rounded-md border border-slad px-3 py-1 text-sm hover:bg-bez disabled:opacity-60'
const dangerButton = 'rounded-md border border-blad px-3 py-1 text-sm text-blad hover:bg-bez disabled:opacity-60'

const ROLE_LABELS: Record<string, string> = { admin: 'Manager', stolarz: 'Stolarz' }

const sameItem = (a: { kind: string; id: string }, b: { kind: string; id: string }) => a.kind === b.kind && a.id === b.id

export default function TrashPage() {
  const [rows, setRows] = useState<TrashRow[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [kind, setKind] = useState<'' | TrashKind>('')
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmation, setConfirmation] = useState<ConfirmWordRequest | null>(null)

  useEffect(() => {
    listTrash().then(setRows, () => setLoadError(true))
  }, [])

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return (rows ?? []).filter(
      (r) => (!kind || r.kind === kind) && `${r.name} ${r.kind === 'quote' ? r.detail : ''}`.toLowerCase().includes(query),
    )
  }, [rows, kind, search])

  const drop = (match: (r: TrashRow) => boolean) => setRows((list) => (list ?? []).filter((r) => !match(r)))

  function handleFailure(e: unknown, row: TrashRow) {
    setError((e as Error).message)
    if ((e as { code?: string }).code === 'P0002') drop((r) => sameItem(r, row))
  }

  async function restore(row: TrashRow) {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      let restored: TrashRef[]
      if (row.kind === 'profile') {
        await restoreAccount(row.id)
        restored = [{ kind: 'profile', id: row.id, name: row.name }]
      } else {
        restored = await restoreFromTrash(row.kind, row.id)
      }
      drop((r) => sameItem(r, row) || restored.some((x) => sameItem(x, r)))
      setMessage(restoredMessage(restored))
    } catch (e) {
      handleFailure(e, row)
    } finally {
      setBusy(false)
    }
  }

  async function askPurge(row: TrashRow) {
    setError(null)
    setMessage(null)
    let candidates: TrashRef[] = []
    if (row.kind === 'quote') {
      setBusy(true)
      try {
        candidates = await purgeCandidates(row.id)
      } catch (e) {
        return handleFailure(e, row)
      } finally {
        setBusy(false)
      }
    }
    const names = candidates.map((c) => c.name).sort((a, b) => a.localeCompare(b, 'pl'))
    setConfirmation({
      title: 'Usunąć trwale?',
      message: `Aby usunąć trwale „${row.name}”, wpisz`,
      warning: 'Tej operacji nie można cofnąć.',
      danger: true,
      word: 'Usuń',
      option:
        row.kind === 'quote'
          ? {
              label: `Usuń trwale też pozycje z kosza, których używa tylko ten projekt (${candidates.length})`,
              disabled: candidates.length === 0,
              note: names.join(', '),
            }
          : undefined,
      onConfirm: async (optionChecked) => {
        try {
          if (row.kind === 'profile') {
            await purgeAccount(row.id)
            drop((r) => sameItem(r, row))
            return
          }
          const purged = await purgeFromTrash(row.kind, row.id, optionChecked)
          drop((r) => purged.some((x) => sameItem(x, r)))
        } catch (e) {
          handleFailure(e, row)
        }
      },
    })
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="font-serif text-2xl font-bold">Kosz</h1>
      <div className="flex flex-wrap gap-3">
        <select aria-label="Rodzaj" value={kind} onChange={(e) => setKind(e.target.value as '' | TrashKind)} className={inputClass}>
          <option value="">Wszystkie rodzaje</option>
          {KINDS.map((k) => (
            <option key={k.key} value={k.key}>{k.label}</option>
          ))}
        </select>
        <input type="search" placeholder="Szukaj po nazwie" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputClass} w-full max-w-md`} />
      </div>
      {message && <p role="status" className="text-sm">{message}</p>}
      {error && <p role="alert" className="text-sm text-blad">{error}</p>}
      {loadError ? (
        <p className="text-blad">Nie udało się wczytać kosza. Spróbuj ponownie.</p>
      ) : rows === null ? (
        <p className="text-drewno-jasne">Ładowanie…</p>
      ) : visible.length === 0 ? (
        <p className="rounded-xl bg-bez-jasny p-6 text-center text-drewno-jasne shadow-sm">{rows.length === 0 ? 'Kosz jest pusty' : 'Brak pozycji spełniających warunki'}</p>
      ) : (
        <div className="rounded-xl bg-bez-jasny shadow-sm md:overflow-x-auto">
          <table aria-label="Kosz" className="block w-full text-left md:table">
            <thead className="hidden border-b border-slad text-sm text-drewno-jasne md:table-header-group">
              <tr>
                <th className="p-3 font-normal">Rodzaj</th>
                <th className="p-3 font-normal">Nazwa</th>
                <th className="p-3 font-normal">Usunięto</th>
                <th className="p-3"><span className="sr-only">Akcje</span></th>
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {visible.map((r) => (
                <tr key={`${r.kind}-${r.id}`} className="block border-b border-slad/50 p-3 last:border-0 md:table-row md:p-0">
                  <td className="block text-sm text-drewno-jasne md:table-cell md:p-3">{labelOf(r.kind)}</td>
                  <td className="block font-medium md:table-cell md:p-3">
                    {r.name}
                    {r.kind === 'profile' && <span className="font-normal">{` · ${ROLE_LABELS[r.detail] ?? r.detail}`}</span>}
                    {r.kind === 'quote' && (
                      <span className="font-normal">
                        {r.detail && ` · ${r.detail}`}
                        {r.status && r.status !== 'active' && (
                          <span className="ml-2 text-sm text-drewno-jasne">{STATE_LABELS[r.status as QuoteStatus] ?? r.status}</span>
                        )}
                      </span>
                    )}
                  </td>
                  <td className="block text-sm tabular-nums md:table-cell md:p-3">{`${formatDate(r.deleted_at)} · ${r.deleted_by_email}`}</td>
                  <td className="mt-2 flex gap-2 md:mt-0 md:table-cell md:p-3 md:whitespace-nowrap">
                    <button onClick={() => restore(r)} disabled={busy} className={buttonClass}>Przywróć</button>
                    <button onClick={() => askPurge(r)} disabled={busy} className={`${dangerButton} md:ml-2`}>Usuń trwale</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {confirmation && <ConfirmWordDialog request={confirmation} onClose={() => setConfirmation(null)} />}
    </section>
  )
}
