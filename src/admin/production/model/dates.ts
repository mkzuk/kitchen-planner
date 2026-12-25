export const shortDay = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`

export function workdaysLabel(n: number): string {
  if (n === 1) return '1 dzień roboczy'
  const few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
  return `${n} ${few ? 'dni robocze' : 'dni roboczych'}`
}
