import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import ConfirmWordDialog, { type ConfirmWordRequest } from '../dictionary/ConfirmWordDialog'
import { listQuotesOfClient, type Quote } from '../quotes/api'
import { STATE_LABELS } from '../quotes/states'
import { formatDate, formatDay } from '../quotes/dates'
import { createClient, deleteClient, listClients, updateClient, type Client, type ClientInput } from './api'
import ClientForm, { inputClass, primaryButton, secondaryButton } from './ClientForm'

const cell = 'border-b border-slad/50 px-2 py-2'

function ClientProjects({ projects, error }: { projects: Quote[] | null; error: boolean }) {
  if (error) return <p className="text-sm text-blad">Nie udało się wczytać projektów klienta.</p>
  if (!projects) return <p className="text-sm text-drewno-jasne">Ładowanie projektów…</p>
  if (projects.length === 0) return <p className="text-sm text-drewno-jasne">Ten klient nie ma jeszcze projektów.</p>
  return (
    <table aria-label="Projekty klienta" className="w-full text-left text-sm">
      <thead className="text-xs text-drewno-jasne">
        <tr>
          <th className="px-2 py-1 font-normal">Projekt</th>
          <th className="px-2 py-1 font-normal">Stan</th>
          <th className="px-2 py-1 font-normal">Realizacja</th>
          <th className="px-2 py-1 font-normal">Utworzono</th>
        </tr>
      </thead>
      <tbody>
        {projects.map((q) => (
          <tr key={q.id}>
            <td className={cell}>
              <Link to={`/admin/projekty/${q.id}`} className="font-medium text-akcent hover:underline">{q.name}</Link>
            </td>
            <td className={cell}>{STATE_LABELS[q.status]}</td>
            <td className={`${cell} tabular-nums`}>{`${q.start_date ? `od ${formatDay(q.start_date)}` : ''}${q.due_date ? ` do ${formatDay(q.due_date)}` : ''}`}</td>
            <td className={`${cell} tabular-nums`}>{formatDate(q.created_at)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function ClientsPage() {
  const [clients, setClients] = useState<Client[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(false)
  const [confirmation, setConfirmation] = useState<ConfirmWordRequest | null>(null)
  const [params, setParams] = useSearchParams()
  const selected = clients?.find((c) => c.id === params.get('klient')) ?? null
  const [projects, setProjects] = useState<{ clientId: string; list: Quote[] } | null>(null)
  const [projectsError, setProjectsError] = useState(false)
  const selectedProjects = projects && projects.clientId === selected?.id ? projects.list : null

  useEffect(() => {
    listClients().then(setClients, () => setLoadError(true))
  }, [])

  useEffect(() => {
    if (!selected) return
    listQuotesOfClient(selected.id).then(
      (list) => {
        setProjectsError(false)
        setProjects({ clientId: selected.id, list })
      },
      () => setProjectsError(true),
    )
  }, [selected])

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    return (clients ?? [])
      .filter((c) => `${c.name} ${c.phone} ${c.email} ${c.address}`.toLowerCase().includes(query))
      .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  }, [clients, search])

  const select = (id: string | null) => {
    setEditing(false)
    setParams(id ? { klient: id } : {}, { replace: true })
  }
  const replace = (saved: Client) => setClients((list) => (list ?? []).map((c) => (c.id === saved.id ? saved : c)))

  async function add(input: ClientInput) {
    const saved = await createClient(input)
    setClients((list) => [...(list ?? []), saved])
    setAdding(false)
    select(saved.id)
  }

  function remove(client: Client) {
    setConfirmation({
      title: 'Przenieść do kosza?',
      message: `Aby przenieść „${client.name}” do kosza, wpisz`,
      warning: 'Pozycję można przywrócić w koszu.',
      danger: false,
      word: 'Usuń',
      onConfirm: async () => {
        await deleteClient(client.id)
        setClients((list) => (list ?? []).filter((c) => c.id !== client.id))
        select(null)
      },
    })
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto font-serif text-2xl font-bold">Klienci</h1>
        <button onClick={() => setAdding(true)} disabled={adding} className={primaryButton}>Dodaj klienta</button>
      </div>
      {adding && (
        <div className="rounded-xl bg-bez-jasny p-4 shadow-sm">
          <ClientForm onSave={add} onCancel={() => setAdding(false)} />
        </div>
      )}
      <input
        type="search"
        placeholder="Szukaj po nazwie, telefonie, e-mailu lub adresie"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className={`${inputClass} max-w-md`}
      />
      {loadError ? (
        <p className="text-blad">Nie udało się wczytać klientów. Spróbuj ponownie.</p>
      ) : clients === null ? (
        <p className="text-drewno-jasne">Ładowanie…</p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-bez-jasny shadow-sm">
          <table aria-label="Klienci" className="w-full text-left">
            <thead className="border-b border-slad text-sm text-drewno-jasne">
              <tr>
                <th className="p-3 font-normal">Nazwa</th>
                <th className="p-3 font-normal">Telefon</th>
                <th className="p-3 font-normal">E-mail</th>
                <th className="p-3 font-normal">Adres</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => (
                <tr key={c.id} aria-selected={selected?.id === c.id} className={`border-b border-slad/50 last:border-0 ${selected?.id === c.id ? 'bg-akcent/15' : ''}`}>
                  <td className="p-3">
                    <button onClick={() => select(c.id)} className="text-left font-medium text-akcent hover:underline">{c.name}</button>
                  </td>
                  <td className="p-3 text-sm tabular-nums">{c.phone}</td>
                  <td className="p-3 text-sm">{c.email}</td>
                  <td className="p-3 text-sm">{c.address.split('\n')[0]}</td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={4} className="p-6 text-center text-drewno-jasne">{clients.length === 0 ? 'Brak klientów — dodaj pierwszego przyciskiem „Dodaj klienta”' : 'Brak klientów spełniających warunki'}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {selected && (
        <section aria-label={`Klient: ${selected.name}`} className="flex flex-col gap-3 rounded-xl bg-bez-jasny p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto font-serif text-xl font-bold">{selected.name}</h2>
            {!editing && <button onClick={() => setEditing(true)} className={secondaryButton}>Edytuj</button>}
            <button onClick={() => remove(selected)} disabled={!selectedProjects || selectedProjects.length > 0} className={`${secondaryButton} disabled:opacity-40`}>Usuń</button>
          </div>
          {selectedProjects && selectedProjects.length > 0 && <p className="text-xs text-drewno-jasne">Klienta z projektami nie można usunąć — najpierw usuń jego projekty.</p>}
          {editing ? (
            <ClientForm
              key={selected.id}
              initial={selected}
              onSave={async (input) => {
                replace(await updateClient(selected.id, input))
                setEditing(false)
              }}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
              <dt className="text-drewno-jasne">Telefon</dt>
              <dd>{selected.phone || '—'}</dd>
              <dt className="text-drewno-jasne">E-mail</dt>
              <dd>{selected.email || '—'}</dd>
              <dt className="text-drewno-jasne">Adres</dt>
              <dd className="whitespace-pre-line">{selected.address || '—'}</dd>
            </dl>
          )}
          <h3 className="font-serif text-lg font-bold">Projekty</h3>
          <ClientProjects projects={selectedProjects} error={projectsError} />
        </section>
      )}
      {confirmation && <ConfirmWordDialog request={confirmation} onClose={() => setConfirmation(null)} />}
    </section>
  )
}
