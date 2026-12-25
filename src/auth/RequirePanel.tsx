import { Navigate, Outlet } from 'react-router'
import NoAccessPage from '../pages/NoAccessPage'
import { GrantsProvider } from '../permissions/GrantsProvider'
import { accessFor } from './access'
import { useAuth } from './AuthProvider'

export default function RequirePanel() {
  const { state } = useAuth()
  switch (accessFor(state)) {
    case 'loading':
      return <p className="p-8 text-drewno-jasne">Ładowanie…</p>
    case 'login':
      return <Navigate to="/admin/logowanie" replace />
    case 'forbidden':
      return <NoAccessPage />
    case 'allowed':
      return state.status === 'signedIn' && (
        <GrantsProvider admin={state.rola === 'admin'} superuser={state.superuser} email={state.email}>
          <Outlet />
        </GrantsProvider>
      )
  }
}
