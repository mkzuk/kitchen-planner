import { blockerMessage } from '../dictionary/trashErrors'

const MESSAGES: Record<string, string> = {
  '23505': 'Płyta o tej nazwie już istnieje',
  '23503': 'Ta płyta jest używana — możesz ją tylko wycofać.',
}

export function plateErrorMessage(error: { code?: string; message?: string } | null): string {
  return (error && blockerMessage(error)) || (error?.code && MESSAGES[error.code]) || 'Nie udało się zapisać zmian. Spróbuj ponownie.'
}
