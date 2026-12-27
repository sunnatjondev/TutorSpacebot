import { getZonedParts } from './time.js'

/** Quiet hours are 21:00 inclusive through 09:00 exclusive in Asia/Tashkent. */
export function isQuietHours(now = new Date(), timeZone) {
  const { hour } = getZonedParts(now, timeZone)
  return hour >= 21 || hour < 9
}

export function shouldSkipNonCriticalNotification(now = new Date(), timeZone) {
  return isQuietHours(now, timeZone)
}
