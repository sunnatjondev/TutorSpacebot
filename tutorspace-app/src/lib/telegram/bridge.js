// @ts-check
import { LS_PREVIEW_ROLE_KEY, LS_THEME_KEY } from '../constants.js'

/**
 * @typedef {import('../api/types.js').TelegramUser} TelegramUser
 * @typedef {import('../api/types.js').TelegramPopupParams} TelegramPopupParams
 * @typedef {import('../api/types.js').UserRole} UserRole
 */

/** @type {Set<() => void>} */
const previewRoleListeners = new Set()

/** @type {boolean} */
let initializedOnce = false
/** @type {any} */
let initializedTgRef = null
/** @type {WeakMap<Function, Function>} */
const backClickWrappers = new WeakMap()
/** @type {Function | null} */
let lastBackHandler = null
/** @type {Function | null} */
let lastMainHandler = null

/**
 * @param {UserRole | string | null | undefined} value
 * @returns {UserRole}
 */
function normalizePreviewRole(value) {
  if (value === 'admin' || value === 'teacher' || value === 'student' || value === 'parent') {
    return value
  }
  return 'teacher'
}

/**
 * Returns the preview persona matching the requested role.
 * Only reachable when preview mode is enabled at build time.
 * @param {UserRole} role
 * @returns {TelegramUser}
 */
function getPreviewPersona(role) {
  if (role === 'admin') {
    return {
      id: 900001,
      first_name: 'Sardor',
      last_name: 'Karimov',
      username: 'sardor_admin',
      language_code: 'uz',
    }
  }
  if (role === 'student') {
    return {
      id: 900003,
      first_name: 'Jasur',
      last_name: 'Toshmatov',
      username: 'jasur_st',
      language_code: 'uz',
    }
  }
  if (role === 'parent') {
    return {
      id: 900004,
      first_name: 'Dilnoza',
      last_name: 'Toshmatova',
      username: 'dilnoza_p',
      language_code: 'uz',
    }
  }
  return {
    id: 900002,
    first_name: 'Aziza',
    last_name: 'Nazarova',
    username: 'aziza_english',
    language_code: 'uz',
  }
}

/**
 * @returns {boolean}
 */
export function isPreviewMode() {
  return import.meta.env.VITE_PREVIEW_MOCK === 'true'
}

/**
 * @returns {UserRole}
 */
export function getPreviewRole() {
  if (import.meta.env.VITE_PREVIEW_MOCK === 'true') {
    try {
      return normalizePreviewRole(localStorage.getItem(LS_PREVIEW_ROLE_KEY))
    } catch {
      return 'teacher'
    }
  }
  return 'teacher'
}

/**
 * @param {UserRole} nextRole
 */
export function setPreviewRole(nextRole) {
  if (import.meta.env.VITE_PREVIEW_MOCK === 'true') {
    const safeRole = normalizePreviewRole(nextRole)
    try {
      localStorage.setItem(LS_PREVIEW_ROLE_KEY, safeRole)
    } catch {
      // Ignore storage failures in private browsing modes.
    }
    previewRoleListeners.forEach((listener) => listener())
  }
}

/**
 * @param {() => void} listener
 * @returns {() => boolean}
 */
export function subscribePreviewRole(listener) {
  if (import.meta.env.VITE_PREVIEW_MOCK === 'true') {
    previewRoleListeners.add(listener)
    return () => previewRoleListeners.delete(listener)
  }
  return () => false
}

/**
 * Returns raw window.Telegram.WebApp when present (suppressed in preview mode
 * if no real Telegram initData exists).
 * @returns {any}
 */
export function getRawTelegramWebApp() {
  if (typeof window === 'undefined') return null
  const tg = /** @type {any} */ (window)?.Telegram?.WebApp || null
  if (import.meta.env.VITE_PREVIEW_MOCK === 'true') {
    return tg?.initData ? tg : null
  }
  return tg
}

/**
 * True only when running inside Telegram with signed initData.
 * @returns {boolean}
 */
export function isRealTelegram() {
  const tg = typeof window !== 'undefined' ? /** @type {any} */ (window)?.Telegram?.WebApp : null
  return Boolean(tg?.initData)
}

/**
 * @returns {string}
 */
export function getTelegramInitData() {
  const tg = typeof window !== 'undefined' ? /** @type {any} */ (window)?.Telegram?.WebApp : null
  return tg?.initData || ''
}

/**
 * @returns {TelegramUser | null}
 */
export function getTelegramUser() {
  const tg = getRawTelegramWebApp()
  if (tg?.initDataUnsafe?.user) {
    return tg.initDataUnsafe.user
  }
  if (import.meta.env.VITE_PREVIEW_MOCK === 'true') {
    return getPreviewPersona(getPreviewRole())
  }
  return null
}

/**
 * @returns {string | null}
 */
export function getTelegramStartParam() {
  const tg = getRawTelegramWebApp()
  const tgParam = tg?.initDataUnsafe?.start_param
  if (tgParam) return String(tgParam)
  if (typeof window === 'undefined') return null
  return new URLSearchParams(window.location.search).get('startapp')
}

