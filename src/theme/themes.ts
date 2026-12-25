export type Theme = 'stolarz' | 'white' | 'dark'

export const THEMES: { value: Theme; label: string }[] = [
  { value: 'stolarz', label: 'Classical' },
  { value: 'white', label: 'White' },
  { value: 'dark', label: 'Dark' },
]

const STORAGE_KEY = 'theme'

export function parseTheme(value: unknown): Theme {
  return THEMES.some((t) => t.value === value) ? (value as Theme) : 'stolarz'
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // Storage can be unavailable (private mode); the theme still applies for this page.
  }
}

export function storedTheme(): Theme {
  try {
    return parseTheme(localStorage.getItem(STORAGE_KEY))
  } catch {
    return 'stolarz'
  }
}
