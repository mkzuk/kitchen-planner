import { adminUsersRoute } from './adminUsers.ts'
import { authRoute } from './auth/routes.ts'
import { backupFileRoute, backupsRoute, runNightly } from './backups.ts'
import { configRoute } from './config.ts'
import { DATA_PREFIX, dataProxyRoute } from './dataProxy.ts'
import { json, type Env } from './env.ts'
import { keepMailKeyAlive } from './mail.ts'
import { openSql as defaultOpenSql, type OpenSql } from './sql.ts'

const SAFE_METHODS = new Set(['GET', 'HEAD'])

export function createHandler(openSql: OpenSql = defaultOpenSql, fetchImpl: typeof fetch = (input, init) => fetch(input, init)) {
  return async (request: Request, env: Env, ctx?: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> => {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 })
    if (!SAFE_METHODS.has(request.method) && request.headers.get('Origin') !== url.origin) return json({ error: 'forbidden_origin' }, 403)
    try {
      if (url.pathname === '/api/config') return configRoute(request, env)
      if (url.pathname === DATA_PREFIX || url.pathname.startsWith(`${DATA_PREFIX}/`)) return await dataProxyRoute(request, env, fetchImpl)
      if (url.pathname.startsWith('/api/auth/')) return await authRoute(request, env, openSql, fetchImpl, ctx && ((promise) => ctx.waitUntil(promise)))
      if (url.pathname === '/api/admin-users') return await adminUsersRoute(request, env, openSql)
      if (url.pathname === '/api/backups') return await backupsRoute(request, env, openSql, fetchImpl)
      if (url.pathname === '/api/backups/file') return await backupFileRoute(request, env, openSql, fetchImpl)
      return json({ error: 'not_found' }, 404)
    } catch (error) {
      console.error(error)
      return json({ error: 'internal' }, 500)
    }
  }
}

export function createScheduled(openSql: OpenSql = defaultOpenSql, fetchImpl: typeof fetch = (input, init) => fetch(input, init)) {
  return async (controller: { scheduledTime: number }, env: Env): Promise<void> => {
    const keepAlive = keepMailKeyAlive(env, fetchImpl).catch((error) => {
      console.error('mail keep-alive failed', error)
      throw error
    })
    const results = await Promise.allSettled([runNightly(env, new Date(controller.scheduledTime), { openSql, fetchImpl }), keepAlive])
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) throw failed.reason
  }
}

export default { fetch: createHandler(), scheduled: createScheduled() }
