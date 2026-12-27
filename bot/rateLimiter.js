const WINDOW_MS = 60_000
const MAX_BUCKETS = 10_000

const DEFAULT_USER_LIMIT = 100
const DEFAULT_IP_LIMIT = 120

const ROUTE_LIMITS = {
  '/api/teacher/export': 10,
  '/api/teacher/remind-debtors': 5,
  '/api/teacher/remind-student': 20,
  '/api/teacher/payments/generate': 10,
  '/api/billing/create-order': 10,
  '/api/billing/submit-payment': 10,
  '/api/auth/invite/join': 15,
  '/api/auth/teacher-invite/join': 15,
  '/api/auth/student-claim/join': 15,
  '/api/parent/invites/create': 15,
  '/api/user/delete': 5,
}

const buckets = new Map()

const cleanupTimer = setInterval(() => {
  const now = Date.now()
  for (const [key, entry] of buckets) {
    if (now - entry.windowStart > WINDOW_MS) {
      buckets.delete(key)
    }
  }
}, 5 * WINDOW_MS)
cleanupTimer.unref?.()

function consumeBucket(key, limit, now = Date.now()) {
  let entry = buckets.get(key)
  if (!entry || now - entry.windowStart > WINDOW_MS) {
    if (!entry && buckets.size >= MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value
      if (oldestKey !== undefined) buckets.delete(oldestKey)
    }
    entry = { count: 1, windowStart: now }
  } else {
    entry.count += 1
  }
  buckets.set(key, entry)
  return entry.count <= limit
}

export function checkIpRateLimit(ipAddress, now = Date.now()) {
  const safeIp = String(ipAddress || 'unknown').slice(0, 64)
  return consumeBucket(`ip:${safeIp}`, DEFAULT_IP_LIMIT, now)
}

export function checkRateLimit(telegramId, route = null, now = Date.now()) {
  const userKey = `user:${String(telegramId)}`
  if (!consumeBucket(userKey, DEFAULT_USER_LIMIT, now)) {
    return false
  }
  if (route && ROUTE_LIMITS[route] != null) {
    const routeKey = `route:${route}:${String(telegramId)}`
    return consumeBucket(routeKey, ROUTE_LIMITS[route], now)
  }
  return true
}

export function resetRateLimits() {
  buckets.clear()
}
