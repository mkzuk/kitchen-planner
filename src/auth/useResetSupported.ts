import { useEffect, useState } from 'react'
import { authBackend } from './backend'

// null until the backend has answered.
export function useResetSupported(): boolean | null {
  const [supported, setSupported] = useState<boolean | null>(null)
  useEffect(() => {
    let active = true
    void authBackend.supportsReset().then((value) => {
      if (active) setSupported(value)
    })
    return () => {
      active = false
    }
  }, [])
  return supported
}
