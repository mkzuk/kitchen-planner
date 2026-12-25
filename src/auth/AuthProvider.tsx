import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { db } from '../lib/db'
import { applyTheme, parseTheme, type Theme } from '../theme/themes'
import { loginErrorMessage } from './access'
import { authBackend, type AuthSession } from './backend'
import type { AuthState, Rola } from './types'

type AuthContextValue = {
  state: AuthState
  signIn(email: string, password: string): Promise<string | null>
  signOut(): Promise<void>
  setTheme(theme: Theme): Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

type Profile = { rola: Rola | null; theme: Theme; active: boolean; superuser: boolean }

const NO_PROFILE: Profile = { rola: null, theme: 'stolarz', active: false, superuser: false }

async function fetchProfile(userId: string): Promise<Profile> {
  const { data, error } = await db.from('profiles').select('rola, theme, is_active, deleted_at, is_superuser').eq('id', userId).maybeSingle()
  if (error || !data) return NO_PROFILE
  return { rola: (data.rola as Rola | null) ?? null, theme: parseTheme(data.theme), active: data.is_active === true && !data.deleted_at, superuser: data.is_superuser === true }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null | undefined>(undefined)
  const [state, setState] = useState<AuthState>({ status: 'loading' })

  useEffect(() => authBackend.onSession(setSession), [])

  const ready = session !== undefined
  const userId = session?.userId
  const email = session?.email ?? ''

  useEffect(() => {
    if (!ready) return
    if (!userId) {
      setState({ status: 'signedOut' })
      return
    }
    let cancelled = false
    setState({ status: 'loading' })
    fetchProfile(userId)
      .catch(() => NO_PROFILE)
      .then((profile) => {
        if (cancelled) return
        applyTheme(profile.theme)
        setState({ status: 'signedIn', email, ...profile })
      })
    return () => {
      cancelled = true
    }
  }, [ready, userId, email])

  async function signIn(emailInput: string, password: string): Promise<string | null> {
    return loginErrorMessage(await authBackend.signIn(emailInput, password))
  }

  async function signOut(): Promise<void> {
    await authBackend.signOut()
  }

  async function setTheme(theme: Theme): Promise<void> {
    if (state.status !== 'signedIn') return
    const previous = state.theme
    applyTheme(theme)
    setState({ ...state, theme })
    const { error } = await db.from('profiles').update({ theme }).eq('id', userId!)
    if (error) {
      applyTheme(previous)
      setState((s) => (s.status === 'signedIn' ? { ...s, theme: previous } : s))
    }
  }

  return <AuthContext.Provider value={{ state, signIn, signOut, setTheme }}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
