export function blockerMessage(error: { code?: string; message?: string }): string | null {
  const message = error.message ?? ''
  return error.code === '23503' && (message.startsWith('Używa tego') || message.startsWith('Klient ma')) ? message : null
}
