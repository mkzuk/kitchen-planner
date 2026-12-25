import { useNavigate } from 'react-router'
import { useAuth } from './AuthProvider'

export function useSignOutToStart(): () => Promise<void> {
  const { signOut } = useAuth()
  const navigate = useNavigate()
  return async () => {
    // Leave /admin first: RequirePanel would otherwise redirect to the login page on the signedOut state.
    await navigate('/')
    await signOut()
  }
}
