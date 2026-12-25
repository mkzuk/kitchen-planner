import { useAuth } from '../auth/AuthProvider'
import { THEMES, type Theme } from './themes'

export default function ThemePicker() {
  const { state, setTheme } = useAuth()
  const current = state.status === 'signedIn' ? state.theme : 'stolarz'

  return (
    <div className="flex items-center gap-2 text-sm text-drewno-jasne">
      <label htmlFor="theme-select">Motyw</label>
      <select
        id="theme-select"
        value={current}
        onChange={(e) => setTheme(e.target.value as Theme)}
        className="rounded-md border border-slad bg-bez-jasny px-2 py-1 text-drewno"
      >
        {THEMES.map((t) => (
          <option key={t.value} value={t.value}>{t.label}</option>
        ))}
      </select>
    </div>
  )
}
