import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { formatPrice } from '../accessories/price'
import { todayIso } from '../dictionary/prices'
import { moduleOn } from '../menu'
import { formatDate, formatDateTime, formatDay } from './dates'
import { useGrants } from '../../permissions/grants'
import { usePermission } from '../../permissions/usePermission'
import ConfirmWordDialog, { type ConfirmWordRequest } from '../dictionary/ConfirmWordDialog'
import { archiveQuote, completeQuote, copyQuote, createQuote, deleteQuote, listQuotes, reopenQuote, type Quote, type QuoteStatus } from './api'
import { deleteClient } from '../clients/api'
import { reopenProduction } from '../production/api'
import { clientPrice } from './model/quoteTotals'
import { OPEN_STATUSES, STATE_FILTERS, STATE_LABELS } from './states'
import { quoteTotalsOf, useQuoteRefs } from './quoteRefs'
import RowMenu from '../RowMenu'

const inputClass = 'w-full rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
const buttonClass = 'rounded-md px-3 py-1 text-sm'
const primaryButton = `${buttonClass} bg-akcent text-na-akcencie hover:brightness-110 disabled:opacity-60`
const secondaryButton = `${buttonClass} border border-slad hover:bg-bez disabled:opacity-40`
const CARD_LABEL = 'text-drewno-jasne min-[1420px]:hidden'
const EMAIL = 'block max-w-32 truncate text-xs text-drewno-jasne'
const stateDate = (q: Quote) =>
  ({ archived: q.archived_at, in_production: q.production_started_at, produced: q.produced_at, completed: q.completed_at, active: null })[q.status] ?? q.created_at

function NewQuoteForm({ onCancel }: { onCancel: () => void }) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return setError('Podaj nazwę projektu')
    setSaving(true)
    try {
      navigate(`/admin/projekty/${await createQuote(name)}`)
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mb-6 flex max-w-xl flex-col gap-3 rounded-xl bg-bez-jasny p-4 shadow-sm">
      <div>
        <label htmlFor="new-quote-name" className="mb-1 block text-sm text-drewno-jasne">Nazwa projektu</label>
        <input id="new-quote-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="np. Kuchnia Kowalscy" className={inputClass} />
      </div>
      {error && <p role="alert" className="text-sm text-blad">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className={primaryButton}>Utwórz</button>
        <button type="button" onClick={onCancel} className={secondaryButton}>Anuluj</button>
      </div>
    </form>
  )
}

