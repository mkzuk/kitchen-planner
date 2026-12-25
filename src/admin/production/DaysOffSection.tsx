import { useEffect, useState, type FormEvent } from 'react'
import { useGrants } from '../../permissions/grants'
import { todayIso } from '../dictionary/prices'
import {
  addDaysOff,
  countShiftForDaysOff,
  countUnshiftForDaysOff,
  deleteDaysOff,
  loadDaysOff,
  renameDaysOff,
  shiftProductionsForDaysOff,
  unshiftProductionsForDaysOff,
} from './api'
import { groupDaysOff, newDaysOff, rangeError, type DayOffGroup } from './model/daysOff'
import type { DayOff } from './model/workdays'

const inputClass = 'rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
const secondaryButton = 'rounded-md border border-slad px-3 py-1 text-sm hover:bg-bez'
const primaryButton = 'rounded-md bg-akcent px-3 py-1 text-sm text-na-akcencie hover:brightness-110 disabled:opacity-40'
const NAME_MAX = 60

type Pending = { from: string; to: string; name: string; dates: string[]; count: number }
type Removal = { group: DayOffGroup; future: string[]; count: number }

const formatDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const formatRange = (from: string, to: string) => (from === to ? formatDate(from) : `${formatDate(from)}–${formatDate(to)}`)
function plural(n: number, one: string, few: string, many: string) {
  if (n === 1) return one
  const tens = n % 100
  return n % 10 >= 2 && n % 10 <= 4 && (tens < 12 || tens > 14) ? few : many
}

const workdays = (n: number) => plural(n, 'dzień roboczy', 'dni robocze', 'dni roboczych')
const realizations = (n: number) => plural(n, 'realizację', 'realizacje', 'realizacji')
const realizationsMoved = (n: number) =>
  plural(n, 'realizacja zostanie przesunięta', 'realizacje zostaną przesunięte', 'realizacji zostanie przesuniętych')

