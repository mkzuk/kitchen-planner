import { db } from '../../lib/db'
import type { TrashKind } from './model/kinds'

export type TrashRow = { kind: TrashKind; id: string; name: string; detail: string; status: string; deleted_at: string; deleted_by_email: string }
export type TrashRef = { kind: TrashKind; id: string; name: string }
export type PurgeCandidate = TrashRef

function fail(error: { code?: string; message?: string }): never {
  if (error.code === '23505' || error.code === '23503') throw new Error(error.message)
  if (error.code === 'P0002') throw Object.assign(new Error('Tej pozycji nie ma już w koszu.'), { code: 'P0002' })
  if (error.code === '42501') throw new Error('Brak uprawnień.')
  throw new Error('Nie udało się wykonać operacji. Spróbuj ponownie.')
}

export async function listTrash(): Promise<TrashRow[]> {
  const { data, error } = await db.rpc('trash_list')
  if (error) fail(error)
  return data as TrashRow[]
}

export async function restoreFromTrash(kind: TrashKind, id: string): Promise<TrashRef[]> {
  const { data, error } = await db.rpc('trash_restore', { p_kind: kind, p_id: id })
  if (error) fail(error)
  return data as TrashRef[]
}

export async function purgeFromTrash(kind: TrashKind, id: string, withDependencies = false): Promise<TrashRef[]> {
  const { data, error } = await db.rpc('trash_purge', { p_kind: kind, p_id: id, p_with_dependencies: withDependencies })
  if (error) fail(error)
  return data as TrashRef[]
}

export async function purgeCandidates(quoteId: string): Promise<PurgeCandidate[]> {
  const { data, error } = await db.rpc('trash_purge_candidates', { p_quote: quoteId })
  if (error) fail(error)
  return data as PurgeCandidate[]
}
