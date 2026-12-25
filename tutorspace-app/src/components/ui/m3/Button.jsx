import { Loader2 } from 'lucide-react'

const VARIANT_CLASS = {
  filled: 'm3-btn-filled',
  tonal: 'm3-btn-tonal',
  outline: 'm3-btn-outline',
  text: 'm3-btn-text',
  danger: 'btn-danger',
}

const SIZE_CLASS = {
  sm: '!min-h-[42px] !px-4 !py-2 !text-m3-body-sm',
  md: '',
  lg: '!min-h-[54px] !px-7 !py-3.5 !text-m3-title-sm',
}

export function Button({
  variant = 'filled',
  size = 'md',
  loading = false,
  disabled = false,
  className = '',
  type = 'button',
  children,
  ...props
}) {
  const isDisabled = disabled || loading
  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={`${VARIANT_CLASS[variant] || VARIANT_CLASS.filled} ${SIZE_CLASS[size] || ''} ${className}`.trim()}
      {...props}
    >
      {loading ? <Loader2 size={18} className="animate-spin shrink-0" aria-hidden="true" /> : null}
      {children}
    </button>
  )
}

export function Fab({ className = '', children, ...props }) {
  return (
    <button type="button" className={`m3-fab ${className}`.trim()} {...props}>
      {children}
    </button>
  )
}
