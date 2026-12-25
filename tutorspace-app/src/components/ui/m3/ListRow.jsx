import { ChevronRight } from 'lucide-react'

export function ListRow({
  leading,
  title,
  subtitle,
  trailing,
  onClick,
  showChevron = false,
  disabled = false,
  className = '',
}) {
  const Comp = onClick ? 'button' : 'div'
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      disabled={onClick ? disabled : undefined}
      onClick={onClick}
      className={`flex w-full items-center gap-3 py-3 min-h-touch text-left min-w-0 ${
        onClick ? 'm3-press cursor-pointer rounded-lg px-1 -mx-1 hover:bg-surface-high/60' : ''
      } ${className}`.trim()}
    >
      {leading ? <span className="shrink-0">{leading}</span> : null}
      <div className="min-w-0 flex-1">
        {title ? <p className="text-m3-body-md font-semibold text-on-surface truncate">{title}</p> : null}
        {subtitle ? <p className="text-m3-body-sm text-on-surface-variant truncate mt-0.5">{subtitle}</p> : null}
      </div>
      {trailing ? <span className="shrink-0">{trailing}</span> : null}
      {showChevron ? <ChevronRight size={18} className="text-on-surface-variant shrink-0" aria-hidden="true" /> : null}
    </Comp>
  )
}
