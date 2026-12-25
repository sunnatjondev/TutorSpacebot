import { useEffect, useRef, useState } from 'react'
import { syncTelegramThemeColors } from './telegramTheme.js'

function getGreeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Xayrli tong'
  if (hour < 17) return 'Xayrli kun'
  return 'Xayrli kech'
}

function getGreetingRu() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Доброе утро'
  if (hour < 17) return 'Добрый день'
  return 'Добрый вечер'
}

// Module-level LIFO stack so sheets/modals intercept Telegram BackButton
// without wiping underlying screen navigation handlers.
const backButtonStack = []
let backListenerBound = false
let boundTgRef = null

function handleGlobalBackClick() {
  const top = backButtonStack[backButtonStack.length - 1]
  if (top?.handlerRef?.current) {
    top.handlerRef.current()
  }
}

function syncBackButton(tg) {
  if (!tg?.BackButton) return
  if (boundTgRef !== tg) {
    if (boundTgRef?.BackButton && backListenerBound) {
      boundTgRef.BackButton.offClick?.(handleGlobalBackClick)
    }
    boundTgRef = tg
    backListenerBound = false
  }

  if (backButtonStack.length > 0) {
    if (!backListenerBound) {
      tg.BackButton.onClick(handleGlobalBackClick)
      backListenerBound = true
    }
    tg.BackButton.show()
  } else {
    if (backListenerBound) {
      tg.BackButton.offClick?.(handleGlobalBackClick)
      backListenerBound = false
    }
    tg.BackButton.hide()
  }
}

export function useTelegram() {
  const tg = window?.Telegram?.WebApp
  const [user, setUser] = useState(() => tg?.initDataUnsafe?.user || null)
  const [ready, setReady] = useState(() => !!tg)

  useEffect(() => {
    let cancelled = false

    if (tg) {
      const updateViewportInsets = () => {
        const inset = tg.contentSafeAreaInset || tg.safeAreaInset || {}
        document.documentElement.style.setProperty('--tg-content-safe-area-top', `${inset.top || 0}px`)
        document.documentElement.style.setProperty('--tg-safe-area-bottom', `${inset.bottom || 0}px`)
      }

      tg.ready()
      tg.expand()
      tg.disableVerticalSwipes?.()
      const storedTheme = (() => {
        try {
          const val = localStorage.getItem('tutorspace-theme')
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
      syncTelegramThemeColors(activeTheme, tg)
      updateViewportInsets()
      tg.onEvent?.('contentSafeAreaChanged', updateViewportInsets)
      tg.onEvent?.('safeAreaChanged', updateViewportInsets)
      tg.enableClosingConfirmation?.()
      const tgUser = tg.initDataUnsafe?.user
      window.requestAnimationFrame(() => {
        if (cancelled) return
        if (tgUser) setUser(tgUser)
        setReady(true)
      })
      return () => {
        cancelled = true
        tg.offEvent?.('contentSafeAreaChanged', updateViewportInsets)
        tg.offEvent?.('safeAreaChanged', updateViewportInsets)
      }
    }

    window.requestAnimationFrame(() => {
      if (!cancelled) setReady(true)
    })

    return () => { cancelled = true }
  }, [tg])

  const displayName = user?.first_name || 'User'

  const showBackButton = (callback) => {
    if (tg?.BackButton) {
      tg.BackButton.show()
      tg.BackButton.onClick(callback)
    }
  }

  const hideBackButton = () => {
    if (tg?.BackButton) {
      tg.BackButton.hide()
      tg.BackButton.offClick()
    }
  }

  const showMainButton = (text, callback) => {
    if (tg?.MainButton) {
      tg.MainButton.setText(text)
      tg.MainButton.show()
      tg.MainButton.onClick(callback)
    }
  }

  const hideMainButton = () => {
    if (tg?.MainButton) {
      tg.MainButton.hide()
      tg.MainButton.offClick()
    }
  }

  const haptic = {
    light: () => tg?.HapticFeedback?.impactOccurred('light'),
    medium: () => tg?.HapticFeedback?.impactOccurred('medium'),
    heavy: () => tg?.HapticFeedback?.impactOccurred('heavy'),
    success: () => tg?.HapticFeedback?.notificationOccurred('success'),
    error: () => tg?.HapticFeedback?.notificationOccurred('error'),
    warning: () => tg?.HapticFeedback?.notificationOccurred('warning'),
    selection: () => tg?.HapticFeedback?.selectionChanged(),
  }

  const openLink = (url) => {
    if (tg) {
      tg.openLink(url)
    } else if (url) {
      window.open(url, '_blank')
    }
  }

  const openTelegramLink = (url) => {
    if (tg) {
      tg.openTelegramLink(url)
    } else if (url) {
      window.open(url, '_blank')
    }
  }

  const showConfirm = (message) => {
    return new Promise((resolve) => {
      if (tg?.showConfirm) {
        tg.showConfirm(message, (confirmed) => resolve(confirmed))
      } else {
        resolve(window.confirm(message))
      }
    })
  }

  const showAlert = (message) => {
    return new Promise((resolve) => {
      if (tg?.showAlert) {
        tg.showAlert(message, () => resolve())
      } else {
        window.alert(message)
        resolve()
      }
    })
  }

  return {
    tg,
    user,
    ready,
    displayName,
    greeting: getGreeting(),
    greetingRu: getGreetingRu(),
    isInTelegram: !!tg,
    showBackButton,
    hideBackButton,
    showMainButton,
    hideMainButton,
    haptic,
    openLink,
    openTelegramLink,
    showConfirm,
    showAlert,
    themeParams: tg?.themeParams || {},
  }
}

export function useTelegramBackHandler(callback, enabled = true) {
  const { tg } = useTelegram()
  const handlerRef = useRef(callback)

  useEffect(() => {
    handlerRef.current = callback
  }, [callback])

  useEffect(() => {
    if (!enabled) return undefined
    const entry = { handlerRef }
    backButtonStack.push(entry)
    syncBackButton(tg)
    return () => {
      const idx = backButtonStack.lastIndexOf(entry)
      if (idx !== -1) backButtonStack.splice(idx, 1)
      syncBackButton(tg)
    }
  }, [enabled, tg])
}

export function useTelegramBackButton(callback) {
  useTelegramBackHandler(callback, true)
}
