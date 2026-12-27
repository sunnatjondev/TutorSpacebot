import {
  LS_LANG_KEY,
  LS_PREVIEW_ROLE_KEY,
  LS_ROLE_KEY,
  LS_TG_ID_KEY,
  LS_THEME_KEY,
} from '../lib/constants.js'

const PRESERVED_KEYS = new Set([LS_THEME_KEY, LS_LANG_KEY])

/**
 * Remove TutorSpace account/session keys without wiping theme or language.
 */
export function clearAccountStorage() {
  const keys = []
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key) keys.push(key)
    }
  } catch {
    return
  }

  keys.forEach((key) => {
    if (PRESERVED_KEYS.has(key)) return
    if (key.startsWith('ts_') || key === LS_ROLE_KEY || key === LS_TG_ID_KEY || key === LS_PREVIEW_ROLE_KEY) {
      try {
        localStorage.removeItem(key)
      } catch {
        // Ignore storage failures in private browsing.
      }
    }
  })
}
