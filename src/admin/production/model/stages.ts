export type StageKey = 'cutting' | 'banding' | 'drilling' | 'lacquer' | 'assembly' | 'packing'
export type StageKind = 'workshop' | 'external'

export const STAGES: StageKey[] = ['cutting', 'banding', 'drilling', 'lacquer', 'assembly', 'packing']

export const STAGE_LABELS: Record<StageKey, string> = {
  cutting: 'Formatki',
  banding: 'Oklejanie',
  drilling: 'Wiercenie',
  lacquer: 'Lakierowanie',
  assembly: 'Skręcanie',
  packing: 'Pakowanie',
}
