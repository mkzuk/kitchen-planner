import type { Theme } from '../theme/themes'

export type Rola = 'admin' | 'stolarz' | 'klient'

export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; email: string; rola: Rola | null; theme: Theme; active: boolean; superuser: boolean }
