const ZONE = { timeZone: 'Europe/Warsaw' } as const

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString('pl-PL', { ...ZONE, day: '2-digit', month: '2-digit', year: 'numeric' })

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('pl-PL', { ...ZONE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const formatDay = (isoDate: string) => isoDate.split('-').reverse().join('.')