export default function QuotesListPage({ onlyActive = false }: { onlyActive?: boolean }) {
  const navigate = useNavigate()
  const { refs, error: refsError } = useQuoteRefs()
  const [items, setItems] = useState<Quote[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [rowError, setRowError] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<ConfirmWordRequest | null>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [params, setParams] = useSearchParams()
  const stateFilter = onlyActive ? undefined : STATE_FILTERS.find((f) => f.param === params.get('stan'))
  const [today] = useState(todayIso)
  const canCopy = usePermission('quotes.from_existing')
  const canCreate = usePermission('quotes.own')
  const grants = useGrants()
  const production = moduleOn(grants, 'production')

  useEffect(() => {
    listQuotes('all').then(setItems, () => setLoadError(true))
  }, [])

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return (items ?? [])
      .filter((q) => (onlyActive ? OPEN_STATUSES.includes(q.status) : !stateFilter || q.status === stateFilter.status))
      .filter((q) => `${q.name} ${q.client_name}`.toLowerCase().includes(query))
  }, [items, search, stateFilter, onlyActive])

  async function run(action: () => Promise<void>) {
    setRowError(null)
    try {
      await action()
    } catch (e) {
      setRowError((e as Error).message)
    }
  }

  const drop = (id: string) => setItems((list) => (list ?? []).filter((q) => q.id !== id))
  const moveTo = (id: string, next: QuoteStatus) => setItems((list) => (list ?? []).map((q) => (q.id === id ? { ...q, status: next } : q)))

  function archive(q: Quote) {
    setConfirmation({
      title: 'Wycofać projekt?',
      message: `Aby wycofać „${q.name}”, wpisz`,
      warning: 'Wycofanego projektu nie można zmieniać — można go tylko skopiować jako nowy.',
      word: 'Wycofaj',
      onConfirm: () => run(async () => (await archiveQuote(q.id), moveTo(q.id, 'archived'))),
    })
  }

  function remove(q: Quote) {
    const clientId = q.client_id
    const clientHasOthers = !!clientId && (items ?? []).some((o) => o.id !== q.id && o.client_id === clientId)
    setConfirmation({
      title: 'Przenieść do kosza?',
      message: `Aby przenieść „${q.name}” do kosza, wpisz`,
      warning: 'Pozycję można przywrócić w koszu.',
      danger: false,
      word: 'Usuń',
      option: clientId ? { label: 'Usuń też klienta', disabled: clientHasOthers, note: 'klient ma inne projekty' } : undefined,
      onConfirm: (withClient) =>
        run(async () => {
          await deleteQuote(q.id)
          drop(q.id)
          if (withClient && clientId) await deleteClient(clientId)
        }),
    })
  }

  function reopenRealization(q: Quote) {
    setConfirmation({
      title: 'Przywrócić realizację?',
      message: `Aby przywrócić „${q.name}” do realizacji, wpisz`,
      warning: 'Postęp etapów zostaje bez zmian. Realizacja wróci na listę otwartych.',
      word: 'Przywróć',
      onConfirm: () => run(async () => (await reopenProduction(q.id), moveTo(q.id, 'in_production'))),
    })
  }

  const complete = (q: Quote) => run(async () => (await completeQuote(q.id), moveTo(q.id, 'completed')))
  const reopen = (q: Quote) => run(async () => (await reopenQuote(q.id), moveTo(q.id, 'active')))
  const copy = (q: Quote) => run(async () => navigate(`/admin/projekty/${await copyQuote(q.id)}`))

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto font-serif text-2xl font-bold">{onlyActive ? 'Projekty w realizacji' : 'Projekty'}</h1>
        {canCreate && <button onClick={() => setCreating(true)} disabled={creating} className={primaryButton}>Nowy projekt</button>}
      </div>
      {creating && <NewQuoteForm onCancel={() => setCreating(false)} />}
      <div className="mb-4 flex flex-wrap items-center gap-3">
      <input
        type="search"
        placeholder="Szukaj po nazwie lub kliencie"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className={`${inputClass} max-w-xs`}
      />
        {!onlyActive && (
        <select
          aria-label="Filtruj po stanie"
          value={stateFilter?.param ?? ''}
          onChange={(e) => setParams(e.target.value ? { stan: e.target.value } : {}, { replace: true })}
          className={`${inputClass} max-w-48`}
        >
          <option value="">Wszystkie stany</option>
          {STATE_FILTERS.map((f) => (
            <option key={f.param} value={f.param}>{f.label}</option>
          ))}
        </select>
        )}
      </div>
      {rowError && <p role="alert" className="mb-3 text-sm text-blad">{rowError}</p>}
      {refsError && <p className="mb-3 text-sm text-blad">Nie udało się wczytać słowników — ceny są niedostępne. Odśwież stronę.</p>}
      {loadError ? (
        <p className="text-blad">Nie udało się wczytać projektów. Spróbuj ponownie.</p>
      ) : items === null ? (
        <p className="text-drewno-jasne">Ładowanie…</p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-bez-jasny shadow-sm">
          <table className="block w-full text-left min-[1420px]:table">
            <thead className="hidden border-b border-slad text-sm text-drewno-jasne min-[1420px]:table-header-group">
              <tr>
                <th className="px-2 py-3 font-normal">Projekt</th>
                <th className="px-2 py-3 font-normal">Stan</th>
                <th className="px-2 py-3 font-normal">Realizacja</th>
                <th className="px-2 py-3 font-normal">Utworzono</th>
                <th className="px-2 py-3 font-normal">Ostatnia zmiana</th>
                <th className="px-2 py-3 font-normal">Szafki</th>
                <th className="px-2 py-3 text-right font-normal">Dla klienta</th>
                <th className="px-2 py-3 text-right font-normal">Nasz koszt netto</th>
                <th className="px-2 py-3" />
              </tr>
            </thead>
            <tbody className="block min-[1420px]:table-row-group">
              {visible.map((q) => {
                const t = refs ? quoteTotalsOf(q, refs) : null
                const discount = q.discount_pct ?? 0
                const client = t ? clientPrice(t, discount, q.architect_commission_pct ?? 0) : null
                const price = (v: number) => (t ? formatPrice(v) : refsError ? '—' : '…')
                const last = q.saves?.[0]
                return (
                  <tr key={q.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slad/50 p-3 last:border-0 min-[1420px]:table-row min-[1420px]:p-0">
                    <td className="w-full min-[1420px]:w-auto min-[1420px]:max-w-44 min-[1420px]:px-2 min-[1420px]:py-3">
                      <span className="block truncate font-medium" title={q.name}>{q.name}</span>
                      <span className="block truncate text-sm text-drewno-jasne" title={q.client_name || undefined}>{q.client_name || 'bez klienta'}</span>
                    </td>
                    <td className="text-sm min-[1420px]:px-2 min-[1420px]:py-3">
                      <span className="block">{STATE_LABELS[q.status]}</span>
                      {q.status !== 'active' && (
                        <span className="block text-xs tabular-nums text-drewno-jasne">{formatDate(stateDate(q))}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap text-sm tabular-nums min-[1420px]:px-2 min-[1420px]:py-3">
                      {q.start_date && <span className="block">{`od ${formatDay(q.start_date)}`}</span>}
                      {q.due_date ? (
                        <span className={`block ${q.status === 'active' && q.due_date < today ? 'text-blad' : ''}`}>
                          {`do ${formatDay(q.due_date)}${q.status === 'active' && q.due_date < today ? ' · po terminie' : ''}`}
                        </span>
                      ) : (
                        <span className="block text-drewno-jasne">bez terminu</span>
                      )}
                    </td>
                    <td className="text-sm min-[1420px]:px-2 min-[1420px]:py-3">
                      <span className="tabular-nums">{formatDate(q.created_at)}</span>
                      {q.author && <span className={EMAIL} title={q.author}>{q.author}</span>}
                    </td>
                    <td className="text-sm min-[1420px]:px-2 min-[1420px]:py-3">
                      {last ? (
                        <>
                          <span className="whitespace-nowrap tabular-nums">{formatDateTime(last.saved_at)}</span>
                          <span className={EMAIL} title={last.saved_by_email}>{last.saved_by_email}</span>
                        </>
                      ) : (
                        <span className="text-drewno-jasne">nie zapisano</span>
                      )}
                    </td>
                    <td className="text-sm tabular-nums min-[1420px]:px-2 min-[1420px]:py-3"><span className={CARD_LABEL}>Szafki: </span>{q.items.length + (q.custom_cabinets?.length ?? 0)}</td>
                    <td className="whitespace-nowrap text-sm tabular-nums min-[1420px]:px-2 min-[1420px]:py-3 min-[1420px]:text-right">
                      <span className="block font-medium"><span className={`${CARD_LABEL} font-normal`}>Dla klienta: </span>{price(client?.gross ?? 0)}</span>
                      <span className="block text-xs text-drewno-jasne">{`netto ${price(client?.net ?? 0)}`}</span>
                      {discount > 0 && <span className="block text-xs text-drewno-jasne">{`rabat ${String(discount).replace('.', ',')}%`}</span>}
                    </td>
                    <td className="whitespace-nowrap text-sm tabular-nums min-[1420px]:px-2 min-[1420px]:py-3 min-[1420px]:text-right"><span className={CARD_LABEL}>Nasz koszt netto: </span>{price(t?.base_net ?? 0)}</td>
                    <td className="w-full pt-2 min-[1420px]:w-auto min-[1420px]:px-2 min-[1420px]:py-3">
                      <div className="flex justify-end gap-2">
                        <Link to={`/admin/projekty/${q.id}`} className={`${secondaryButton} whitespace-nowrap`}>{q.status === 'archived' ? 'Podgląd' : 'Otwórz'}</Link>
                        <RowMenu
                            open={menuFor === q.id}
                            onToggle={() => setMenuFor((id) => (id === q.id ? null : q.id))}
                            onClose={() => setMenuFor(null)}
                            actions={q.status === 'archived' ? [
                              ...(canCopy ? [{ label: 'Kopiuj', run: () => copy(q) }] : []),
                              { label: 'Usuń', run: () => remove(q) },
                            ] : [
                              ...(q.status === 'completed' && production ? [{ label: 'Rozpocznij realizację', to: `/admin/projekty/${q.id}?start=1` }] : []),
                              ...(q.status === 'completed' ? [{ label: 'Przywróć do aktualnych', run: () => reopen(q) }] : []),
                              ...(production && (q.status === 'in_production' || q.status === 'produced') ? [{ label: 'Otwórz realizację', to: `/admin/realizacje/${q.id}` }] : []),
                              ...(production && grants.admin && q.status === 'produced' ? [{ label: 'Przywróć do realizacji', run: () => reopenRealization(q) }] : []),
                              ...(canCopy ? [{ label: 'Kopiuj', run: () => copy(q) }] : []),
                              ...(q.status === 'active' ? [{ label: 'Oznacz jako gotowy do realizacji', run: () => complete(q) }] : []),
                              { label: 'Wycofaj', run: () => archive(q) },
                              ...(q.status === 'active' || q.status === 'completed' ? [{ label: 'Usuń', run: () => remove(q) }] : []),
                            ]}
                          />
                      </div>
                    </td>
                  </tr>
                )
              })}
              {visible.length === 0 && (
                <tr className="block min-[1420px]:table-row">
                  <td colSpan={9} className="block p-6 text-center text-drewno-jasne min-[1420px]:table-cell">
                    {items.length === 0 ? 'Brak projektów — utwórz pierwszy przyciskiem „Nowy projekt”' : 'Brak projektów spełniających warunki'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {confirmation && <ConfirmWordDialog request={confirmation} onClose={() => setConfirmation(null)} />}
    </section>
  )
}
