import { applyTelegramThemePalette, getTelegramScheme } from '../lib/telegram/bridge.js'

// Exact M3 surface colors matching src/index.css
export const TELEGRAM_THEME_COLORS = {
  light: {
    headerColor: '#FAF8FE',
    backgroundColor: '#FAF8FE',
    bottomBarColor: '#F0ECF7',
  },
  dark: {
    headerColor: '#0E0C12',
    backgroundColor: '#0E0C12',
    bottomBarColor: '#1B1821',
  },
}

export function getTelegramColorScheme(tg) {
  if (tg && (tg.colorScheme === 'light' || tg.colorScheme === 'dark')) {
    return tg.colorScheme
  }
  return getTelegramScheme()
}

export function syncTelegramThemeColors(theme, tg) {
  const palette = TELEGRAM_THEME_COLORS[theme === 'light' ? 'light' : 'dark']
  applyTelegramThemePalette(theme === 'light' ? 'light' : 'dark', palette, tg)
}
