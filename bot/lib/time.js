import { config } from '../config.js'

const WEEKDAY_MAP = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
}

export function getTimeZone() {
  return config.TIME_ZONE || 'Asia/Tashkent'
}

export function getZonedParts(date = new Date(), timeZone = getTimeZone()) {
  const d = date instanceof Date ? date : new Date(date)
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  })

  const parts = {}
  for (const part of formatter.formatToParts(d)) {
    if (part.type !== 'literal') parts[part.type] = part.value
  }

  const year = Number(parts.year)
  const month = Number(parts.month)
  const day = Number(parts.day)
  const hour = Number(parts.hour) % 24
  const minute = Number(parts.minute)
  const second = Number(parts.second)
  const dayOfWeek = WEEKDAY_MAP[parts.weekday] ?? d.getUTCDay()
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

  return { year, month, day, hour, minute, second, dayOfWeek, dateKey }
}

export function getDaysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function clampBillingDay(billingDay, year, month) {
  const raw = Math.trunc(Number(billingDay) || 1)
  const clamped = Math.min(Math.max(raw, 1), 31)
  return Math.min(clamped, getDaysInMonth(year, month))
}

function getTimeZoneOffsetMs(utcMs, timeZone) {
  const parts = getZonedParts(new Date(utcMs), timeZone)
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  return asUtc - utcMs
}

export function zonedDateTimeToUtc(year, month, day, hour = 0, minute = 0, second = 0, ms = 0, timeZone = getTimeZone()) {
  const naiveUtc = Date.UTC(year, month - 1, day, hour, minute, second, ms)
  const offset1 = getTimeZoneOffsetMs(naiveUtc, timeZone)
  const guess = naiveUtc - offset1
  const offset2 = getTimeZoneOffsetMs(guess, timeZone)
  return new Date(naiveUtc - offset2)
}

export function addCalendarDays(year, month, day, offsetDays) {
  const d = new Date(Date.UTC(year, month - 1, day + offsetDays))
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    dayOfWeek: d.getUTCDay(),
  }
}

export function getZonedDayBounds(date = new Date(), timeZone = getTimeZone()) {
  const parts = getZonedParts(date, timeZone)
  const start = zonedDateTimeToUtc(parts.year, parts.month, parts.day, 0, 0, 0, 0, timeZone)
  const next = addCalendarDays(parts.year, parts.month, parts.day, 1)
  const endExclusive = zonedDateTimeToUtc(next.year, next.month, next.day, 0, 0, 0, 0, timeZone)
  const end = new Date(endExclusive.getTime() - 1)
  return {
    ...parts,
    start,
    end,
    endExclusive,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    endExclusiveIso: endExclusive.toISOString(),
  }
}

export function getZonedMonthBounds(year, month, timeZone = getTimeZone()) {
  const lastDay = getDaysInMonth(year, month)
  const start = zonedDateTimeToUtc(year, month, 1, 0, 0, 0, 0, timeZone)
  const end = zonedDateTimeToUtc(year, month, lastDay, 23, 59, 59, 999, timeZone)
  return {
    start,
    end,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    lastDay,
  }
}

export function getZonedPeriod(date = new Date(), timeZone = getTimeZone()) {
  const { month, year, day, hour } = getZonedParts(date, timeZone)
  return { month, year, day, hour }
}

export function formatZonedTime(date, locale = 'uz-UZ', timeZone = getTimeZone()) {
  return new Date(date).toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  })
}

export function formatZonedDate(date, locale = 'uz-UZ', timeZone = getTimeZone()) {
  return new Date(date).toLocaleDateString(locale, { timeZone })
}

export function formatZonedDateTime(date, locale = 'ru-RU', timeZone = getTimeZone()) {
  return new Date(date).toLocaleString(locale, { timeZone })
}
