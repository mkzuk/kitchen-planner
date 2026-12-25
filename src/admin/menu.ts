import type { PermissionKey } from '../permissions/catalog'

export type AppModule = 'production' | 'backups'
export const APP_MODULES: readonly AppModule[] = ['production', 'backups']
export type Requirement = 'admin' | 'superuser' | PermissionKey | PermissionKey[]
export type Grants = {
  admin: boolean
  superuser: boolean
  email: string
  keys: ReadonlySet<PermissionKey>
  modules: ReadonlySet<AppModule>
  hiddenModules?: ReadonlySet<AppModule>
  reloadModules?: () => void
}
export type MenuLink = { kind: 'link'; path: string; title: string; requires: Requirement; module?: AppModule }
export type MenuGroup = { kind: 'group'; id: string; title: string; children: MenuItem[]; module?: AppModule }
export type MenuItem = MenuLink | MenuGroup

export const NEEDS = {
  quotes: ['quotes.own', 'quotes.view_all'],
  clients: 'quotes.own',
  quoteSettings: ['settings.view', 'settings.edit', 'settings.own'],
  accessories: 'accessories.edit',
  cabinets: 'cabinets.edit',
  services: ['services.edit', 'settings.edit', 'settings.view'],
  settings: 'settings.edit',
  carpenters: 'carpenters.manage',
  admin: 'admin',
  superuser: 'superuser',
} satisfies Record<string, Requirement>

export const allows = (grants: Grants, requirement: Requirement | undefined) =>
  !requirement ||
  (requirement === 'superuser'
    ? grants.superuser
    : grants.admin || (requirement !== 'admin' && (Array.isArray(requirement) ? requirement : [requirement]).some((k) => grants.keys.has(k))))

export const moduleOn = (grants: Grants, module: AppModule | undefined) => !module || grants.superuser || grants.modules.has(module)

export function visibleMenu(items: MenuItem[], grants: Grants): MenuItem[] {
  return items.flatMap((item): MenuItem[] => {
    if (!moduleOn(grants, item.module)) return []
    if (item.kind === 'link') return allows(grants, item.requires) ? [item] : []
    const children = visibleMenu(item.children, grants)
    return children.length ? [{ ...item, children }] : []
  })
}

export const MENU: MenuItem[] = [
  {
    kind: 'group',
    id: 'quotes',
    title: 'Projekty',
    children: [
      {
        kind: 'group',
        id: 'quote-lists',
        title: 'Lista',
        children: [
          { kind: 'link', path: 'projekty/aktualne', title: 'W realizacji', requires: NEEDS.quotes },
          { kind: 'link', path: 'projekty/wszystkie', title: 'Wszystkie', requires: NEEDS.quotes },
        ],
      },
      { kind: 'link', path: 'projekty/parametry', title: 'Parametry domyślne', requires: NEEDS.quoteSettings },
    ],
  },
  {
    kind: 'group',
    id: 'production',
    title: 'Realizacje',
    module: 'production',
    children: [
      {
        kind: 'group',
        id: 'production-lists',
        title: 'Lista',
        children: [
          { kind: 'link', path: 'realizacje', title: 'Otwarte', requires: NEEDS.quotes },
          { kind: 'link', path: 'realizacje/wszystkie', title: 'Wszystkie', requires: NEEDS.quotes },
        ],
      },
      { kind: 'link', path: 'realizacje/harmonogram', title: 'Harmonogram', requires: NEEDS.quotes },
      { kind: 'link', path: 'realizacje/kalendarz', title: 'Kalendarz', requires: NEEDS.quotes },
      { kind: 'link', path: 'realizacje/normy', title: 'Normy', requires: NEEDS.settings },
    ],
  },
  {
    kind: 'group',
    id: 'dictionaries',
    title: 'Słowniki mebli i ustawienia',
    children: [
      {
        kind: 'group',
        id: 'accessories',
        title: 'Akcesoria',
        children: [
          { kind: 'link', path: 'slowniki/typy-akcesoriow', title: 'Typy akcesoriów', requires: NEEDS.accessories },
          { kind: 'link', path: 'slowniki/akcesoria', title: 'Lista akcesoriów', requires: NEEDS.accessories },
        ],
      },
      {
        kind: 'group',
        id: 'furniture',
        title: 'Meble',
        children: [
          { kind: 'link', path: 'slowniki/meble', title: 'Szafki', requires: NEEDS.cabinets },
          { kind: 'link', path: 'slowniki/szuflady', title: 'Szuflady', requires: NEEDS.cabinets },
        ],
      },
      { kind: 'link', path: 'slowniki/uslugi', title: 'Cennik usług', requires: NEEDS.services },
      { kind: 'link', path: 'slowniki/parametry', title: 'Materiały i parametry', requires: NEEDS.settings },
    ],
  },
  { kind: 'link', path: 'klienci', title: 'Klienci', requires: NEEDS.clients },
  {
    kind: 'group',
    id: 'users',
    title: 'Użytkownicy',
    children: [
      {
        kind: 'group',
        id: 'accounts',
        title: 'Konta',
        children: [
          { kind: 'link', path: 'uzytkownicy/managerowie', title: 'Managerowie', requires: NEEDS.admin },
          { kind: 'link', path: 'uzytkownicy/stolarze', title: 'Stolarze', requires: NEEDS.carpenters },
          { kind: 'link', path: 'uzytkownicy/klienci', title: 'Klienci zewnętrzni', requires: NEEDS.admin },
        ],
      },
      { kind: 'link', path: 'uzytkownicy/uprawnienia', title: 'Uprawnienia', requires: NEEDS.admin },
    ],
  },
  { kind: 'link', path: 'dane-firmy', title: 'Dane firmy', requires: NEEDS.admin },
  { kind: 'link', path: 'kopia-zapasowa', title: 'Kopia zapasowa', requires: NEEDS.admin, module: 'backups' },
  { kind: 'link', path: 'moduly', title: 'Moduły', requires: NEEDS.superuser },
  { kind: 'link', path: 'kosz', title: 'Kosz', requires: NEEDS.admin },
]

export const LEGACY_REDIRECTS: Record<string, string> = {
  stolarze: 'uzytkownicy/stolarze',
  'slownik-szafek': 'slowniki/meble',
  'slownik-akcesoriow': 'slowniki/akcesoria',
  parametry: 'slowniki/parametry',
  wyceny: 'projekty/aktualne',
  'projekty/ukonczone': 'projekty/wszystkie?stan=ukonczone',
  'projekty/wycofane': 'projekty/wszystkie?stan=wycofane',
  'ustawienia/wyceny': 'projekty/parametry',
  'projekty/archiwalne': 'projekty/wszystkie?stan=wycofane',
}

export function containsPath(item: MenuItem, path: string): boolean {
  return item.kind === 'link' ? item.path === path : item.children.some((c) => containsPath(c, path))
}