/**
 * @returns {boolean}
 */
export function isTelegramReadyImmediate() {
  return Boolean(getRawTelegramWebApp()) || import.meta.env.VITE_PREVIEW_MOCK === 'true'
}

/**
 * @returns {Record<string, any>}
 */
export function getThemeParams() {
  return getRawTelegramWebApp()?.themeParams || {}
}

/**
 * @returns {'light' | 'dark' | null}
 */
export function getTelegramScheme() {
  const scheme = getRawTelegramWebApp()?.colorScheme
  return scheme === 'light' || scheme === 'dark' ? scheme : null
}

/**
 * @param {any} tg
 * @param {string} minVersion
 * @returns {boolean}
 */
function supportsVersion(tg, minVersion) {
  if (typeof tg?.isVersionAtLeast !== 'function') return true
  try {
    return tg.isVersionAtLeast(minVersion)
  } catch {
    return false
  }
}

/**
 * @param {'light' | 'dark'} theme
 * @param {{ headerColor: string, backgroundColor: string, bottomBarColor: string }} palette
 * @param {any} [tgArg]
 */
export function applyTelegramThemePalette(theme, palette, tgArg) {
  const tg = tgArg === undefined ? getRawTelegramWebApp() : tgArg
  if (!tg || !palette) return
  void theme

  try {
    if (typeof tg.setHeaderColor === 'function' && supportsVersion(tg, '6.1')) {
      tg.setHeaderColor(palette.headerColor)
    }
  } catch (err) {
    console.warn('[Theme] setHeaderColor failed:', err)
  }

  try {
    if (typeof tg.setBackgroundColor === 'function' && supportsVersion(tg, '6.1')) {
      tg.setBackgroundColor(palette.backgroundColor)
    }
  } catch (err) {
    console.warn('[Theme] setBackgroundColor failed:', err)
  }

  try {
    if (typeof tg.setBottomBarColor === 'function' && supportsVersion(tg, '7.10')) {
      tg.setBottomBarColor(palette.bottomBarColor)
    }
  } catch (err) {
    console.warn('[Theme] setBottomBarColor failed:', err)
  }
}

/**
 * Updates CSS variables for Telegram safe-area insets without clobbering
 * non-zero safeAreaInset with an empty contentSafeAreaInset object.
 * @param {any} tg
 */
function updateViewportInsets(tg) {
  if (typeof document === 'undefined' || !tg) return
  const contentInset = tg.contentSafeAreaInset
  const safeInset = tg.safeAreaInset
  const hasTop = contentInset?.top != null || safeInset?.top != null
  const hasBottom = contentInset?.bottom != null || safeInset?.bottom != null
  const top = (Number(safeInset?.top) || 0) + (Number(contentInset?.top) || 0)
  const bottom = Math.max(Number(safeInset?.bottom) || 0, Number(contentInset?.bottom) || 0)
  if (hasTop) {
    document.documentElement.style.setProperty('--tg-content-safe-area-top', `${top}px`)
  }
  if (hasBottom) {
    document.documentElement.style.setProperty('--tg-safe-area-bottom', `${bottom}px`)
  }
}

/**
 * Runs one-time Telegram WebApp SDK setup per active WebApp instance.
 * @param {(theme: 'light' | 'dark', tg: any) => void} syncThemeColors
 * @returns {() => void}
 */
export function initTelegramSdkOnce(syncThemeColors) {
  const tg = getRawTelegramWebApp()
  if (!tg) return () => {}

  if (!initializedOnce || initializedTgRef !== tg) {
    initializedOnce = true
    initializedTgRef = tg

    tg.ready?.()
    tg.expand?.()
    tg.disableVerticalSwipes?.()

    const storedTheme = (() => {
      try {
        const val = localStorage.getItem(LS_THEME_KEY)
        return val === 'light' || val === 'dark' ? val : null
      } catch {
        return null
      }
    })()

    const activeTheme = document.documentElement.classList.contains('light')
      ? 'light'
      : document.documentElement.classList.contains('dark')
        ? 'dark'
        : (storedTheme || (tg.colorScheme === 'light' ? 'light' : 'dark'))

    syncThemeColors(activeTheme, tg)
    tg.enableClosingConfirmation?.()
  }

  const handleInsetChange = () => updateViewportInsets(tg)
  handleInsetChange()
  tg.onEvent?.('contentSafeAreaChanged', handleInsetChange)
  tg.onEvent?.('safeAreaChanged', handleInsetChange)

  return () => {
    tg.offEvent?.('contentSafeAreaChanged', handleInsetChange)
    tg.offEvent?.('safeAreaChanged', handleInsetChange)
  }
}

/**
 * @param {() => void} handler
 * @returns {() => void}
 */
export function onTelegramThemeChanged(handler) {
  const tg = getRawTelegramWebApp()
  if (!tg?.onEvent) return () => {}
  tg.onEvent('themeChanged', handler)
  return () => {
    tg.offEvent?.('themeChanged', handler)
  }
}

