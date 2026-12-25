import { describe, expect, test } from 'vitest'
import { allows, MENU, visibleMenu, type MenuItem } from '../../src/admin/menu'
import { PERMISSIONS, type PermissionKey } from '../../src/permissions/catalog'

const titles = (items: MenuItem[]): unknown[] => items.map((i) => (i.kind === 'link' ? i.title : { [i.title]: titles(i.children) }))
const production = new Set(['production', 'backups'] as const)
const carpenter = (...keys: PermissionKey[]) => ({ admin: false, superuser: false, email: 's@x.pl', keys: new Set(keys), modules: production })
const admin = { admin: true, superuser: false, email: 'a@x.pl', keys: new Set<PermissionKey>(), modules: production }
const superuser = { ...admin, superuser: true }
const withoutModules = <T extends object>(grants: T) => ({ ...grants, modules: new Set<'production' | 'backups'>() })

describe('menu by permissions', () => {
  test('an admin sees the whole menu except the modules page, which only a superuser sees', () => {
    expect(visibleMenu(MENU, superuser)).toEqual(MENU)
    expect(titles(MENU).slice(-6).map((t) => (typeof t === 'string' ? t : Object.keys(t)[0]))).toEqual(['Klienci', 'Użytkownicy', 'Dane firmy', 'Kopia zapasowa', 'Moduły', 'Kosz'])
    expect(titles(visibleMenu(MENU, admin)).slice(-3)).toEqual(['Dane firmy', 'Kopia zapasowa', 'Kosz'])
  })

  test('the backups page is for administrators with the module on, and for a superuser always', () => {
    const shown = (grants: Parameters<typeof visibleMenu>[1]) => titles(visibleMenu(MENU, grants)).includes('Kopia zapasowa')
    expect(shown(admin)).toBe(true)
    expect(shown(carpenter(...PERMISSIONS.map((p) => p.key)))).toBe(false)
    expect(shown(withoutModules(admin))).toBe(false)
    expect(shown(withoutModules(superuser))).toBe(true)
  })

  test('a disabled module disappears for everyone except a superuser', () => {
    const groups = (grants: Parameters<typeof visibleMenu>[1]) => visibleMenu(MENU, grants).map((i) => i.title)
    expect(groups(admin)).toContain('Realizacje')
    expect(groups(withoutModules(admin))).not.toContain('Realizacje')
    expect(groups(withoutModules(carpenter('quotes.own')))).toEqual(['Projekty', 'Klienci'])
    expect(groups(withoutModules(superuser))).toContain('Realizacje')
  })

  test('the realization norms are one click away for whoever may edit settings', () => {
    const production = (grants: Parameters<typeof visibleMenu>[1]) => titles(visibleMenu(MENU, grants)).find((t) => typeof t !== 'string' && 'Realizacje' in t)
    expect(production(admin)).toEqual({ Realizacje: [{ Lista: ['Otwarte', 'Wszystkie'] }, 'Harmonogram', 'Kalendarz', 'Normy'] })
    expect(production(carpenter('quotes.own', 'settings.edit'))).toEqual({ Realizacje: [{ Lista: ['Otwarte', 'Wszystkie'] }, 'Harmonogram', 'Kalendarz', 'Normy'] })
    expect(production(carpenter('settings.edit'))).toEqual({ Realizacje: ['Normy'] })
  })

  test('a carpenter with default permissions sees projects, realizations, the services price list and clients', () => {
    expect(titles(visibleMenu(MENU, carpenter('quotes.own', 'settings.view', 'quotes.print_own')))).toEqual([
      { Projekty: [{ Lista: ['W realizacji', 'Wszystkie'] }, 'Parametry domyślne'] },
      { Realizacje: [{ Lista: ['Otwarte', 'Wszystkie'] }, 'Harmonogram', 'Kalendarz'] },
      { 'Słowniki mebli i ustawienia': ['Cennik usług'] },
      'Klienci',
    ])
  })

  test('dictionary and account permissions open their own pages, never the admin-only ones', () => {
    expect(titles(visibleMenu(MENU, carpenter('carpenters.manage', 'cabinets.edit')))).toEqual([
      { 'Słowniki mebli i ustawienia': [{ Meble: ['Szafki', 'Szuflady'] }] },
      { Użytkownicy: [{ Konta: ['Stolarze'] }] },
    ])
    expect(titles(visibleMenu(MENU, carpenter('accessories.edit', 'settings.edit')))).toEqual([
      { Projekty: ['Parametry domyślne'] },
      { Realizacje: ['Normy'] },
      { 'Słowniki mebli i ustawienia': [{ Akcesoria: ['Typy akcesoriów', 'Lista akcesoriów'] }, 'Cennik usług', 'Materiały i parametry'] },
    ])
    expect(titles(visibleMenu(MENU, carpenter('services.edit')))).toEqual([{ 'Słowniki mebli i ustawienia': ['Cennik usług'] }])
    expect(titles(visibleMenu(MENU, admin)).find((t) => typeof t !== 'string' && 'Słowniki mebli i ustawienia' in t)).toEqual({
      'Słowniki mebli i ustawienia': [{ Akcesoria: ['Typy akcesoriów', 'Lista akcesoriów'] }, { Meble: ['Szafki', 'Szuflady'] }, 'Cennik usług', 'Materiały i parametry'],
    })
  })

  test('a requirement list is met by any one of its permissions', () => {
    expect(allows(carpenter('quotes.view_all'), ['quotes.own', 'quotes.view_all'])).toBe(true)
    expect(allows(carpenter('quotes.own'), 'admin')).toBe(false)
    expect(allows(carpenter(), undefined)).toBe(true)
    expect(allows(admin, 'superuser')).toBe(false)
    expect(allows(superuser, 'superuser')).toBe(true)
  })
})
