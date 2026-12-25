const MESSAGES: Record<string, string> = {
  forbidden: 'Brak uprawnień do kopii zapasowych.',
  not_found: 'Nie znaleziono kopii.',
}

export function backupsErrorMessage(code: string | undefined): string {
  return (code && MESSAGES[code]) || 'Nie udało się wykonać operacji. Spróbuj ponownie.'
}
