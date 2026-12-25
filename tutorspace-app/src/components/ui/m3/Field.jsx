export function Field({ label, hint, error, required = false, children, className = '' }) {
  return (
    <label className={`block space-y-1.5 ${className}`.trim()}>
      {label ? (
        <span className="block text-m3-label-md text-on-surface-variant">
          {label}
          {required ? <span className="text-error ml-0.5" aria-hidden="true">*</span> : null}
        </span>
      ) : null}
      {children}
      {error ? (
        <span className="block text-m3-body-sm text-error text-balance-safe" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="block text-m3-body-sm text-on-surface-variant text-balance-safe">
          {hint}
        </span>
      ) : null}
    </label>
  )
}
