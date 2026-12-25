import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { AuthSession } from '../../src/auth/backend'

type Listener = (session: AuthSession | null) => void
let listener: Listener | null = null
let profileResult: { data: unknown; error: unknown } = { data: null, error: null }
let profileThrows = false

vi.mock('../../src/auth/backend', () => ({
  authBackend: {
    onSession: (cb: Listener) => {
      listener = cb
      return () => {}
    },
    signIn: vi.fn(),
    signOut: vi.fn(),
  },
}))

vi.mock('../../src/lib/db', () => ({
  db: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => {
        if (profileThrows) throw new Error('boom')
        return profileResult
      } }) }),
    }),
  },
}))

const { AuthProvider, useAuth } = await import('../../src/auth/AuthProvider')

function Probe() {
  const { state } = useAuth()
  return <pre data-testid="state">{JSON.stringify(state)}</pre>
}

const stateText = () => JSON.parse(screen.getByTestId('state').textContent!)
const session = { userId: 'u1', email: 'a@x.pl' }

describe('AuthProvider', () => {
  beforeEach(() => {
    listener = null
    profileResult = { data: null, error: null }
    profileThrows = false
  })

  test('starts loading then signedOut without session', async () => {
    render(<AuthProvider><Probe /></AuthProvider>)
    expect(stateText()).toEqual({ status: 'loading' })
    act(() => listener!(null))
    await waitFor(() => expect(stateText()).toEqual({ status: 'signedOut' }))
  })

  test('signedIn with role from profile', async () => {
    profileResult = { data: { rola: 'admin', theme: 'white', is_active: true }, error: null }
    render(<AuthProvider><Probe /></AuthProvider>)
    act(() => listener!(session))
    await waitFor(() => expect(stateText()).toEqual({ status: 'signedIn', email: 'a@x.pl', rola: 'admin', theme: 'white', active: true, superuser: false }))
  })

  test('a superuser flag is read from the profile', async () => {
    profileResult = { data: { rola: 'admin', theme: 'white', is_active: true, is_superuser: true }, error: null }
    render(<AuthProvider><Probe /></AuthProvider>)
    act(() => listener!(session))
    await waitFor(() => expect(stateText()).toEqual({ status: 'signedIn', email: 'a@x.pl', rola: 'admin', theme: 'white', active: true, superuser: true }))
  })

  test('a trashed profile is treated as inactive', async () => {
    profileResult = { data: { rola: 'admin', theme: 'white', is_active: true, deleted_at: '2026-10-19T10:00:00Z' }, error: null }
    render(<AuthProvider><Probe /></AuthProvider>)
    act(() => listener!(session))
    await waitFor(() => expect(stateText()).toEqual({ status: 'signedIn', email: 'a@x.pl', rola: 'admin', theme: 'white', active: false, superuser: false }))
  })

  test('profile fetch error yields null role', async () => {
    profileResult = { data: null, error: { message: 'boom' } }
    render(<AuthProvider><Probe /></AuthProvider>)
    act(() => listener!(session))
    await waitFor(() => expect(stateText()).toEqual({ status: 'signedIn', email: 'a@x.pl', rola: null, theme: 'stolarz', active: false, superuser: false }))
  })
  test('profile fetch rejection yields null role', async () => {
    profileThrows = true
    render(<AuthProvider><Probe /></AuthProvider>)
    act(() => listener!(session))
    await waitFor(() => expect(stateText()).toEqual({ status: 'signedIn', email: 'a@x.pl', rola: null, theme: 'stolarz', active: false, superuser: false }))
  })
})
