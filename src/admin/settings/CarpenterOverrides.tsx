import { useEffect, useState } from 'react'
import { PERMISSIONS, type PermissionKey } from '../../permissions/catalog'
import { getOverrides, setOverride } from './permissionsApi'

export type Overrides = Partial<Record<PermissionKey, boolean>>

const SAVE_ERROR = 'Nie udało się zapisać uprawnień. Spróbuj ponownie.'
const LOAD_ERROR = 'Nie udało się wczytać uprawnień. Spróbuj ponownie.'
const selectClass = 'rounded-md border border-slad bg-pole px-2 py-1'

type Props = {
  userId: string
  label: string
  defaults: Record<PermissionKey, boolean>
  onChange?: (overrides: Overrides) => void
}

export default function CarpenterOverrides({ userId, label, defaults, onChange }: Props) {
  const [overrides, setOverrides] = useState<Overrides | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setOverrides(null)
    let cancelled = false
    getOverrides(userId).then(
      (o) => !cancelled && setOverrides(o),
      () => !cancelled && setError(LOAD_ERROR),
    )
    return () => {
      cancelled = true
    }
  }, [userId])

  function apply(next: Overrides) {
    setOverrides(next)
    onChange?.(next)
  }

  async function change(key: PermissionKey, raw: string) {
    if (!overrides) return
    const value = raw === '' ? null : raw === 'on'
    const previous = overrides
    const next = { ...overrides }
    if (value === null) delete next[key]
    else next[key] = value
    setError(null)
    apply(next)
    try {
      await setOverride(userId, key, value)
    } catch {
      apply(previous)
      setError(SAVE_ERROR)
    }
  }

  if (!overrides) return error ? <p className="text-blad">{error}</p> : <p className="text-drewno-jasne">Ładowanie…</p>

  return (
    <div className="flex flex-col gap-2">
      {error && <p role="alert" className="text-sm text-blad">{error}</p>}
      <div className="overflow-x-auto rounded-xl bg-bez-jasny shadow-sm">
        <table aria-label={label} className="block w-full text-left md:table">
          <thead className="hidden border-b border-slad text-sm text-drewno-jasne md:table-header-group">
            <tr>
              <th className="p-3 font-normal">Uprawnienie</th>
              <th className="p-3 text-center font-normal">Stan</th>
              <th className="p-3 text-right font-normal">Ustawienie</th>
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            {PERMISSIONS.map((p) => {
              const override = overrides[p.key]
              const effective = override ?? defaults[p.key]
              return (
                <tr key={p.key} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 border-b border-slad/50 p-3 last:border-0 md:table-row md:p-0">
                  <td className="col-span-2 md:p-3">
                    {p.label}
                    {override !== undefined && <span className="ml-2 rounded bg-bez px-1.5 py-0.5 text-xs text-drewno-jasne">Wyjątek</span>}
                  </td>
                  <td className={`w-10 text-sm font-medium md:w-auto md:p-3 md:text-center ${effective ? '' : 'text-drewno-jasne'}`}>{effective ? 'ON' : 'OFF'}</td>
                  <td className="text-right md:p-3">
                    <select
                      aria-label={`Wyjątek: ${p.label}`}
                      value={override === undefined ? '' : override ? 'on' : 'off'}
                      onChange={(e) => change(p.key, e.target.value)}
                      className={selectClass}
                    >
                      <option value="">{`Jak rola (${defaults[p.key] ? 'ON' : 'OFF'})`}</option>
                      <option value="on">ON</option>
                      <option value="off">OFF</option>
                    </select>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
