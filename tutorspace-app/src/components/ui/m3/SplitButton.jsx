import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Loader2 } from 'lucide-react'
import { useTelegramBackHandler } from '../../../hooks/useTelegram'

/**
 * Material 3 Expressive Split Button:
 * - Leading pill segment executes the primary action.
 * - Trailing pill segment toggles secondary menu options.
 */
export function SplitButton({
  label,
  icon: Icon,
  onClick,
  menuItems = [],
  variant = 'filled',
  loading = false,
  disabled = false,
  className = '',
  menuLabel = 'More options',
}) {
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef(null)

  useTelegramBackHandler(() => setOpen(false), open)

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const palette = variant === 'tonal'
    ? 'bg-secondary-container text-on-secondary-container'
    : 'bg-primary text-on-primary'

  const isDisabled = disabled || loading

  return (
    <div ref={wrapperRef} className={`relative inline-flex items-stretch gap-0.5 ${className}`.trim()}>
      <button
        type="button"
        disabled={isDisabled}
        aria-busy={loading || undefined}
        onClick={onClick}
        className={`m3-press flex-1 inline-flex items-center justify-center gap-2 min-h-touch pl-5 pr-4 py-3 font-semibold text-m3-label-lg rounded-l-full rounded-r-xs ${palette}`}
        style={{ boxShadow: 'var(--elev-1)' }}
      >
        {loading ? (
          <Loader2 size={18} className="animate-spin shrink-0" aria-hidden="true" />
        ) : Icon ? (
          <Icon size={18} className="shrink-0" aria-hidden="true" />
        ) : null}
        <span className="truncate">{label}</span>
      </button>

      {menuItems.length > 0 && (
        <button
          type="button"
          disabled={isDisabled}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={menuLabel}
          onClick={() => setOpen((prev) => !prev)}
          className={`m3-press inline-flex items-center justify-center min-h-touch w-12 rounded-r-full rounded-l-xs ${palette}`}
          style={{ boxShadow: 'var(--elev-1)' }}
        >
          <ChevronDown
            size={18}
            className="transition-transform duration-200"
            style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}
            aria-hidden="true"
          />
        </button>
      )}

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+8px)] min-w-[200px] max-w-[calc(100vw-32px)] bg-surface-high border border-outline-variant/60 rounded-xl p-1.5 shadow-m3-elevation-3 animate-scale-in z-50"
        >
          {menuItems.map((item, idx) => {
            const ItemIcon = item.icon
            return (
              <button
                key={item.key || idx}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false)
                  item.onClick?.()
                }}
                className="m3-press w-full flex items-center gap-3 px-3.5 min-h-touch rounded-lg text-left text-m3-body-md font-semibold text-on-surface hover:bg-surface-highest"
              >
                {ItemIcon ? <ItemIcon size={18} className="text-primary shrink-0" aria-hidden="true" /> : null}
                <span className="truncate">{item.label}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
