import { db } from '../../lib/db'
import type { AppModule } from '../menu'

export type ModuleState = { module: AppModule; enabled: boolean }

export async function listModules(): Promise<ModuleState[]> {
  const { data, error } = await db.from('app_modules').select('module, enabled').order('module')
  if (error) throw new Error('Nie udało się wczytać modułów.')
  return (data ?? []) as ModuleState[]
}

export async function setModuleEnabled(module: AppModule, enabled: boolean): Promise<void> {
  const { data, error } = await db.from('app_modules').update({ enabled }).eq('module', module).select('module')
  if (error || !data?.length) throw new Error('Nie udało się zapisać modułu.')
}
