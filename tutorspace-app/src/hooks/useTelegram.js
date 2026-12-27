import { useEffect, useRef, useState } from 'react'
import { syncTelegramThemeColors } from './telegramTheme.js'
import {
  getRawTelegramWebApp,
  getTelegramUser,
  getThemeParams,
  hideTelegramBackButton,
  hideTelegramMainButton,
  initTelegramSdkOnce,
  isRealTelegram,
  isTelegramReadyImmediate,
  openExternalLink,
  openTelegramUrl,
  showTelegramAlert,
  showTelegramBackButton,
  showTelegramConfirm,
  showTelegramMainButton,
  showTelegramPopup,
  subscribePreviewRole,
  telegramHaptic,
} from '../lib/telegram/bridge.js'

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
  const tg = getRawTelegramWebApp()
  const [user, setUser] = useState(() => getTelegramUser())
  const [ready, setReady] = useState(() => isTelegramReadyImmediate())

  useEffect(() => {
    let cancelled = false
    const cleanupSdk = initTelegramSdkOnce(syncTelegramThemeColors)
    const unsubscribePreview = subscribePreviewRole(() => {
      if (!cancelled) {
        setUser(getTelegramUser())
      }
    })

    const resolvedUser = getTelegramUser()
    window.requestAnimationFrame(() => {
      if (cancelled) return
      if (resolvedUser) setUser(resolvedUser)
      setReady(true)
    })

    return () => {
      cancelled = true
      cleanupSdk()
      unsubscribePreview()
    }
  }, [tg])

  const displayName = user?.first_name || 'User'

  return {
    tg,
    user,
    ready,
    displayName,
    greeting: getGreeting(),
    greetingRu: getGreetingRu(),
    isInTelegram: isRealTelegram(),
    showBackButton: showTelegramBackButton,
    hideBackButton: hideTelegramBackButton,
    showMainButton: showTelegramMainButton,
    hideMainButton: hideTelegramMainButton,
    haptic: telegramHaptic,
    openLink: openExternalLink,
    openTelegramLink: openTelegramUrl,
    showConfirm: showTelegramConfirm,
    showAlert: showTelegramAlert,
    showPopup: showTelegramPopup,
    themeParams: getThemeParams(),
  }
}

export function useTelegramBackHandler(callback, enabled = true) {
  const tg = getRawTelegramWebApp()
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
