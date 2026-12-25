import type { ExtraAccessory } from '../api'
import { cabinetDrawers, type Cabinet } from '../../cabinets/cabinetLib'

export function extrasLabel(extras: ExtraAccessory[] | undefined): string | null {
  const n = (extras ?? []).reduce((sum, e) => sum + e.quantity, 0)
  if (!n) return null
  const word = n === 1 ? 'akcesorium' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'akcesoria' : 'akcesoriów'
  return `+${n} ${word}`
}

type Lines = ExtraAccessory[]
type ItemAccessories = { extra_accessories?: Lines; own_accessories?: boolean }

const totals = (lines: Lines) => {
  const map = new Map<string, number>()
  for (const l of lines) map.set(l.accessory_id, (map.get(l.accessory_id) ?? 0) + l.quantity)
  return map
}

export function cabinetAccessoryList(dictionary: Lines, item: ItemAccessories): Lines {
  if (item.own_accessories) return item.extra_accessories ?? []
  const merged = totals([...dictionary, ...(item.extra_accessories ?? [])])
  return [...merged].map(([accessory_id, quantity]) => ({ accessory_id, quantity }))
}

// Only additions on top of the dictionary stay extras, so the cabinet keeps following dictionary changes.
export function splitAccessories(list: Lines, dictionary: Lines): ItemAccessories {
  const chosen = totals(list)
  const base = totals(dictionary)
  if ([...base].some(([id, n]) => (chosen.get(id) ?? 0) < n)) {
    return { own_accessories: true, extra_accessories: [...chosen].map(([accessory_id, quantity]) => ({ accessory_id, quantity })) }
  }
  const extras = [...chosen].flatMap(([accessory_id, n]) => (n > (base.get(accessory_id) ?? 0) ? [{ accessory_id, quantity: n - (base.get(accessory_id) ?? 0) }] : []))
  return extras.length ? { extra_accessories: extras } : {}
}

const asLines = (map: Map<string, number>): Lines => [...map].map(([accessory_id, quantity]) => ({ accessory_id, quantity }))

export const drawerDictionary = (cabinet: Pick<Cabinet, 'sections'>): Lines => asLines(totals(cabinetDrawers(cabinet.sections).flatMap((d) => d.accessories)))

type ItemDrawerAccessories = { drawer_accessories?: Lines; own_drawer_accessories?: boolean }

export const drawerAccessoryList = (dictionary: Lines, item: ItemDrawerAccessories): Lines => (item.own_drawer_accessories ? (item.drawer_accessories ?? []) : dictionary)

export function splitDrawerAccessories(list: Lines, dictionary: Lines): { own_drawer_accessories?: true; drawer_accessories?: Lines } {
  const chosen = totals(list)
  const base = totals(dictionary)
  const same = chosen.size === base.size && [...base].every(([id, n]) => chosen.get(id) === n)
  return same ? {} : { own_drawer_accessories: true, drawer_accessories: asLines(chosen) }
}

const MAX_QUANTITY = 999

function swapLine(list: Lines, from: string, to: string): Lines | 'unchanged' | 'too_many' {
  const map = totals(list)
  const moved = map.get(from)
  if (!moved) return 'unchanged'
  const merged = (map.get(to) ?? 0) + moved
  if (merged > MAX_QUANTITY) return 'too_many'
  return asLines(new Map([...map].flatMap(([id, n]): [string, number][] => (id === from ? (map.has(to) ? [] : [[to, merged]]) : id === to ? [[to, merged]] : [[id, n]]))))
}

type ReplaceItem = { cabinet_id: string } & ItemAccessories & ItemDrawerAccessories
const dictionaryOf = (c: Pick<Cabinet, 'accessories'>): Lines => c.accessories.map(({ accessory_id, quantity }) => ({ accessory_id, quantity }))

// Returns null when a merged quantity would exceed 999.
export function replaceAccessory<I extends ReplaceItem, C extends { accessories: Lines }>(
  items: I[],
  custom: C[],
  cabinets: Pick<Cabinet, 'id' | 'accessories' | 'sections'>[],
  drawer: boolean,
  from: string,
  to: string,
): { items: I[]; custom: C[] } | null {
  const byId = new Map(cabinets.map((c) => [c.id, c]))
  let refused = false
  const swap = (list: Lines) => {
    const result = swapLine(list, from, to)
    if (result === 'too_many') refused = true
    return Array.isArray(result) ? result : null
  }
  const nextItems = items.map((item) => {
    const c = byId.get(item.cabinet_id)
    if (!c) return item
    if (drawer) {
      const dictionary = drawerDictionary(c)
      const list = swap(drawerAccessoryList(dictionary, item))
      if (!list) return item
      const { drawer_accessories: _list, own_drawer_accessories: _own, ...rest } = item
      return { ...rest, ...splitDrawerAccessories(list, dictionary) } as I
    }
    const dictionary = dictionaryOf(c)
    const list = swap(cabinetAccessoryList(dictionary, item))
    if (!list) return item
    const { extra_accessories: _list, own_accessories: _own, ...rest } = item
    return { ...rest, ...splitAccessories(list, dictionary) } as I
  })
  const nextCustom = drawer ? custom : custom.map((c) => {
    const list = swap(c.accessories)
    return list ? { ...c, accessories: list } : c
  })
  return refused ? null : { items: nextItems, custom: nextCustom }
}
