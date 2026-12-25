import { PostgrestClient } from '@supabase/postgrest-js'
import type { Db, FunctionResult } from '../lib/db'
import { withToken } from '../lib/token'
import { runtimeConfig } from './runtimeConfig'

export { workerAuthBackend as authBackend } from '../auth/workerBackend'

const PLACEHOLDER_BASE = 'https://data-api.invalid'

// Data goes through the Worker on the same origin, so the browser never needs the Data API's CORS.
const viaRuntimeBase: typeof fetch = async (input, init) => {
  await runtimeConfig()
  const url = String(input)
  return withToken(url.startsWith(PLACEHOLDER_BASE) ? `/api/data${url.slice(PLACEHOLDER_BASE.length)}` : url, init)
}

const client = new PostgrestClient(PLACEHOLDER_BASE, { fetch: viaRuntimeBase })

export const backendReady = async (): Promise<void> => {
  await runtimeConfig()
}

export const db: Db = {
  from: ((relation: string) => client.from(relation)) as Db['from'],
  rpc: ((...args: Parameters<typeof client.rpc>) => client.rpc(...args)) as Db['rpc'],
}

export async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<FunctionResult<T>> {
  try {
    const response = await fetch(`/api/${name}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const payload = await response.json().catch(() => null)
    return response.ok ? { data: payload as T, error: null } : { data: null, error: { code: payload?.error } }
  } catch {
    return { data: null, error: { code: undefined } }
  }
}
