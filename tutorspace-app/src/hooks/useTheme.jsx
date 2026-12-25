import { createContext, useContext, useEffect, useState } from 'react'
import { getTelegramColorScheme, syncTelegramThemeColors } from './telegramTheme.js'

const THEME_STORAGE_KEY = 'tutorspace-theme'

function getValidStoredTheme() {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY)
    return stored === 'light' || stored === 'dark' ? stored : null
  } catch {
    return null
  }
}

const ThemeContext = createContext()

export function ThemeProvider({ children }) {
  const [hasOverride, setHasOverride] = useState(() => Boolean(getValidStoredTheme()))
  const [theme, setTheme] = useState(() => {
    return getValidStoredTheme() || getTelegramColorScheme() || 'dark'
  })

  useEffect(() => {
    const root = window.document.documentElement
    root.classList.remove('light', 'dark')
    root.classList.add(theme)
    syncTelegramThemeColors(theme)
  }, [theme])

  useEffect(() => {
    if (hasOverride) return undefined
    const tg = window?.Telegram?.WebApp
    if (!tg?.onEvent) return undefined

    const handleThemeChanged = () => {
      const nextScheme = getTelegramColorScheme(tg)
      if (nextScheme) setTheme(nextScheme)
    }

    tg.onEvent('themeChanged', handleThemeChanged)
    return () => {
      tg.offEvent?.('themeChanged', handleThemeChanged)
    }
  }, [hasOverride])

  const toggleTheme = () => {
    setHasOverride(true)
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light'
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next)
      } catch (err) {
        console.warn('[Theme] Failed to save theme:', err)
      }
      return next
    })
  }

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider')
  }
  return context
}
