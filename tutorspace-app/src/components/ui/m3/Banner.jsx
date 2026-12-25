import { Button } from './Button.jsx'

const VARIANT_CLASS = {
  error: 'm3-banner-error',
  warning: 'm3-banner-warning',
  tonal: 'm3-banner-tonal',
}

export function Banner({
  variant = 'tonal',
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  className = '',
}) {
  const buttonVariant = variant === 'error' ? 'danger' : 'filled'
  return (
    <div className={`${VARIANT_CLASS[variant] || VARIANT_CLASS.tonal} ${className}`.trim()} role={variant === 'error' ? 'alert' : 'status'}>
      <div className="min-w-0">
        {title && (
          <h3 className="text-m3-title-sm flex items-center gap-2 mb-1 text-balance-safe">
            {Icon ? <Icon size={18} className="shrink-0" aria-hidden="true" /> : null}
            <span>{title}</span>
          </h3>
        )}
        {description && (
          <p className="text-m3-body-sm opacity-90 text-balance-safe">{description}</p>
        )}
      </div>
      {actionLabel && onAction ? (
        <Button
          variant={buttonVariant}
          size="sm"
          className={`w-full ${variant === 'error' ? '!bg-error !text-on-error' : ''}`}
          onClick={onAction}
        >
          {actionLabel}
        </Button>
      ) : null}
    </div>
  )
}
