import { useId, useState } from 'react'
import { clampSize, MAX_PAGE_SIZE, type usePagination } from './usePagination'

const SIZES = [25, 50, 100, 250, 500, 1000]
const inputClass = 'w-24 rounded-md border border-slad bg-pole px-3 py-2 focus:outline-2 focus:outline-akcent'
const secondaryButton = 'rounded-md border border-slad px-3 py-2 hover:bg-bez disabled:opacity-40'

export default function Pagination({ pagination }: { pagination: Pick<ReturnType<typeof usePagination>, 'page' | 'pageCount' | 'size' | 'from' | 'to' | 'total' | 'setPage' | 'setSize'> }) {
  const { page, pageCount, size, from, to, total, setPage, setSize } = pagination
  const listId = useId()
  const [draft, setDraft] = useState<string | null>(null)

  function change(value: string) {
    setDraft(value)
    const n = Number(value)
    if (value.trim() === '' || !Number.isFinite(n)) return
    const next = clampSize(n)
    setSize(next)
    if (next !== n) setDraft(String(next))
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-drewno-jasne">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setPage(page - 1)} disabled={page <= 1} className={secondaryButton}>Poprzednia</button>
        <span>Strona {page} z {pageCount}</span>
        <button type="button" onClick={() => setPage(page + 1)} disabled={page >= pageCount} className={secondaryButton}>Następna</button>
      </div>
      <span>Pozycje {from}–{to} z {total}</span>
      <label className="flex items-center gap-2">
        Na stronie
        <input
          type="number"
          min={1}
          max={MAX_PAGE_SIZE}
          list={listId}
          value={draft ?? size}
          onChange={(e) => change(e.target.value)}
          onBlur={() => setDraft(null)}
          className={inputClass}
        />
        <datalist id={listId}>
          {SIZES.map((s) => <option key={s} value={s} />)}
        </datalist>
      </label>
    </div>
  )
}
