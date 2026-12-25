import { useEffect, useState } from 'react'
import { db } from '../lib/db'
import type { PermissionKey } from './catalog'

export function usePermission(key: PermissionKey): boolean {
  const [granted, setGranted] = useState(false)

  useEffect(() => {
    let ignore = false
    Promise.resolve(db.rpc('my_permissions')).then(
      ({ data, error }) => !ignore && setGranted(!error && Array.isArray(data) && data.includes(key)),
      () => {},
    )
    return () => {
      ignore = true
    }
  }, [key])

  return granted
}
