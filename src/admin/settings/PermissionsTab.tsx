import { useEffect, useState } from 'react'
import { PERMISSIONS, type PermissionKey } from '../../permissions/catalog'
import CarpenterOverrides from './CarpenterOverrides'
import { getRoleDefaults, listCarpenters, setRoleDefault } from './permissionsApi'

const SAVE_ERROR = 'Nie udało się zapisać uprawnień. Spróbuj ponownie.'
const LOAD_ERROR = 'Nie udało się wczytać uprawnień. Spróbuj ponownie.'
const selectClass = 'rounded-md border border-slad bg-pole px-2 py-1'

export default function PermissionsTab() {
  const [defaults, setDefaults] = useState<Record<PermissionKey, boolean> | null>(null)
  const [carpenters, setCarpenters] = useState<{ id: string; email: string }[] | null>(null)
  const [selected, setSelected] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getRoleDefaults().then(setDefaults, () => setError(LOAD_ERROR))
    listCarpenters().then(setCarpenters, () => setCarpenters([]))
  }, [])

  async function toggleDefault(key: PermissionKey, enabled: boolean) {
    setError(null)
    setDefaults((d) => (d ? { ...d, [key]: enabled } : d))
    try {
      await setRoleDefault(key, enabled)
    } catch {
      setDefaults((d) => (d ? { ...d, [key]: !enabled } : d))
      setError(SAVE_ERROR)
    }
  }

  if (!defaults) return error ? <p className="text-blad">{error}</p> : <p className="text-drewno-jasne">Ładowanie…</p>

  return (
    <div className="flex flex-col gap-8">
      {error && <p role="alert" className="text-sm text-blad">{error}</p>}
      <div className="overflow-x-auto rounded-xl bg-bez-jasny shadow-sm">
        <table aria-label="Uprawnienia ról" className="w-full text-left">
          <thead className="border-b border-slad text-sm text-drewno-jasne">
            <tr>
              <th className="p-3 font-normal">Uprawnienie</th>
              <th className="p-3 text-center font-normal">Manager</th>
              <th className="p-3 text-center font-normal">Stolarz (domyślnie)</th>
            </tr>
          </thead>
          <tbody>
            {PERMISSIONS.map((p) => (
              <tr key={p.key} className="border-b border-slad/50 last:border-0">
                <td className="p-3">{p.label}</td>
                <td className="p-3 text-center">
                  <input type="checkbox" checked disabled aria-label={`Admin: ${p.label}`} />
                </td>
                <td className="p-3 text-center">
                  <input
                    type="checkbox"
                    checked={defaults[p.key]}
                    aria-label={`Stolarz: ${p.label}`}
                    onChange={(e) => toggleDefault(p.key, e.target.checked)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section>
        <h2 className="mb-3 font-serif text-xl font-bold">Wyjątki dla stolarza</h2>
        {carpenters === null ? (
          <p className="text-drewno-jasne">Ładowanie…</p>
        ) : carpenters.length === 0 ? (
          <p className="text-drewno-jasne">Brak kont stolarzy</p>
        ) : (
          <>
            <div className="mb-4 flex items-center gap-2 text-sm">
              <label htmlFor="carpenter-select">Stolarz</label>
              <select id="carpenter-select" value={selected} onChange={(e) => setSelected(e.target.value)} className={selectClass}>
                <option value="">Wybierz stolarza</option>
                {carpenters.map((c) => (
                  <option key={c.id} value={c.id}>{c.email}</option>
                ))}
              </select>
            </div>
            {selected && (
              <CarpenterOverrides
                userId={selected}
                defaults={defaults}
                label={`Wyjątki: ${carpenters.find((c) => c.id === selected)?.email ?? ''}`}
              />
            )}
          </>
        )}
      </section>
    </div>
  )
}
