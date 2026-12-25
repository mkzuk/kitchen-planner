import { blockerMessage } from '../dictionary/trashErrors'

const MESSAGES: Record<string, string> = {
  '23505': 'Blat o tej nazwie już istnieje',
  '23503': 'Ten blat jest używany — możesz go tylko wycofać.',
}

export function worktopErrorMessage(error: { code?: string; message?: string } | null): string {
  return (error && blockerMessage(error)) || (error?.code && MESSAGES[error.code]) || 'Nie udało się zapisać zmian. Spróbuj ponownie.'
}
