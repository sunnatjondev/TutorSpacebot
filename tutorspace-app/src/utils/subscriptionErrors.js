/**
 * Map Phase 3A subscription 402 codes to localized copy.
 * @param {any} err
 * @param {(key: string, vars?: Record<string, any>) => string} t
 */
export function subscriptionErrorMessage(err, t) {
  const code = err?.code
  const message = err?.message
  if (code === 'SUBSCRIPTION_GRACE_READ_ONLY' || message === 'subscription_grace_read_only') {
    return t('subscription.graceReadOnly')
  }
  if (code === 'SUBSCRIPTION_EXPIRED' || message === 'subscription_expired') {
    return t('subscription.expiredWrite')
  }
  return message || t('errors.generic')
}

export function isSubscriptionWriteBlocked(err) {
  const code = err?.code
  const message = err?.message
  return (
    code === 'SUBSCRIPTION_GRACE_READ_ONLY'
    || code === 'SUBSCRIPTION_EXPIRED'
    || message === 'subscription_grace_read_only'
    || message === 'subscription_expired'
    || err?.status === 402
  )
}

export function getSubscriptionAccess(subscription) {
  if (!subscription) return 'active'
  if (subscription.access === 'grace' || subscription.access === 'expired' || subscription.access === 'active') {
    return subscription.access
  }
  if (subscription.status === 'expired') return 'expired'
  return 'active'
}
