import { notConfigured, type Env } from './env.ts'

export const DATA_PREFIX = '/api/data'
const REQUEST_HEADERS = ['authorization', 'accept', 'accept-profile', 'content-profile', 'content-type', 'prefer', 'range']
const RESPONSE_HEADERS = ['content-type', 'content-range', 'content-location', 'location', 'preference-applied', 'range-unit']

const pick = (from: Headers, names: string[]) => {
  const out = new Headers()
  for (const name of names) {
    const value = from.get(name)
    if (value !== null) out.set(name, value)
  }
  return out
}

// Same-origin path to the Data API: its CORS settings do not reach every instance reliably.
export async function dataProxyRoute(request: Request, env: Env, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (!env.DATA_API_URL) return notConfigured()
  const url = new URL(request.url)
  const target = env.DATA_API_URL.replace(/\/+$/, '') + url.pathname.slice(DATA_PREFIX.length) + url.search
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
  const upstream = await fetchImpl(target, { method: request.method, headers: pick(request.headers, REQUEST_HEADERS), body: hasBody ? request.body : undefined })
  const headers = pick(upstream.headers, RESPONSE_HEADERS)
  headers.set('Cache-Control', 'no-store')
  return new Response(upstream.body, { status: upstream.status, headers })
}
