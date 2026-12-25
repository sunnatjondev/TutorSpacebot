export function EmptyState({ icon: Icon, title, description, action, className = '' }) {
  return (
    <div className={`py-7 px-3 text-center flex flex-col items-center gap-2.5 min-h-[7.5rem] justify-center ${className}`.trim()}>
      {Icon ? (
        <div className="w-12 h-12 rounded-2xl bg-surface-high text-on-surface-variant flex items-center justify-center">
          <Icon size={24} aria-hidden="true" />
        </div>
      ) : null}
      {title ? <p className="text-m3-title-sm text-on-surface text-balance-safe">{title}</p> : null}
      {description ? <p className="text-m3-body-sm text-on-surface-variant text-balance-safe max-w-[18rem]">{description}</p> : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  )
}
