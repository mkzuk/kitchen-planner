import { fetchAll } from '../../lib/fetchAll'
import { db } from '../../lib/db'
import { PERMISSIONS, type PermissionKey } from '../../permissions/catalog'

function check(error: unknown) {
  if (error) throw error
}

export async function getRoleDefaults(): Promise<Record<PermissionKey, boolean>> {
  const { data, error } = await db.from('role_permissions').select('permission, enabled')
  check(error)
  const stored = new Map((data ?? []).map((r) => [r.permission as PermissionKey, r.enabled as boolean]))
  return Object.fromEntries(PERMISSIONS.map((p) => [p.key, stored.get(p.key) ?? false])) as Record<PermissionKey, boolean>
}

export async function setRoleDefault(key: PermissionKey, enabled: boolean): Promise<void> {
  const { error } = await db.from('role_permissions').upsert({ permission: key, enabled }, { onConflict: 'permission' })
  check(error)
}

export async function listCarpenters(): Promise<{ id: string; email: string }[]> {
  const rows = await fetchAll((from, to) =>
    db.from('profiles').select('id, email').eq('rola', 'stolarz').is('deleted_at', null).order('id').range(from, to),
  )
  return rows.sort((a, b) => a.email.localeCompare(b.email, 'pl'))
}

export async function getOverrides(userId: string): Promise<Partial<Record<PermissionKey, boolean>>> {
  const { data, error } = await db.from('user_permissions').select('permission, enabled').eq('user_id', userId)
  check(error)
  return Object.fromEntries((data ?? []).map((r) => [r.permission, r.enabled]))
}

export async function setOverride(userId: string, key: PermissionKey, value: boolean | null): Promise<void> {
  const { error } =
    value === null
      ? await db.from('user_permissions').delete().eq('user_id', userId).eq('permission', key)
      : await db
          .from('user_permissions')
          .upsert({ user_id: userId, permission: key, enabled: value }, { onConflict: 'user_id,permission' })
  check(error)
}

export async function listOverrideCounts(): Promise<Record<string, number>> {
  const rows = await fetchAll((from, to) =>
    db.from('user_permissions').select('user_id').order('user_id').order('permission').range(from, to),
  )
  const counts: Record<string, number> = {}
  for (const { user_id } of rows) counts[user_id] = (counts[user_id] ?? 0) + 1
  return counts
}
