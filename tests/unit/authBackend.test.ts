import { beforeEach, describe, expect, test, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  onAuthStateChange: vi.fn(),
  getUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  updateUser: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}))
vi.mock('../../src/lib/supabase', () => ({ supabase: { auth } }))

const { supabaseAuthBackend: backend } = await import('../../src/auth/supabaseBackend')

beforeEach(() => {
  vi.resetAllMocks()
})

describe('onSession', () => {
  test('maps sessions and unsubscribes', () => {
    const unsubscribe = vi.fn()
    let emit: (event: string, session: unknown) => void = () => {}
    auth.onAuthStateChange.mockImplementation((cb) => {
      emit = cb
      return { data: { subscription: { unsubscribe } } }
    })
    const seen: unknown[] = []
    const stop = backend.onSession((s) => seen.push(s))
    emit('INITIAL_SESSION', null)
    emit('SIGNED_IN', { user: { id: 'u1', email: 'a@x.pl' } })
    emit('USER_UPDATED', { user: { id: 'u1' } })
    expect(seen).toEqual([null, { userId: 'u1', email: 'a@x.pl' }, { userId: 'u1', email: '' }])
    stop()
    expect(unsubscribe).toHaveBeenCalled()
  })
})

describe('currentUserId', () => {
  test('returns the signed-in user id or null', async () => {
    auth.getUser.mockResolvedValueOnce({ data: { user: { id: 'u1' } }, error: null })
    auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'no session' } })
    expect(await backend.currentUserId()).toBe('u1')
    expect(await backend.currentUserId()).toBeNull()
  })
})

describe('signIn', () => {
  test('succeeds without a failure', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null })
    expect(await backend.signIn('a@x.pl', 'pw')).toBeNull()
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@x.pl', password: 'pw' })
  })

  test.each([
    [{ status: 400, code: 'user_banned', message: 'User is banned' }, 'banned'],
    [{ status: 400, message: 'Invalid login credentials' }, 'invalid_credentials'],
    [{ status: 400, code: 'invalid_credentials' }, 'invalid_credentials'],
    [{ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' }, 'network'],
    [{ message: 'Failed to fetch' }, 'network'],
    [{ status: 500, message: 'x' }, 'failed'],
  ])('classifies %j as %s', async (error, expected) => {
    auth.signInWithPassword.mockResolvedValue({ error })
    expect(await backend.signIn('a@x.pl', 'pw')).toBe(expected)
  })

  test('a thrown error is classified too', async () => {
    auth.signInWithPassword.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await backend.signIn('a@x.pl', 'pw')).toBe('network')
  })
})

describe('signOut', () => {
  test('signs out of supabase', async () => {
    auth.signOut.mockResolvedValue({ error: null })
    await backend.signOut()
    expect(auth.signOut).toHaveBeenCalled()
  })
})

describe('changePassword', () => {
  test('checks the current password before updating', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null })
    auth.updateUser.mockResolvedValue({ error: null })
    expect(await backend.changePassword('a@x.pl', 'old', 'new-pass')).toBeNull()
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@x.pl', password: 'old' })
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'new-pass' })
  })

  test('a wrong current password never updates', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { status: 400 } })
    expect(await backend.changePassword('a@x.pl', 'bad', 'new-pass')).toBe('wrong_current')
    expect(auth.updateUser).not.toHaveBeenCalled()
  })

  test('an update error fails', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null })
    auth.updateUser.mockResolvedValue({ error: { message: 'weak' } })
    expect(await backend.changePassword('a@x.pl', 'old', 'new-pass')).toBe('failed')
  })
})

describe('requestReset', () => {
  test('sends the reset mail with the given redirect', async () => {
    auth.resetPasswordForEmail.mockResolvedValue({ error: null })
    await backend.requestReset('a@x.pl', 'https://app.test/haslo/nowe')
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('a@x.pl', { redirectTo: 'https://app.test/haslo/nowe' })
  })
})

describe('setNewPassword', () => {
  test('reports whether the update succeeded', async () => {
    auth.updateUser.mockResolvedValueOnce({ error: null })
    auth.updateUser.mockResolvedValueOnce({ error: { message: 'expired' } })
    expect(await backend.setNewPassword('new-pass')).toBeNull()
    expect(await backend.setNewPassword('new-pass')).toBe('failed')
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'new-pass' })
  })
})

test('supports the e-mail password reset through a recovery session', async () => {
  expect(await backend.supportsReset()).toBe(true)
  expect(backend.resetLink).toBe('session')
})
