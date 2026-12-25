import type { QuoteStatus } from './api'

export const STATE_LABELS: Record<QuoteStatus, string> = {
  active: 'Aktualny',
  completed: 'Gotowy do realizacji',
  in_production: 'W realizacji',
  produced: 'Zrealizowany',
  archived: 'Wycofany',
}

export const OPEN_STATUSES: QuoteStatus[] = ['active', 'completed', 'in_production']

export const STATE_FILTERS = [
  { param: 'aktualne', status: 'active', label: 'Aktualne' },
  { param: 'ukonczone', status: 'completed', label: 'Gotowe do realizacji' },
  { param: 'w-realizacji', status: 'in_production', label: 'W realizacji' },
  { param: 'zrealizowane', status: 'produced', label: 'Zrealizowane' },
  { param: 'wycofane', status: 'archived', label: 'Wycofane' },
] as const
