import { useEffect, useState, type ReactNode } from 'react'
import { APP_MODULES, type AppModule } from '../admin/menu'
import type { PermissionKey } from './catalog'
import { fetchEnabledModules, fetchMyPermissions } from './api'
import { GrantsContext } from './grants'

type Loaded = { admin: boolean; email: string; keys: ReadonlySet<PermissionKey>; modules: ReadonlySet<AppModule> }

export function GrantsProvider({ admin, superuser = false, email, children }: { admin: boolean; superuser?: boolean; email: string; children: ReactNode }) {
  const [loaded, setLoaded] = useState<Loaded | 'error' | null>(null)
  const [hidden, setHidden] = useState<ReadonlySet<AppModule>>(new Set())
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!superuser) return
    let ignore = false
    fetchEnabledModules().then(
      (enabled) => !ignore && setHidden(new Set(APP_MODULES.filter((m) => !enabled.includes(m)))),
      () => {},
    )
    return () => {
      ignore = true
    }
  }, [superuser, version])

  useEffect(() => {
    if (superuser) return
    let ignore = false
    Promise.all([admin ? [] : fetchMyPermissions(), fetchEnabledModules()]).then(
      ([keys, modules]) => !ignore && setLoaded({ admin, email, keys: new Set(keys), modules: new Set(modules) }),
      () => !ignore && setLoaded('error'),
    )
    return () => {
      ignore = true
    }
  }, [admin, superuser, email])

  if (superuser) {
    const reloadModules = () => setVersion((v) => v + 1)
    return <GrantsContext.Provider value={{ admin, superuser, email, keys: new Set(), modules: new Set(APP_MODULES), hiddenModules: hidden, reloadModules }}>{children}</GrantsContext.Provider>
  }
  if (loaded === 'error') return <p role="alert" className="p-8 text-blad">Nie udało się wczytać uprawnień. Odśwież stronę.</p>
  if (!loaded || loaded.email !== email || loaded.admin !== admin) return <p className="p-8 text-drewno-jasne">Ładowanie…</p>
  return <GrantsContext.Provider value={{ admin, superuser, email, keys: loaded.keys, modules: loaded.modules }}>{children}</GrantsContext.Provider>
}
