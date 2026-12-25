import { callFunction } from '../../lib/db'
import { usersErrorMessage } from './errors'

export type AccountRole = 'admin' | 'stolarz'
export type Account = { id: string; email: string; is_active: boolean; created_at: string; is_superuser?: boolean }

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await callFunction<T>('admin-users', body)
  if (error) throw new Error(usersErrorMessage(error.code))
  return data
}

export const listAccounts = (role: AccountRole) => call<{ users: Account[] }>({ action: 'list', role }).then((r) => r.users)
export const createAccount = (role: AccountRole, email: string, password: string) =>
  call<{ user: { id: string; email: string } }>({ action: 'create', role, email, password })
export const setAccountActive = (userId: string, active: boolean) => call({ action: 'set_active', user_id: userId, active })
export const setAccountPassword = (userId: string, password: string) => call({ action: 'set_password', user_id: userId, password })
export const restoreAccount = (userId: string) => call({ action: 'restore', user_id: userId })
export const purgeAccount = (userId: string) => call({ action: 'purge', user_id: userId })
export const deleteAccount = (userId: string) => call({ action: 'delete', user_id: userId })
export const setAccountSuperuser = (userId: string, superuser: boolean) => call({ action: 'set_superuser', user_id: userId, superuser })
