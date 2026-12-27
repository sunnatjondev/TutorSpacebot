import { createContext, useContext, useEffect, useState } from 'react'
import { LS_THEME_KEY } from '../lib/constants.js'
import { onTelegramThemeChanged } from '../lib/telegram/bridge.js'
import { getTelegramColorScheme, syncTelegramThemeColors } from './telegramTheme.js'

function getValidStoredTheme() {
  try {
    const stored = localStorage.getItem(LS_THEME_KEY)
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
    return onTelegramThemeChanged(() => {
      const nextScheme = getTelegramColorScheme()
      if (nextScheme) setTheme(nextScheme)
    })
  }, [hasOverride])

  const toggleTheme = () => {
    setHasOverride(true)
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light'
      try {
        localStorage.setItem(LS_THEME_KEY, next)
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

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme() {
  const context = useContext(ThemeContext)
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider')
  }
  return context
}
