const TONE_CLASSES = [
  'bg-primary-container text-on-primary-container',
  'bg-secondary-container text-on-secondary-container',
  'bg-tertiary-container text-on-tertiary-container',
  'bg-success-container text-on-success-container',
  'bg-warning-container text-on-warning-container',
]

const COLOR_MAP = {
  purple: 'bg-primary-container text-on-primary-container',
  blue: 'bg-secondary-container text-on-secondary-container',
  pink: 'bg-tertiary-container text-on-tertiary-container',
  green: 'bg-success-container text-on-success-container',
  teal: 'bg-success-container text-on-success-container',
  orange: 'bg-warning-container text-on-warning-container',
}

export function Avatar({ name, size = 'md', src, photoUrl, color, className = '' }) {
  const imageSrc = src || photoUrl
  const initials = name
    ? name.trim().split(/\s+/).map((n) => n[0]).join('').slice(0, 2).toUpperCase()
    : '?'

  const sizes = {
    xs: 'w-8 h-8 text-m3-label-sm',
    sm: 'w-9 h-9 text-m3-label-md',
    md: 'w-11 h-11 text-m3-title-sm',
    lg: 'w-12 h-12 text-m3-title-md',
    xl: 'w-16 h-16 text-m3-headline-sm',
  }

  const toneIndex = name ? name.charCodeAt(0) % TONE_CLASSES.length : 0
  const toneClass = (color && COLOR_MAP[color]) || TONE_CLASSES[toneIndex]

  if (imageSrc) {
    return (
      <div className={`${sizes[size] || sizes.md} rounded-full overflow-hidden shrink-0 ${className}`}>
        <img src={imageSrc} alt={name || 'Avatar'} className="w-full h-full object-cover" />
      </div>
    )
  }

  return (
    <div
      className={`${sizes[size] || sizes.md} rounded-full flex items-center justify-center font-bold shrink-0 ${toneClass} ${className}`}
      aria-hidden="true"
    >
      {initials}
    </div>
  )
}
