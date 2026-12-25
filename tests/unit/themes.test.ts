import { beforeEach, describe, expect, test } from 'vitest'
import { applyTheme, parseTheme, storedTheme } from '../../src/theme/themes'

describe('themes', () => {
  beforeEach(() => localStorage.clear())

  test('parseTheme falls back to stolarz', () => {
    expect(parseTheme('dark')).toBe('dark')
    expect(parseTheme('white')).toBe('white')
    for (const v of ['neon', null, undefined, 3]) expect(parseTheme(v)).toBe('stolarz')
  })

  test('applyTheme sets data-theme and localStorage', () => {
    applyTheme('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('theme')).toBe('dark')
  })

  test('storedTheme ignores garbage', () => {
    localStorage.setItem('theme', '"><script>')
    expect(storedTheme()).toBe('stolarz')
    localStorage.setItem('theme', 'white')
    expect(storedTheme()).toBe('white')
  })
})
