import { runtimeConfig } from '../backend/runtimeConfig'
import { acceptToken, clearToken, currentSession, onSessionChange, refreshToken } from '../lib/token'
import type { AuthBackend } from './backend'

const SIGNED_OUT = 'signed-out'
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('auth')
channel?.addEventListener('message', (event) => {
  if (event.data === SIGNED_OUT) clearToken()
})

let initial: Promise<unknown> | null = null
const loadSession = () => (initial ??= refreshToken())

function post(route: string, body?: Record<string, string>): Promise<Response> {
  return fetch(`/api/auth/${route}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })
}

async function errorCode(response: Response): Promise<string | undefined> {
  const payload = await response.json().catch(() => null)
  return payload?.error
}

export const workerAuthBackend: AuthBackend = {
  resetLink: 'token',

  async supportsReset() {
    try {
      return (await runtimeConfig()).passwordReset
    } catch {
      return false
    }
  },

  onSession(listener) {
    let active = true
    const stop = onSessionChange(listener)
    void loadSession().then(() => {
      if (active) listener(currentSession())
    })
    return () => {
      active = false
      stop()
    }
  },

  async currentUserId() {
    await loadSession()
    return currentSession()?.userId ?? null
  },

  async signIn(email, password) {
    let response: Response
    try {
      response = await post('sign-in', { email, password })
    } catch {
      return 'network'
    }
    if (response.ok) {
      try {
        acceptToken(await response.json())
        return null
      } catch {
        return 'failed'
      }
    }
    const code = await errorCode(response)
    if (code === 'banned') return 'banned'
    if (code === 'invalid_credentials' || code === 'invalid_request') return 'invalid_credentials'
    return 'failed'
  },

  async signOut() {
    await post('sign-out').catch(() => undefined)
    clearToken()
    channel?.postMessage(SIGNED_OUT)
  },

  async changePassword(_email, current, next) {
    try {
      const response = await post('password', { current_password: current, new_password: next })
      if (response.ok) return null
      return (await errorCode(response)) === 'wrong_password' ? 'wrong_current' : 'failed'
    } catch {
      return 'failed'
    }
  },

  async requestReset(email) {
    await post('reset-request', { email }).catch(() => undefined)
  },

  async setNewPassword(next, token) {
    if (!token) return 'invalid_link'
    try {
      const response = await post('reset', { token, new_password: next })
      if (response.ok) return null
      return (await errorCode(response)) === 'invalid_token' ? 'invalid_link' : 'failed'
    } catch {
      return 'failed'
    }
  },
}
