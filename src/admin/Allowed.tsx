import { Navigate, Outlet } from 'react-router'
import { useGrants } from '../permissions/grants'
import { allows, MENU, moduleOn, visibleMenu, type AppModule, type MenuItem, type Requirement } from './menu'

export function Allowed({ requires, module }: { requires: Requirement; module?: AppModule }) {
  const grants = useGrants()
  return allows(grants, requires) && moduleOn(grants, module) ? <Outlet /> : <NoPermission />
}

export function NoPermission() {
  return (
    <section className="rounded-xl bg-bez-jasny p-6 shadow-sm">
      <h1 className="font-serif text-2xl font-bold">Brak uprawnień</h1>
      <p className="mt-2 text-drewno-jasne">Twoje konto nie ma dostępu do tej strony. Poproś managera o uprawnienie.</p>
    </section>
  )
}

const firstLink = (items: MenuItem[]): string | null => {
  for (const item of items) {
    const path = item.kind === 'link' ? item.path : firstLink(item.children)
    if (path) return path
  }
  return null
}

export function PanelHome() {
  const path = firstLink(visibleMenu(MENU, useGrants()))
  return path ? <Navigate to={`/admin/${path}`} replace /> : <Allowed requires="admin" />
}
