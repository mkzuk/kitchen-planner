import { useEffect, useState, type FC } from 'react'
import { NavLink, useLocation } from 'react-router'
import { useGrants } from '../permissions/grants'
import { containsPath, MENU, visibleMenu, type MenuGroup, type MenuItem } from './menu'
import { BookIcon, BuildingIcon, ChevronDownIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon, FolderIcon, HammerIcon, ArchiveIcon, ToggleIcon, TrashIcon, UserCogIcon, UsersIcon } from './menuIcons'

const COLLAPSED_KEY = 'menu.collapsed'

const ICONS: Record<string, FC<{ className?: string }>> = {
  quotes: FolderIcon,
  production: HammerIcon,
  klienci: UsersIcon,
  dictionaries: BookIcon,
  users: UserCogIcon,
  'dane-firmy': BuildingIcon,
  'kopia-zapasowa': ArchiveIcon,
  moduly: ToggleIcon,
  kosz: TrashIcon,
}

const keyOf = (item: MenuItem) => (item.kind === 'link' ? item.path : item.id)

function storedCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === 'true'
  } catch {
    return false
  }
}

function storeCollapsed(value: boolean) {
  try {
    localStorage.setItem(COLLAPSED_KEY, String(value))
  } catch {
    // browser storage may be unavailable
  }
}

const topClass = (active: boolean) =>
  `flex w-full items-center gap-3 border-l-4 px-3 py-2 text-left ${active ? 'border-akcent text-akcent' : 'border-transparent hover:bg-bez'}`

