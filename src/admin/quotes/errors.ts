const MESSAGES: Record<string, string> = {
  '42501': 'Brak uprawnień do tego projektu albo jest już wycofany.',
  '23514': 'Sprawdź dane projektu (nazwa, współczynnik, wysokości, wymiary pomieszczenia).',
  '23503': 'Projekt wskazuje na nieistniejącą pozycję słownika.',
  '23505': 'Projekt o tej nazwie już istnieje',
  '22P02': 'Sprawdź dane projektu — któraś wartość ma zły format.',
  P0I01: 'Wyspa w tym projekcie się zmieniła albo stoi na niej szafka inna niż dolna. Odśwież stronę i spróbuj ponownie.',
}

export function quoteErrorMessage(error: { code?: string } | null): string {
  return (error?.code && MESSAGES[error.code]) || 'Nie udało się zapisać projektu. Spróbuj ponownie.'
}
