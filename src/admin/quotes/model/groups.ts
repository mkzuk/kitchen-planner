import type { CabinetType } from '../../cabinets/model/cabinetModel'

export type CabinetGroup = Exclude<CabinetType, 'dishwasher'>
export const groupOf = (type: CabinetType): CabinetGroup => (type === 'dishwasher' ? 'lower' : type)

export const GROUPS: [CabinetGroup, string][] = [['lower', 'Dolne'], ['upper', 'Górne'], ['tall', 'Słupki'], ['topper', 'Nadstawki'], ['overhead', 'Pawlacze']]
export const GROUP_LABELS = Object.fromEntries(GROUPS) as Record<CabinetGroup, string>
