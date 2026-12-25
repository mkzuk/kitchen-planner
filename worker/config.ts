import { json, notConfigured, type Env } from './env.ts'
import { mailConfigured } from './mail.ts'

export function configRoute(request: Request, env: Env): Response {
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' })
  if (!env.DATA_API_URL) return notConfigured()
  return json({ dataApiUrl: env.DATA_API_URL, passwordReset: mailConfigured(env) }, 200, { 'Cache-Control': 'public, max-age=300' })
}