/**
 * @param {() => void} handler
 * @returns {() => void}
 */
export function onTelegramViewportChanged(handler) {
  const tg = getRawTelegramWebApp()
  if (!tg?.onEvent) return () => {}
  tg.onEvent('viewportChanged', handler)
  return () => {
    tg.offEvent?.('viewportChanged', handler)
  }
}

/**
 * @returns {{ stableHeight: number, height: number } | null}
 */
export function getTelegramViewportHeights() {
  const tg = getRawTelegramWebApp()
  if (!tg || !(tg.viewportStableHeight > 0)) return null
  return {
    stableHeight: tg.viewportStableHeight,
    height: tg.viewportHeight,
  }
}

/**
 * @param {() => void} callback
 */
export function showTelegramBackButton(callback) {
  const tg = getRawTelegramWebApp()
  if (!tg?.BackButton) return
  if (lastBackHandler) {
    tg.BackButton.offClick?.(lastBackHandler)
  }
  const wrapped = () => callback()
  backClickWrappers.set(callback, wrapped)
  lastBackHandler = wrapped
  tg.BackButton.show()
  tg.BackButton.onClick(wrapped)
}

export function hideTelegramBackButton() {
  const tg = getRawTelegramWebApp()
  if (!tg?.BackButton) return
  if (lastBackHandler) {
    tg.BackButton.offClick?.(lastBackHandler)
    lastBackHandler = null
  }
  tg.BackButton.hide()
}

/**
 * @param {string} text
 * @param {() => void} callback
 */
export function showTelegramMainButton(text, callback) {
  const tg = getRawTelegramWebApp()
  if (!tg?.MainButton) return
  if (lastMainHandler) {
    tg.MainButton.offClick?.(lastMainHandler)
  }
  lastMainHandler = callback
  tg.MainButton.setText(text)
  tg.MainButton.show()
  tg.MainButton.onClick(callback)
}

export function hideTelegramMainButton() {
  const tg = getRawTelegramWebApp()
  if (!tg?.MainButton) return
  if (lastMainHandler) {
    tg.MainButton.offClick?.(lastMainHandler)
    lastMainHandler = null
  }
  tg.MainButton.hide()
}

export const telegramHaptic = {
  light: () => getRawTelegramWebApp()?.HapticFeedback?.impactOccurred('light'),
  medium: () => getRawTelegramWebApp()?.HapticFeedback?.impactOccurred('medium'),
  heavy: () => getRawTelegramWebApp()?.HapticFeedback?.impactOccurred('heavy'),
  success: () => getRawTelegramWebApp()?.HapticFeedback?.notificationOccurred('success'),
  error: () => getRawTelegramWebApp()?.HapticFeedback?.notificationOccurred('error'),
  warning: () => getRawTelegramWebApp()?.HapticFeedback?.notificationOccurred('warning'),
  selection: () => getRawTelegramWebApp()?.HapticFeedback?.selectionChanged(),
}

/**
 * @param {string} url
 */
export function openExternalLink(url) {
  const tg = getRawTelegramWebApp()
  if (tg?.openLink) {
    tg.openLink(url)
  } else if (url && typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

/**
 * @param {string} url
 */
export function openTelegramUrl(url) {
  const tg = getRawTelegramWebApp()
  if (tg?.openTelegramLink) {
    tg.openTelegramLink(url)
  } else if (url && typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

/**
 * @param {string} message
 * @returns {Promise<boolean>}
 */
export function showTelegramConfirm(message) {
  const tg = getRawTelegramWebApp()
  return new Promise((resolve) => {
    if (tg?.showConfirm) {
      tg.showConfirm(message, (confirmed) => resolve(Boolean(confirmed)))
    } else if (typeof window !== 'undefined') {
      resolve(window.confirm(message))
    } else {
      resolve(false)
    }
  })
}

/**
 * @param {string} message
 * @returns {Promise<void>}
 */
export function showTelegramAlert(message) {
  const tg = getRawTelegramWebApp()
  return new Promise((resolve) => {
    if (tg?.showAlert) {
      tg.showAlert(message, () => resolve())
    } else if (typeof window !== 'undefined') {
      window.alert(message)
      resolve()
    } else {
      resolve()
    }
  })
}

/**
 * @param {TelegramPopupParams} params
 * @returns {Promise<string | undefined>}
 */
export function showTelegramPopup(params) {
  const tg = getRawTelegramWebApp()
  return new Promise((resolve) => {
    if (tg?.showPopup) {
      tg.showPopup(params, (buttonId) => resolve(buttonId))
    } else if (typeof window !== 'undefined') {
      window.alert(params?.message || '')
      resolve(undefined)
    } else {
      resolve(undefined)
    }
  })
}

/**
 * @returns {boolean}
 */
export function canCloseTelegram() {
  return Boolean(getRawTelegramWebApp()?.close)
}

export function closeTelegram() {
  getRawTelegramWebApp()?.close?.()
}
