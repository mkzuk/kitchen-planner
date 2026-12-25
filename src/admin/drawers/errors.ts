import { blockerMessage } from '../dictionary/trashErrors'

const MESSAGES: Record<string, string> = {
  '23505': 'Szuflada o tej nazwie już istnieje',
  '23503': 'Ta szuflada jest używana — możesz ją tylko wycofać.',
  '23514': 'Sprawdź dane szuflady (nazwa, wysokość, aktywne akcesoria).',
  '42501': 'Brak uprawnień do zmiany słownika szuflad.',
}

export function drawerErrorMessage(error: { code?: string; message?: string } | null): string {
  return (error && blockerMessage(error)) || (error?.code && MESSAGES[error.code]) || 'Nie udało się zapisać zmian. Spróbuj ponownie.'
}
