import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { backendReady } from '#backend'
import App from './App.tsx'
import { AuthProvider } from './auth/AuthProvider'
import './index.css'
import StartupErrorPage from './pages/StartupErrorPage'
import { applyTheme, storedTheme } from './theme/themes'

applyTheme(storedTheme())

const root = createRoot(document.getElementById('root')!)

backendReady().then(
  () =>
    root.render(
      <StrictMode>
        <AuthProvider>
          <App />
        </AuthProvider>
      </StrictMode>,
    ),
  (error: unknown) => {
    console.error(error)
    root.render(<StartupErrorPage />)
  },
)
