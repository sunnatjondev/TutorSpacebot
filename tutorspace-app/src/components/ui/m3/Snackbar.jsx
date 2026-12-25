import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react'

const SnackbarContext = createContext(null)

const VARIANT_STYLES = {
  info: {
    container: 'bg-surface-highest text-on-surface border border-outline-variant/60',
    icon: Info,
  },
  success: {
    container: 'bg-success-container text-on-success-container',
    icon: CheckCircle2,
  },
  warning: {
    container: 'bg-warning-container text-on-warning-container',
    icon: AlertTriangle,
  },
  error: {
    container: 'bg-error-container text-on-error-container',
    icon: AlertCircle,
  },
}

export function SnackbarProvider({ children }) {
  const [snackbar, setSnackbar] = useState(null)
  const timerRef = useRef(null)

  const hideSnackbar = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setSnackbar(null)
  }, [])

  const showSnackbar = useCallback((options) => {
    const normalized = typeof options === 'string' ? { message: options } : options
    if (!normalized?.message) return

    if (timerRef.current) clearTimeout(timerRef.current)

    const id = Date.now()
    const duration = normalized.duration ?? (normalized.variant === 'error' ? 4500 : 3000)

    setSnackbar({
      id,
      message: normalized.message,
      variant: normalized.variant || 'info',
      actionLabel: normalized.actionLabel,
      onAction: normalized.onAction,
    })

    if (duration > 0) {
      timerRef.current = setTimeout(() => {
        setSnackbar((curr) => (curr?.id === id ? null : curr))
      }, duration)
    }
  }, [])

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  const meta = snackbar ? (VARIANT_STYLES[snackbar.variant] || VARIANT_STYLES.info) : null
  const Icon = meta?.icon

  return (
    <SnackbarContext.Provider value={{ showSnackbar, hideSnackbar }}>
      {children}
      {snackbar && (
        <div
          className="fixed left-3 right-3 max-w-[456px] mx-auto z-[120] pointer-events-none flex justify-center"
          style={{ bottom: 'calc(5.85rem + var(--tg-safe-area-bottom))' }}
          aria-live="polite"
          role={snackbar.variant === 'error' ? 'alert' : 'status'}
        >
          <div
            key={snackbar.id}
            className={`pointer-events-auto w-full flex items-center gap-3 px-4 py-3 rounded-xl shadow-m3-elevation-3 animate-toast-in ${meta.container}`}
          >
            {Icon ? <Icon size={20} className="shrink-0" aria-hidden="true" /> : null}
            <p className="flex-1 min-w-0 text-m3-body-md font-medium text-balance-safe">
              {snackbar.message}
            </p>
            {snackbar.actionLabel && snackbar.onAction ? (
              <button
                type="button"
                onClick={() => {
                  const fn = snackbar.onAction
                  hideSnackbar()
                  fn()
                }}
                className="m3-press min-h-[36px] px-3 rounded-full bg-surface-lowest/20 font-bold text-m3-label-md shrink-0"
              >
                {snackbar.actionLabel}
              </button>
            ) : (
              <button
                type="button"
                onClick={hideSnackbar}
                aria-label="Close"
                className="m3-press w-8 h-8 rounded-full flex items-center justify-center shrink-0 opacity-80"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
    </SnackbarContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSnackbar() {
  const ctx = useContext(SnackbarContext)
  if (!ctx) {
    throw new Error('useSnackbar must be used inside SnackbarProvider')
  }
  return ctx
}
