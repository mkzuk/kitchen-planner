import type { PostgrestClient } from '@supabase/postgrest-js'

export type Db = Pick<PostgrestClient, 'from' | 'rpc'>

export type FunctionResult<T> = { data: T; error: null } | { data: null; error: { code: string | undefined } }

export { callFunction, db } from '#backend'
