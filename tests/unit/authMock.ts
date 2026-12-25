import { useSyncExternalStore } from 'react'
import { vi } from 'vitest'
import type { AuthState } from '../../src/auth/types'

const listeners = new Set<() => void>()

export const auth = {
  state: { status: 'signedOut' } as AuthState,
  signIn: vi.fn<(email: string, password: string) => Promise<string | null>>(),
  signOut: vi.fn<() => Promise<void>>(),
}

export function setAuth(state: AuthState) {
  auth.state = state
  listeners.forEach((l) => l())
}

export function useMockAuth() {
  const state = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => auth.state,
  )
  return { ...auth, state }
}
