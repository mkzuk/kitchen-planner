import { isHung, type CabinetType } from './cabinetModel'

export const LEG_HEIGHT_MM = 100
export const LEG_DIAMETER_MM = 40
const LEG_INSET_MM = 50

export type CabinetLegs = { height_mm: number; diameter_mm: number; at: [number, number][] }
type AccessoryLine = { accessory_id: string; quantity: number }

export const legAccessoryIds = (accessories: { id: string; type_code: string | null }[]): ReadonlySet<string> =>
  new Set(accessories.filter((a) => a.type_code === 'legs').map((a) => a.id))

export const legCount = (lines: AccessoryLine[], legIds: ReadonlySet<string>) =>
  lines.reduce((sum, l) => sum + (legIds.has(l.accessory_id) ? l.quantity : 0), 0)

export const itemLegCount = (
  cabinet: { accessories: AccessoryLine[] },
  item: { own_accessories?: boolean; extra_accessories?: AccessoryLine[] },
  legIds: ReadonlySet<string>,
) => legCount([...(item.own_accessories ? [] : cabinet.accessories), ...(item.extra_accessories ?? [])], legIds)

// The quote's plinth hides the legs, so its height is the leg height; without a plinth the legs keep a standard height.
export const legHeightOf = (plinth_height_mm: number | null | undefined) => (plinth_height_mm && plinth_height_mm > 0 ? plinth_height_mm : LEG_HEIGHT_MM)

const spread = (n: number, from: number, to: number) => (n === 1 ? [(from + to) / 2] : Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1)))

// Leg centres as [x, z] in carcass coordinates (z = 0 at the back); two legs stand at the front (as in the workshop), more split into a front and a back row.
export function cabinetLegs(box: { cabinet_type: CabinetType; width_mm: number; depth_mm: number }, count = 4, height_mm = LEG_HEIGHT_MM): CabinetLegs | null {
  if (isHung(box.cabinet_type) || count <= 0 || height_mm <= 0) return null
  const inset = Math.min(LEG_INSET_MM, box.width_mm / 4, box.depth_mm / 4)
  const xs = (n: number) => spread(n, inset, box.width_mm - inset)
  const rows: [number, number][] =
    count < 4
      ? [[count, box.depth_mm - inset]]
      : [
          [Math.ceil(count / 2), box.depth_mm - inset],
          [Math.floor(count / 2), inset],
        ]
  return { height_mm, diameter_mm: LEG_DIAMETER_MM, at: rows.flatMap(([n, z]) => xs(n).map((x): [number, number] => [x, z])) }
}

export const legsOf = (c: { cabinet_type: CabinetType; width_mm: number; depth_mm: number; accessories: AccessoryLine[] }, legIds: ReadonlySet<string>, height_mm = LEG_HEIGHT_MM) =>
  cabinetLegs(c, legCount(c.accessories, legIds), height_mm)
