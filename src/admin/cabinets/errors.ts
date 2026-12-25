import { blockerMessage } from '../dictionary/trashErrors'

const MESSAGES: Record<string, string> = {
  '23505': 'Szafka o tej nazwie już istnieje',
  '23503': 'Ta szafka jest używana — możesz ją tylko wycofać.',
  '23514': 'Sprawdź dane szafki (wymiary, układ, aktywne szuflady i akcesoria).',
  '42501': 'Brak uprawnień do zmiany słownika szafek.',
}

export function cabinetErrorMessage(error: { code?: string; message?: string } | null): string {
  return (error && blockerMessage(error)) || (error?.code && MESSAGES[error.code]) || 'Nie udało się zapisać zmian. Spróbuj ponownie.'
}
