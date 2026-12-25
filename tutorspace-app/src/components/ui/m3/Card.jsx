import { forwardRef } from 'react'

function cn(...parts) {
  return parts.filter(Boolean).join(' ')
}

export const Card = forwardRef(function Card(
  {
    as: Component = 'div',
    interactive = false,
    expressive = false,
    primary = false,
    className,
    children,
    ...props
  },
  ref,
) {
  const variant = primary
    ? 'm3-card-primary'
    : interactive
    ? 'm3-card-interactive'
    : expressive
    ? 'm3-card-expressive'
    : 'm3-card'
  return (
    <Component ref={ref} className={cn(variant, className)} {...props}>
      {children}
    </Component>
  )
})

export function CardInset({ className, children, ...props }) {
  return (
    <div className={cn('m3-card-inset', className)} {...props}>
      {children}
    </div>
  )
}

export function ListGroup({ className, children, ...props }) {
  return (
    <div className={cn('m3-list-group', className)} role="list" {...props}>
      {children}
    </div>
  )
}

export const ListGroupItem = forwardRef(function ListGroupItem(
  { as: Component = 'div', interactive = false, className, children, ...props },
  ref,
) {
  return (
    <Component
      ref={ref}
      role="listitem"
      className={cn(
        'm3-list-group-item',
        interactive && 'm3-list-group-item-interactive cursor-pointer text-left w-full',
        className,
      )}
      {...props}
    >
      {children}
    </Component>
  )
})
