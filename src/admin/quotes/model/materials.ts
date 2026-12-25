import type { CabinetBack, CabinetType, Part } from '../../cabinets/model/cabinetModel'
import type { EdgeOverrides } from '../../cabinets/model/edgeBanding'
import { groupOf, type CabinetGroup } from './groups'

export type MaterialRole = 'carcass' | 'back' | 'front' | 'drawer'
export type ColorRole = Exclude<MaterialRole, 'drawer'>
export const MATERIAL_ROLES: MaterialRole[] = ['carcass', 'back', 'front', 'drawer']
export const ROLE_LABELS: Record<MaterialRole, string> = { carcass: 'Korpus', back: 'Plecy', front: 'Fronty', drawer: 'Szuflady' }

export type RoleMaterials = Partial<Record<MaterialRole, string>>
export type BackMount = 'overlay' | 'inset'
export type GroupEntry = RoleMaterials & { back_mount?: BackMount }
export type PanelSizes = Record<string, { dims: [number, number] }>
export type ItemMaterials = GroupEntry & { parts?: Record<string, string>; side_color?: string; edges?: EdgeOverrides; panels?: PanelSizes; panels_frozen?: true }
export type GroupMaterials = Partial<Record<CabinetGroup, GroupEntry>>
export type ProjectMaterials = Record<ColorRole, string | null> & { drawer?: string | null; back_mount?: BackMount }
export type ResolvedMaterials = ProjectMaterials & { parts: Record<string, string>; edges?: EdgeOverrides; panels?: PanelSizes; panels_frozen?: true }

export function roleOf(part: Pick<Part, 'role'>): MaterialRole | null {
  if (part.role === 'back') return 'back'
  if (part.role === 'front') return 'front'
  if (part.role === 'drawer') return 'drawer'
  return part.role === 'drawer_side' ? null : 'carcass'
}

export function partKeys(parts: Pick<Part, 'name' | 'key'>[]): string[] {
  const seen = new Map<string, number>()
  return parts.map((p) => {
    const n = (seen.get(p.name) ?? 0) + 1
    seen.set(p.name, n)
    return p.key ?? `${p.name}#${n}`
  })
}

export function resolveMaterials(project: ProjectMaterials, groups: GroupMaterials, type: CabinetType, item: ItemMaterials = {}): ResolvedMaterials {
  const group = groups[groupOf(type)] ?? {}
  const pick = (role: ColorRole) => item[role] ?? group[role] ?? project[role]
  const drawer = item.drawer ?? group.drawer ?? project.drawer
  const mount = item.panels_frozen ? item.back_mount : (item.back_mount ?? group.back_mount ?? project.back_mount)
  return {
    carcass: pick('carcass'),
    back: item.panels_frozen && !item.parts?.[BACK_KEY] ? null : pick('back'),
    front: pick('front'),
    ...(drawer ? { drawer } : {}),
    ...(mount ? { back_mount: mount } : {}),
    parts: item.parts ?? {},
    ...(item.edges ? { edges: item.edges } : {}),
    ...(item.panels ? { panels: item.panels } : {}),
    ...(item.panels_frozen ? { panels_frozen: true as const } : {}),
  }
}

export function partMaterial(resolved: ResolvedMaterials, part: Pick<Part, 'role'>, key: string): string | null {
  const role = roleOf(part)
  if (!role) return null
  return resolved.parts[key] ?? (role === 'drawer' ? (resolved.drawer ?? resolved.carcass) : resolved[role])
}

export function projectRole(project: ProjectMaterials, role: MaterialRole): { role: MaterialRole; plate_id: string | null } {
  return role === 'drawer' && !project.drawer ? { role: 'carcass', plate_id: project.carcass } : { role, plate_id: project[role] ?? null }
}

export function materialName(plates: { id: string; name: string }[], role: MaterialRole, id: string | null | undefined) {
  if (id) return plates.find((p) => p.id === id)?.name ?? '—'
  if (role === 'drawer') return 'jak korpus'
  return role === 'carcass' ? 'bez płyty' : 'nie liczone'
}

export function fitsRole(plate: { kind?: string; no_banding?: boolean }, role: MaterialRole): boolean {
  const kind = plate.kind ?? 'board'
  if (role === 'back') return !plate.no_banding
  return role === 'front' ? kind !== 'hdf' : kind === 'board'
}

export const plateOrder =
  (role: MaterialRole) =>
  (a: { name: string; kind?: string }, b: { name: string; kind?: string }): number =>
    (role === 'back' ? Number(b.kind === 'hdf') - Number(a.kind === 'hdf') : 0) || a.name.localeCompare(b.name, 'pl')

export const BACK_KEY = 'Plecy#1'

export function cabinetBack(resolved: ResolvedMaterials, plates: { id: string; kind?: string }[]): CabinetBack {
  const id = resolved.parts[BACK_KEY] ?? resolved.back
  const plate = id ? plates.find((p) => p.id === id) : undefined
  return plate && plate.kind !== 'hdf' ? (resolved.back_mount ?? 'overlay') : 'hdf'
}

export const fitsPart = (plate: { kind?: string; no_banding?: boolean }, role: MaterialRole): boolean => (role === 'back' ? !plate.no_banding : plate.kind !== 'hdf')

export function withoutStaleMounts(groups: GroupMaterials, projectBack: string | null | undefined, plates: { id: string; kind?: string }[]): GroupMaterials {
  const isBoard = (id: string | null | undefined) => plates.some((p) => p.id === id && p.kind !== 'hdf')
  return Object.fromEntries(
    Object.entries(groups).flatMap(([group, entry]) => {
      if (!entry.back_mount || isBoard(entry.back ?? projectBack)) return [[group, entry]]
      const { back_mount: _mount, ...rest } = entry
      return Object.keys(rest).length ? [[group, rest]] : []
    }),
  )
}

export type RoleColors = Partial<Record<ColorRole, string>>
export type MaterialColors = Partial<Record<'project' | CabinetGroup, RoleColors>>

export const DEFAULT_ROLE_COLORS: Record<ColorRole, string> = { carcass: '#e7d9bf', back: '#cbb894', front: '#f2eee6' }

export const colorsFor = (colors: MaterialColors | undefined, type: CabinetType): RoleColors => ({ ...DEFAULT_ROLE_COLORS, ...colors?.project, ...colors?.[groupOf(type)] })


export const withColor = (colors: MaterialColors, scope: keyof MaterialColors, role: ColorRole, color: string | undefined): MaterialColors => {
  const { [role]: _dropped, ...rest } = colors[scope] ?? {}
  const next: RoleColors = color ? { ...rest, [role]: color } : rest
  const { [scope]: _scope, ...others } = colors
  return Object.keys(next).length ? { ...others, [scope]: next } : others
}
