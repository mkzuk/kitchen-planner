import { callFunction } from '../../lib/db'
import { backupsErrorMessage } from './errors'

export type Backup = { id: string; created_at: string; created_by_email: string | null; size_bytes: number; migration: string }

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await callFunction<T>('backups', body)
  if (error) throw new Error(backupsErrorMessage(error.code))
  return data
}

export const listBackups = () => call<{ backups: Backup[] }>({ action: 'list' }).then((r) => r.backups)
export const createBackup = () => call<{ backup: Backup; url: string }>({ action: 'create' })
export const downloadBackup = (id: string) => call<{ url: string }>({ action: 'download', id }).then((r) => r.url)
export const deleteBackup = (id: string) => call<{ ok: true }>({ action: 'delete', id }).then(() => undefined)