function SubItem({ item, activePath }: { item: MenuItem; activePath: string }) {
  const [toggled, setToggled] = useState<boolean | null>(null)
  const containsActive = containsPath(item, activePath)

  useEffect(() => {
    if (containsActive) setToggled(null)
  }, [activePath, containsActive])

  if (item.kind === 'link') {
    return (
      <li>
        <NavLink
          to={`/admin/${item.path}`}
          end
          className={({ isActive }) => `flex items-center gap-2 rounded-md px-2 py-1.5 ${isActive ? 'bg-akcent/10 font-semibold text-akcent' : 'hover:bg-bez'}`}
        >
          {({ isActive }) => (
            <>
              <ChevronRightIcon className={`h-3.5 w-3.5 ${isActive ? 'text-akcent' : 'text-drewno-jasne'}`} />
              {item.title}
            </>
          )}
        </NavLink>
      </li>
    )
  }

  const expanded = toggled ?? true
  return (
    <li>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setToggled(!expanded)}
        className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left hover:bg-bez ${containsActive ? 'text-akcent' : ''}`}
      >
        {item.title}
        <ChevronDownIcon className={`h-4 w-4 text-drewno-jasne transition-transform ${expanded ? '' : '-rotate-90'}`} />
      </button>
      {expanded && (
        <ul className="ml-3 border-l border-slad pl-2">
          {item.children.map((c) => (
            <SubItem key={keyOf(c)} item={c} activePath={activePath} />
          ))}
        </ul>
      )}
    </li>
  )
}

const HiddenBadge = () => <span className="shrink-0 rounded-full bg-bez px-2 py-0.5 text-xs whitespace-nowrap text-drewno-jasne">ukryte dla innych</span>

function TopGroup({ item, open, active, hidden, activePath, onToggle }: { item: MenuGroup; open: boolean; active: boolean; hidden: boolean; activePath: string; onToggle(): void }) {
  const Icon = ICONS[item.id]
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={onToggle} className={`${topClass(active)} ${open ? 'bg-bez/60' : ''}`}>
        {Icon && <Icon />}
        <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
          {item.title}
          {hidden && <HiddenBadge />}
        </span>
        <ChevronDownIcon className={`h-4 w-4 shrink-0 text-drewno-jasne transition-transform ${open ? '' : '-rotate-90'}`} />
      </button>
      {open && (
        <ul className="my-1 ml-7 flex flex-col gap-0.5 pl-1">
          {item.children.map((c) => (
            <SubItem key={keyOf(c)} item={c} activePath={activePath} />
          ))}
        </ul>
      )}
    </li>
  )
}

export default function Sidebar() {
  const activePath = useLocation().pathname.replace(/^\/admin\/?/, '')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsedState] = useState(storedCollapsed)
  const [choice, setChoice] = useState<{ path: string; open: string | null } | null>(null)
  const [flyout, setFlyout] = useState<{ path: string; id: string; open: boolean } | null>(null)
  const grants = useGrants()
  const menu = visibleMenu(MENU, grants)
  const isHidden = (item: MenuItem) => grants.superuser && !!item.module && !!grants.hiddenModules?.has(item.module)

  useEffect(() => setMobileOpen(false), [activePath])

  const activeGroup = menu.find((i): i is MenuGroup => i.kind === 'group' && containsPath(i, activePath))
  const openGroup = choice?.path === activePath ? choice.open : (activeGroup?.id ?? null)
  const fly = flyout?.path === activePath ? flyout : null

  function setCollapsed(value: boolean) {
    setCollapsedState(value)
    storeCollapsed(value)
  }
  function toggleGroup(id: string) {
    setChoice({ path: activePath, open: openGroup === id ? null : id })
  }
  function showFlyout(id: string) {
    setFlyout((f) => (f?.path === activePath && f.id === id ? f : { path: activePath, id, open: false }))
  }

  return (
    <nav data-collapsed={collapsed} className={`shrink-0 ${collapsed ? 'md:w-14' : 'md:w-64'}`}>
      <button
        type="button"
        aria-expanded={mobileOpen}
        onClick={() => setMobileOpen(!mobileOpen)}
        className="mb-2 w-full rounded-md border border-slad px-3 py-2 text-left md:hidden"
      >
        Menu
      </button>
      <ul aria-label="Menu główne" className={`${mobileOpen ? 'flex' : 'hidden'} flex-col gap-0.5 md:flex`}>
        {menu.map((item) => {
          const Icon = ICONS[keyOf(item)]
          const active = containsPath(item, activePath)
          if (collapsed) {
            const id = keyOf(item)
            const shown = fly?.id === id
            const submenu = item.kind === 'group' && shown && fly.open
            return (
              <li key={id} className="relative" onMouseEnter={() => showFlyout(id)} onMouseLeave={() => setFlyout(null)}>
                {item.kind === 'link' ? (
                  <NavLink to={`/admin/${item.path}`} end aria-label={item.title} onFocus={() => showFlyout(id)} className={({ isActive }) => `${topClass(isActive)} justify-center px-2`}>
                    {Icon && <Icon />}
                  </NavLink>
                ) : (
                  <button
                    type="button"
                    aria-label={item.title}
                    aria-expanded={submenu}
                    onFocus={() => showFlyout(id)}
                    onClick={() => setFlyout({ path: activePath, id, open: !submenu })}
                    className={`${topClass(active)} justify-center px-2`}
                  >
                    {Icon && <Icon />}
                  </button>
                )}
                {shown && (
                  <div role="group" aria-label={item.title} className="absolute top-0 left-full z-30 min-w-56 rounded-r-lg bg-bez-jasny py-1 shadow-lg">
                    {item.kind === 'group' ? (
                      <button
                        type="button"
                        aria-label={`${item.title} — pokaż podmenu`}
                        aria-expanded={submenu}
                        onClick={() => setFlyout({ path: activePath, id, open: !submenu })}
                        className={`flex w-full items-center gap-3 px-3 py-2 text-left font-medium select-none hover:bg-bez ${active ? 'text-akcent' : ''}`}
                      >
                        {Icon && <Icon />}
                        <span className="flex-1 whitespace-nowrap">{item.title}</span>
                        {isHidden(item) && <HiddenBadge />}
                        <ChevronDownIcon className={`h-4 w-4 text-drewno-jasne transition-transform ${submenu ? '' : '-rotate-90'}`} />
                      </button>
                    ) : (
                      <NavLink to={`/admin/${item.path}`} end className={`flex items-center gap-3 px-3 py-2 font-medium select-none hover:bg-bez ${active ? 'text-akcent' : ''}`}>
                        {Icon && <Icon />}
                        <span className="flex-1 whitespace-nowrap">{item.title}</span>
                        {isHidden(item) && <HiddenBadge />}
                      </NavLink>
                    )}
                    {submenu && (
                      <ul className="flex flex-col gap-0.5 px-3 pb-2">
                        {item.children.map((c) => (
                          <SubItem key={keyOf(c)} item={c} activePath={activePath} />
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            )
          }
          if (item.kind === 'link') {
            return (
              <li key={item.path}>
                <NavLink to={`/admin/${item.path}`} end className={({ isActive }) => `${topClass(isActive)} ${isActive ? 'font-medium' : ''}`}>
                  {Icon && <Icon />}
                  <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                    {item.title}
                    {isHidden(item) && <HiddenBadge />}
                  </span>
                </NavLink>
              </li>
            )
          }
          return <TopGroup key={item.id} item={item} open={openGroup === item.id} active={active} hidden={isHidden(item)} activePath={activePath} onToggle={() => toggleGroup(item.id)} />
        })}
      </ul>
      <button
        type="button"
        onClick={() => setCollapsed(!collapsed)}
        aria-label={collapsed ? 'Rozwiń menu' : 'Zwiń menu'}
        title={collapsed ? 'Rozwiń menu' : 'Zwiń menu'}
        className={`mt-4 hidden items-center gap-2 px-3 py-2 text-sm text-drewno-jasne hover:text-drewno md:flex ${collapsed ? 'justify-center' : 'justify-end'}`}
      >
        {collapsed ? <ChevronsRightIcon className="h-4 w-4" /> : <ChevronsLeftIcon className="h-4 w-4" />}
        {!collapsed && 'Zwiń menu'}
      </button>
    </nav>
  )
}
