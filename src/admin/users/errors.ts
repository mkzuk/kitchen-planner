const MESSAGES: Record<string, string> = {
  email_exists: 'Konto z tym adresem już istnieje',
  weak_password: 'Hasło musi mieć co najmniej 8 znaków',
  self: 'Nie możesz wykonać tej operacji na własnym koncie.',
  last_admin: 'Musi zostać co najmniej jeden aktywny manager.',
  last_superuser: 'Musi zostać co najmniej jeden superużytkownik.',
  has_data: 'Konto ma przypisane dane — możesz je tylko deaktywować.',
  not_in_trash: 'Tej pozycji nie ma już w koszu.',
  forbidden: 'Brak uprawnień do zarządzania tymi kontami.',
  not_authenticated: 'Sesja wygasła. Zaloguj się ponownie.',
  not_found: 'Nie znaleziono konta.',
  invalid: 'Nieprawidłowe dane.',
}

export function usersErrorMessage(code: string | undefined): string {
  return (code && MESSAGES[code]) || 'Nie udało się wykonać operacji. Spróbuj ponownie.'
}
