import { createContext, useContext } from 'react'
import { APP_MODULES, type Grants } from '../admin/menu'

export const GrantsContext = createContext<Grants>({ admin: false, superuser: false, email: '', keys: new Set(), modules: new Set(APP_MODULES) })

export const useGrants = () => useContext(GrantsContext)
