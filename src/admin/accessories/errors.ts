import { blockerMessage } from '../dictionary/trashErrors'

const MESSAGES: Record<string, string> = {
  '23505': 'Akcesorium o tej nazwie już istnieje',
  '23503': 'To akcesorium jest używane — możesz je tylko wycofać.',
}

const TYPE_LOCKED = 'accessory type cannot change'

export function accessoryErrorMessage(error: { code?: string; message?: string } | null): string {
  if (error?.code === '23514' && error.message?.includes(TYPE_LOCKED)) return 'Nie można zmienić typu akcesorium, które jest już w szafkach.'
  return (error && blockerMessage(error)) || (error?.code && MESSAGES[error.code]) || 'Nie udało się zapisać zmian. Spróbuj ponownie.'
}
