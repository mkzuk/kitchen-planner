export type TrashKind = 'quote' | 'client' | 'cabinet' | 'drawer' | 'accessory' | 'accessory_type' | 'plate_category' | 'worktop_category' | 'front_finish' | 'offer_front' | 'service' | 'profile'

export const KINDS: { key: TrashKind; label: string; lower: string }[] = [
  { key: 'quote', label: 'Projekt', lower: 'projekt' },
  { key: 'client', label: 'Klient', lower: 'klient' },
  { key: 'cabinet', label: 'Szafka', lower: 'szafka' },
  { key: 'drawer', label: 'Szuflada', lower: 'szuflada' },
  { key: 'accessory', label: 'Akcesorium', lower: 'akcesorium' },
  { key: 'accessory_type', label: 'Typ akcesorium', lower: 'typ akcesorium' },
  { key: 'plate_category', label: 'Kategoria płyt', lower: 'kategoria płyt' },
  { key: 'worktop_category', label: 'Kategoria blatów', lower: 'kategoria blatów' },
  { key: 'front_finish', label: 'Wykończenie frontu', lower: 'wykończenie frontu' },
  { key: 'offer_front', label: 'Front w ofercie', lower: 'front w ofercie' },
  { key: 'service', label: 'Usługa', lower: 'usługa' },
  { key: 'profile', label: 'Konto', lower: 'konto' },
]

const find = (kind: TrashKind) => KINDS.find((k) => k.key === kind)

export const labelOf = (kind: TrashKind): string => find(kind)?.label ?? kind

const named = (r: { kind: TrashKind; name: string }) => `${find(r.kind)?.lower ?? r.kind} „${r.name}”`

export function restoredMessage(restored: { kind: TrashKind; name: string }[]): string {
  const [first, ...rest] = restored
  return `Przywrócono ${named(first)}${rest.length ? ` oraz: ${rest.map(named).join(', ')}` : ''}`
}
