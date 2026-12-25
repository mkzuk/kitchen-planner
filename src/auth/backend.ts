export type AuthSession = { userId: string; email: string }
export type SignInFailure = 'banned' | 'invalid_credentials' | 'network' | 'failed'
export type ChangePasswordFailure = 'wrong_current' | 'failed'
export type NewPasswordFailure = 'invalid_link' | 'failed'

export interface AuthBackend {
  // 'session': the e-mail link signs the user in; 'token': the link carries ?token= for setNewPassword.
  readonly resetLink: 'session' | 'token'
  supportsReset(): Promise<boolean>
  onSession(listener: (session: AuthSession | null) => void): () => void
  currentUserId(): Promise<string | null>
  signIn(email: string, password: string): Promise<SignInFailure | null>
  signOut(): Promise<void>
  changePassword(email: string, current: string, next: string): Promise<ChangePasswordFailure | null>
  requestReset(email: string, redirectTo: string): Promise<void>
  setNewPassword(next: string, token?: string): Promise<NewPasswordFailure | null>
}

export { authBackend } from '#backend'
