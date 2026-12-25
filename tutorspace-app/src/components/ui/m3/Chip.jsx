import { Check } from 'lucide-react'

export function Chip({ active = false, showCheck = false, className = '', children, ...props }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={`chip max-w-full truncate ${active ? 'chip-active' : ''} ${className}`.trim()}
      {...props}
    >
      {active && showCheck ? <Check size={15} strokeWidth={2.5} aria-hidden="true" /> : null}
      {children}
    </button>
  )
}
