import { db } from '../lib/db'
import { APP_MODULES, type AppModule } from '../admin/menu'
import type { PermissionKey } from './catalog'

export async function fetchMyPermissions(): Promise<PermissionKey[]> {
  const { data, error } = await db.rpc('my_permissions')
  if (error) throw error
  return (data ?? []) as PermissionKey[]
}

export async function fetchEnabledModules(): Promise<AppModule[]> {
  const { data, error } = await db.from('app_modules').select('module, enabled')
  if (error) throw error
  const off = new Set((data ?? []).filter((m) => !m.enabled).map((m) => m.module))
  return APP_MODULES.filter((m) => !off.has(m))
}
