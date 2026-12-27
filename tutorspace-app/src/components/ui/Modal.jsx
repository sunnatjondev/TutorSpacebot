import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import { useTelegramBackHandler } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'

export function Modal({
  isOpen,
  onClose,
  title,
  children,
  closeOnBackdropClick = true,
  showHandle = true,
}) {
  const titleId = useId()
  const { t } = useI18n()
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useTelegramBackHandler(() => {
    onCloseRef.current?.()
  }, isOpen)

  useEffect(() => {
    if (!isOpen) return undefined
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onCloseRef.current?.()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen])

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center pt-12"
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
    >
      <div
        className="absolute inset-0 animate-fade-in"
        style={{ backgroundColor: 'var(--scrim)' }}
        onClick={closeOnBackdropClick ? onClose : undefined}
      />
      <div
        className="relative w-full max-w-[480px] bg-surface-container rounded-t-sheet border-t border-outline-variant/50 shadow-m3-elevation-3 animate-slide-up flex flex-col"
        style={{ maxHeight: '86dvh' }}
      >
        {showHandle && (
          <div className="pt-3 pb-1 flex justify-center shrink-0" aria-hidden="true">
            <span className="w-9 h-1 rounded-full bg-outline-variant" />
          </div>
        )}
        <div className="flex items-center justify-between gap-3 px-5 pt-2 pb-3 shrink-0">
          <h2 id={titleId} className="m3-title-lg truncate">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('modal.close')}
            className="m3-btn-icon"
          >
            <X size={20} />
          </button>
        </div>
        <div
          className="flex-1 overflow-y-auto px-5"
          style={{ paddingBottom: 'max(24px, calc(var(--tg-safe-area-bottom) + 20px))' }}
        >
          {children}
        </div>
      </div>
    </div>
  )
}

export { Modal as BottomSheet }
