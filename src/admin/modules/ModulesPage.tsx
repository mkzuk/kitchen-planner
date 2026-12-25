import { useEffect, useState } from 'react'
import { useGrants } from '../../permissions/grants'
import type { AppModule } from '../menu'
import { listModules, setModuleEnabled, type ModuleState } from './api'

const LABELS: Record<AppModule, string> = { production: 'Realizacje', backups: 'Kopia zapasowa' }

export default function ModulesPage() {
  const [modules, setModules] = useState<ModuleState[] | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const { reloadModules } = useGrants()

  useEffect(() => {
    listModules().then(setModules, (e: Error) => setMessage({ kind: 'error', text: e.message }))
  }, [])

  async function toggle(module: AppModule, enabled: boolean) {
    const update = (value: boolean) => setModules((list) => list && list.map((m) => (m.module === module ? { ...m, enabled: value } : m)))
    update(enabled)
    setMessage(null)
    try {
      await setModuleEnabled(module, enabled)
      reloadModules?.()
      setMessage({ kind: 'ok', text: 'Zapisano' })
    } catch (e) {
      update(!enabled)
      setMessage({ kind: 'error', text: (e as Error).message })
    }
  }

  return (
    <section>
      <h1 className="mb-2 font-serif text-2xl font-bold">Moduły</h1>
      <p className="mb-4 text-sm text-drewno-jasne">Wyłączony moduł znika z menu dla wszystkich oprócz superużytkowników.</p>
      {modules && (
        <ul className="flex max-w-md flex-col gap-2 rounded-xl bg-bez-jasny p-4 shadow-sm">
          {modules.map((m) => (
            <li key={m.module}>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={m.enabled} onChange={(e) => toggle(m.module, e.target.checked)} />
                {LABELS[m.module]}
              </label>
            </li>
          ))}
        </ul>
      )}
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={`mt-3 text-sm ${message.kind === 'error' ? 'text-blad' : 'text-drewno-jasne'}`}>
          {message.text}
        </p>
      )}
    </section>
  )
}