export default function DaysOffSection({ onChanged }: { onChanged?: () => void } = {}) {
  const canEdit = useGrants().admin
  const [days, setDays] = useState<DayOff[] | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [removal, setRemoval] = useState<Removal | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [renaming, setRenaming] = useState<{ group: DayOffGroup; name: string } | null>(null)
  const today = todayIso()

  useEffect(() => {
    loadDaysOff().then(setDays, (e: Error) => setMessage({ kind: 'error', text: e.message }))
  }, [])

  const validName = (value: string) => {
    const trimmed = value.trim()
    if (trimmed && trimmed.length <= NAME_MAX) return trimmed
    setMessage({ kind: 'error', text: `Podaj nazwę (od 1 do ${NAME_MAX} znaków).` })
    return null
  }

  async function prepare(event: FormEvent) {
    event.preventDefault()
    if (!from) return setMessage({ kind: 'error', text: 'Podaj datę dnia wolnego.' })
    const end = to || from
    const error = rangeError(from, end)
    if (error) return setMessage({ kind: 'error', text: error })
    const trimmed = validName(name)
    if (trimmed === null) return
    const dates = newDaysOff(from, end)
    if (!dates.length) return setMessage({ kind: 'error', text: to && to !== from ? 'W tym zakresie nie ma dni roboczych.' : 'Ten dzień jest już wolny.' })
    setBusy(true)
    try {
      setPending({ from, to: end, name: trimmed, dates, count: await countShiftForDaysOff(dates) })
      setMessage(null)
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  function reportMoved({ moved, failed }: { moved: number; failed: number }, prefix: string, suffix = '') {
    const text = `${prefix} ${moved} ${realizations(moved)}${suffix}.`
    setMessage(
      failed
        ? { kind: 'error', text: `${text} Nie udało się przesunąć ${failed} realizacji — popraw je w harmonogramie.` }
        : { kind: 'ok', text },
    )
  }

  async function add({ dates, name }: Pending) {
    setPending(null)
    setBusy(true)
    try {
      await addDaysOff(dates.map((date): DayOff => ({ date, name })))
      setDays(await loadDaysOff())
      setFrom('')
      setTo('')
      setName('')
      reportMoved(await shiftProductionsForDaysOff(dates), 'Przesunięto')
      onChanged?.()
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  async function rename(event: FormEvent) {
    event.preventDefault()
    if (!renaming) return
    const trimmed = validName(renaming.name)
    if (trimmed === null) return
    try {
      await renameDaysOff(renaming.group.dates, trimmed)
      setDays(await loadDaysOff())
      setRenaming(null)
      setMessage({ kind: 'ok', text: 'Zmieniono nazwę. Terminy realizacji bez zmian.' })
      onChanged?.()
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message })
    }
  }

  async function prepareRemoval(group: DayOffGroup) {
    const future = group.dates.filter((date) => date >= today)
    if (!future.length) return setRemoval({ group, future, count: 0 })
    setBusy(true)
    try {
      setRemoval({ group, future, count: await countUnshiftForDaysOff(future) })
      setMessage(null)
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  async function remove({ group, future }: Removal, shift: boolean) {
    setRemoval(null)
    setBusy(true)
    try {
      await deleteDaysOff(group.dates)
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message })
      setBusy(false)
      return
    }
    try {
      setDays(await loadDaysOff())
      if (shift) reportMoved(await unshiftProductionsForDaysOff(future), 'Usunięto. Przesunięto', ' wcześniej')
      else setMessage({ kind: 'ok', text: future.length ? 'Terminy realizacji nie cofają się same — popraw je w harmonogramie, jeśli trzeba.' : 'Usunięto.' })
    } catch (e) {
      setMessage({ kind: 'error', text: shift ? 'Usunięto. Nie udało się przesunąć realizacji — popraw je w harmonogramie.' : (e as Error).message })
    } finally {
      onChanged?.()
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="days-off-title" className="flex max-w-3xl flex-col gap-3 rounded-xl bg-bez-jasny p-4 shadow-sm">
      <h2 id="days-off-title" className="font-serif text-lg font-bold">Dni wolne</h2>
      <p className="text-sm text-drewno-jasne">Dodatkowe dni bez pracy w warsztacie. Otwarte realizacje przesuwają się o dodane dni.</p>
      {days === null ? null : days.length === 0 ? (
        <p className="text-sm text-drewno-jasne">Brak dodatkowych dni wolnych.</p>
      ) : (
        <ul className="flex flex-col">
          {groupDaysOff(days).map((group) => {
            const label = formatRange(group.from, group.to)
            const single = group.dates.length === 1
            const editing = renaming?.group.from === group.from ? renaming : null
            return (
              <li
                key={group.from}
                data-past={group.to < today || undefined}
                className={`flex items-center gap-4 border-b border-slad/50 py-2 last:border-0 ${group.to < today ? 'opacity-50' : ''}`}
              >
                {(single || editing) && <span className="shrink-0 tabular-nums">{label}</span>}
                {editing ? (
                  <form onSubmit={rename} className="mr-auto flex min-w-0 grow flex-wrap items-center gap-2">
                    <input
                      aria-label={`Nazwa ${label}`}
                      value={editing.name}
                      maxLength={NAME_MAX}
                      onChange={(e) => setRenaming({ ...editing, name: e.target.value })}
                      className={`${inputClass} min-w-0 grow py-1`}
                    />
                    <button type="submit" className={primaryButton}>Zapisz</button>
                    <button type="button" onClick={() => setRenaming(null)} className={secondaryButton}>Anuluj</button>
                  </form>
                ) : (
                  <span className="mr-auto min-w-0 truncate">{single ? group.name : `${group.name} · ${label} (${group.dates.length} dni)`}</span>
                )}
                {canEdit && !editing && (
                  <>
                    <button type="button" onClick={() => setRenaming({ group, name: group.name })} aria-label={`Zmień nazwę ${label}`} className={secondaryButton}>
                      Zmień nazwę
                    </button>
                    <button type="button" disabled={busy} onClick={() => prepareRemoval(group)} aria-label={`Usuń ${label}`} className={secondaryButton}>
                      Usuń
                    </button>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {canEdit && (
        <form onSubmit={prepare} className="flex flex-wrap items-end gap-3 border-t border-slad/50 pt-3">
          <label className="flex flex-col gap-1 text-sm text-drewno-jasne">
            Od
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-sm text-drewno-jasne">
            Do
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputClass} />
          </label>
          <label className="flex grow flex-col gap-1 text-sm text-drewno-jasne">
            Nazwa
            <input value={name} maxLength={NAME_MAX} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </label>
          <button type="submit" disabled={busy} className="rounded-md bg-akcent px-4 py-2 text-na-akcencie hover:brightness-110 disabled:opacity-40">
            {to && to !== from ? 'Dodaj dni wolne' : 'Dodaj dzień wolny'}
          </button>
        </form>
      )}
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={`text-sm ${message.kind === 'error' ? 'text-blad' : 'text-drewno-jasne'}`}>
          {message.text}
        </p>
      )}
      {pending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setPending(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="day-off-confirm-title" onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-xl bg-bez-jasny p-6 shadow-lg">
            <h2 id="day-off-confirm-title" className="mb-3 font-serif text-xl font-bold">
              {pending.from === pending.to
                ? `Dodać dzień wolny ${formatDate(pending.from)} (${pending.name})?`
                : `Dodać dni wolne ${formatRange(pending.from, pending.to)} (${pending.name})?`}
            </h2>
            <p className="mb-2">
              {pending.from === pending.to
                ? pending.count === 0
                  ? 'Żadna realizacja nie zostanie przesunięta.'
                  : `Przesunie to ${pending.count} ${realizations(pending.count)} o jeden dzień roboczy. Przy usuwaniu dnia możesz przesunąć realizacje z powrotem o ten dzień.`
                : `Dni robocze: ${pending.dates.length}. ${
                    pending.count === 0
                      ? 'Żadna realizacja nie zostanie przesunięta.'
                      : `Przesunie to ${pending.count} ${realizations(pending.count)} o ${pending.dates.length} ${workdays(pending.dates.length)}. Przy usuwaniu dni możesz przesunąć realizacje z powrotem o te dni.`
                  }`}
            </p>
            {pending.dates[0] < today && (
              <p className="mb-2 text-sm text-blad">{pending.from === pending.to ? 'Data jest w przeszłości.' : 'Zakres obejmuje daty z przeszłości.'}</p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setPending(null)} className={secondaryButton}>Anuluj</button>
              <button type="button" onClick={() => add(pending)} className={primaryButton}>Dodaj i przesuń</button>
            </div>
          </div>
        </div>
      )}
      {removal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setRemoval(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="day-off-remove-title" onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-xl bg-bez-jasny p-6 shadow-lg">
            <h2 id="day-off-remove-title" className="mb-3 font-serif text-xl font-bold">
              {removal.group.dates.length === 1
                ? `Usunąć dzień wolny ${formatDate(removal.group.from)} (${removal.group.name})?`
                : `Usunąć dni wolne ${formatRange(removal.group.from, removal.group.to)} (${removal.group.name})?`}
            </h2>
            {removal.future.length > 0 && (
              <p className="mb-2">
                {removal.count === 0
                  ? 'Żadna realizacja nie zostanie przesunięta.'
                  : `Uwaga: ${removal.count} ${realizationsMoved(removal.count)} o ${removal.future.length === 1 ? 'jeden dzień roboczy' : `najwyżej ${removal.future.length} ${workdays(removal.future.length)}`} wcześniej.`}
              </p>
            )}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setRemoval(null)} className={secondaryButton}>Anuluj</button>
              {removal.future.length > 0 ? (
                <>
                  <button type="button" onClick={() => remove(removal, false)} className={secondaryButton}>Usuń bez przesuwania</button>
                  <button type="button" onClick={() => remove(removal, true)} className={primaryButton}>Usuń i przesuń</button>
                </>
              ) : (
                <button type="button" onClick={() => remove(removal, false)} className={primaryButton}>Usuń</button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
