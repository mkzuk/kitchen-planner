import type { Db, FunctionResult } from '../lib/db'
import { supabase } from '../lib/supabase'

export { supabaseAuthBackend as authBackend } from '../auth/supabaseBackend'

export const backendReady = async (): Promise<void> => {}

export const db: Db = {
  from: ((relation: string) => supabase.from(relation)) as Db['from'],
  rpc: ((...args: Parameters<typeof supabase.rpc>) => supabase.rpc(...args)) as Db['rpc'],
}

export async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<FunctionResult<T>> {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (!error) return { data: data as T, error: null }
  const payload = await (error as { context?: Response }).context?.json?.().catch(() => null)
  return { data: null, error: { code: payload?.error } }
}
