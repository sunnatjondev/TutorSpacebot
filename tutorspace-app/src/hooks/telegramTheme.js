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

export function getTelegramColorScheme(tg = window?.Telegram?.WebApp) {
  const scheme = tg?.colorScheme
  return scheme === 'light' || scheme === 'dark' ? scheme : null
}

function supportsTgVersion(tg, minVersion) {
  if (typeof tg?.isVersionAtLeast !== 'function') return true
  try {
    return tg.isVersionAtLeast(minVersion)
  } catch {
    return false
  }
}

export function syncTelegramThemeColors(theme, tg = window?.Telegram?.WebApp) {
  if (!tg) return
  const palette = TELEGRAM_THEME_COLORS[theme === 'light' ? 'light' : 'dark']

  try {
    if (typeof tg.setHeaderColor === 'function' && supportsTgVersion(tg, '6.1')) {
      tg.setHeaderColor(palette.headerColor)
    }
  } catch (err) {
    console.warn('[Theme] setHeaderColor failed:', err)
  }

  try {
    if (typeof tg.setBackgroundColor === 'function' && supportsTgVersion(tg, '6.1')) {
      tg.setBackgroundColor(palette.backgroundColor)
    }
  } catch (err) {
    console.warn('[Theme] setBackgroundColor failed:', err)
  }

  try {
    if (typeof tg.setBottomBarColor === 'function' && supportsTgVersion(tg, '7.10')) {
      tg.setBottomBarColor(palette.bottomBarColor)
    }
  } catch (err) {
    console.warn('[Theme] setBottomBarColor failed:', err)
  }
}
