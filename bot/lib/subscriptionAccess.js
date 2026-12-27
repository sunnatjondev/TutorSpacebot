export const SUBSCRIPTION_GRACE_MS = 3 * 24 * 60 * 60 * 1000

export const READ_ONLY_API_ROUTES = new Set([
  '/api/auth/session',
  '/api/admin/dashboard',
  '/api/admin/teachers',
  '/api/admin/rooms',
  '/api/admin/payroll',
  '/api/teacher/dashboard',
  '/api/teacher/groups',
  '/api/teacher/payments',
  '/api/teacher/schedule',
  '/api/teacher/analytics',
  '/api/teacher/export',
  '/api/teacher/my-salary',
  '/api/groups/detail',
  '/api/groups/homework',
  '/api/groups/day-attendance',
  '/api/groups/monthly-stats',
  '/api/student/dashboard',
  '/api/student/groups',
  '/api/student/payments',
  '/api/student/schedule',
  '/api/student/homework',
  '/api/parent/children',
  '/api/billing/status',
  '/api/students/claim/conflict-check',
])

export const BILLING_RECOVERY_ROUTES = new Set([
  '/api/billing/create-order',
  '/api/billing/submit-payment',
  '/api/billing/cancel-order',
  '/api/billing/auto-renew',
])

export const AUTH_AND_ACCOUNT_ROUTES = new Set([
  '/api/auth/role',
  '/api/auth/invite/join',
  '/api/auth/teacher-invite/join',
  '/api/auth/student-claim/join',
  '/api/user/settings',
  '/api/user/delete',
])

export function deriveSubscriptionAccess(expiresAt, now = new Date()) {
  if (!expiresAt) {
    return {
      access: 'expired',
      graceEndsAt: null,
      graceDaysLeft: 0,
    }
  }

  const expiry = expiresAt instanceof Date ? expiresAt : new Date(expiresAt)
  if (!Number.isFinite(expiry.getTime())) {
    return {
      access: 'expired',
      graceEndsAt: null,
      graceDaysLeft: 0,
    }
  }

  const graceEndsAt = new Date(expiry.getTime() + SUBSCRIPTION_GRACE_MS)
  if (now.getTime() <= expiry.getTime()) {
    return {
      access: 'active',
      graceEndsAt: graceEndsAt.toISOString(),
      graceDaysLeft: 3,
    }
  }
  if (now.getTime() <= graceEndsAt.getTime()) {
    const graceDaysLeft = Math.max(0, Math.ceil((graceEndsAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
    return {
      access: 'grace',
      graceEndsAt: graceEndsAt.toISOString(),
      graceDaysLeft,
    }
  }
  return {
    access: 'expired',
    graceEndsAt: graceEndsAt.toISOString(),
    graceDaysLeft: 0,
  }
}

export function isSubscriptionWritable(access) {
  return access === 'active' || access === 'grace'
}

export function isMutatingApiRoute(pathname) {
  if (!pathname || !pathname.startsWith('/api/')) return false
  if (READ_ONLY_API_ROUTES.has(pathname)) return false
  if (BILLING_RECOVERY_ROUTES.has(pathname)) return false
  if (AUTH_AND_ACCOUNT_ROUTES.has(pathname)) return false
  return true
}
