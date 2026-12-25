import { supabase } from '../lib/supabase'
import type { AuthBackend, SignInFailure } from './backend'

type SupabaseAuthError = { status?: number; name?: string; code?: string }

function signInFailure(error: SupabaseAuthError): SignInFailure {
  if (error.code === 'user_banned') return 'banned'
  if (error.name === 'AuthRetryableFetchError' || !error.status) return 'network'
  if (error.code === 'invalid_credentials' || error.status === 400) return 'invalid_credentials'
  return 'failed'
}

export const supabaseAuthBackend: AuthBackend = {
  resetLink: 'session',

  async supportsReset() {
    return true
  },

  onSession(listener) {
    const { data } = supabase.auth.onAuthStateChange((_event, session) =>
      listener(session ? { userId: session.user.id, email: session.user.email ?? '' } : null),
    )
    return () => data.subscription.unsubscribe()
  },

  async currentUserId() {
    const { data } = await supabase.auth.getUser()
    return data.user?.id ?? null
  },

  async signIn(email, password) {
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      return error ? signInFailure(error) : null
    } catch (error) {
      return signInFailure(error as SupabaseAuthError)
    }
  },

  async signOut() {
    await supabase.auth.signOut()
  },

  async changePassword(email, current, next) {
    const check = await supabase.auth.signInWithPassword({ email, password: current })
    if (check.error) return 'wrong_current'
    const { error } = await supabase.auth.updateUser({ password: next })
    return error ? 'failed' : null
  },

  async requestReset(email, redirectTo) {
    await supabase.auth.resetPasswordForEmail(email, { redirectTo })
  },

  async setNewPassword(next) {
    const { error } = await supabase.auth.updateUser({ password: next })
    return error ? 'failed' : null
  },
}
