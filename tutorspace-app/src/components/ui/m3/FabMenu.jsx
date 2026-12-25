import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { useTelegramBackHandler } from '../../../hooks/useTelegram'

/**
 * Material 3 Expressive FAB with expanding speed-dial menu.
 * Items animate in staggered using GPU transform + opacity only.
 */
export function FabMenu({
  actions = [],
  label = 'Actions',
  closeLabel = 'Close',
  haptic,
}) {
  const [open, setOpen] = useState(false)

  useTelegramBackHandler(() => setOpen(false), open)

  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  const handleToggle = () => {
    haptic?.medium?.()
    setOpen((prev) => !prev)
  }

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 animate-fade-in"
          style={{ backgroundColor: 'var(--scrim)' }}
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}

      {open && (
        <div
          className="fixed right-4 z-40 flex flex-col items-end gap-2.5"
          style={{ bottom: 'calc(10rem + var(--tg-safe-area-bottom))' }}
          role="menu"
          aria-label={label}
        >
          {actions.map((action, index) => {
            const Icon = action.icon
            const reverseIndex = actions.length - 1 - index
            return (
              <button
                key={action.key || index}
                type="button"
                role="menuitem"
                onClick={() => {
                  haptic?.selection?.()
                  setOpen(false)
                  action.onClick?.()
                }}
                style={{
                  animationDelay: `${reverseIndex * 35}ms`,
                  boxShadow: 'var(--elev-2)',
                }}
                className="m3-press animate-fab-item inline-flex items-center gap-3 min-h-touch pl-4 pr-3 py-2.5 rounded-full bg-primary-container text-on-primary-container font-semibold text-m3-label-lg"
              >
                <span className="whitespace-nowrap">{action.label}</span>
                {Icon ? (
                  <span className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center shrink-0">
                    <Icon size={17} aria-hidden="true" />
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      )}

      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        aria-label={open ? closeLabel : label}
        className={`m3-fab ${open ? '!bg-secondary-container !text-on-secondary-container !rounded-full' : ''}`}
      >
        <Plus
          size={26}
          strokeWidth={2.5}
          style={{
            transform: open ? 'rotate(45deg)' : 'rotate(0deg)',
            transition: 'transform 220ms var(--motion-spring)',
          }}
          aria-hidden="true"
        />
      </button>
    </>
  )
}
