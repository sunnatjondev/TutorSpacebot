/** Asia/Tashkent date helpers for schedule and attendance views. */

export const APP_TIME_ZONE = 'Asia/Tashkent'

const WEEKDAY_MAP = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
}

/**
 * @param {Date | string | number} [date]
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number, second: number, dayOfWeek: number, dateKey: string }}
 */
export function getZonedParts(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIME_ZONE,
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

function getTimeZoneOffsetMs(utcMs) {
  const parts = getZonedParts(new Date(utcMs))
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  return asUtc - utcMs
}

/**
 * Convert a Tashkent wall-clock datetime to a UTC Date.
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @param {number} [hour]
 * @param {number} [minute]
 * @param {number} [second]
 * @param {number} [ms]
 */
export function zonedDateTimeToUtc(year, month, day, hour = 0, minute = 0, second = 0, ms = 0) {
  const naiveUtc = Date.UTC(year, month - 1, day, hour, minute, second, ms)
  const offset1 = getTimeZoneOffsetMs(naiveUtc)
  const guess = naiveUtc - offset1
  const offset2 = getTimeZoneOffsetMs(guess)
  return new Date(naiveUtc - offset2)
}

/** @param {Date | string | number} [date] */
export function getZonedDateKey(date = new Date()) {
  if (!date) return ''
  return getZonedParts(date).dateKey
}

export function getZonedNowParts() {
  return getZonedParts(new Date())
}

/**
 * Monday-based week dates in Asia/Tashkent for the week containing `baseDate`.
 * Returned Date objects are UTC instants for local midnight of each Tashkent day.
 * @param {Date | string | number} [baseDate]
 */
export function getZonedDayDates(baseDate = new Date()) {
  const parts = getZonedParts(baseDate)
  const mondayOffset = parts.dayOfWeek === 0 ? -6 : 1 - parts.dayOfWeek
  const mondayCivil = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + mondayOffset))

  return Array.from({ length: 7 }, (_, index) => {
    const civil = new Date(Date.UTC(
      mondayCivil.getUTCFullYear(),
      mondayCivil.getUTCMonth(),
      mondayCivil.getUTCDate() + index,
    ))
    return zonedDateTimeToUtc(
      civil.getUTCFullYear(),
      civil.getUTCMonth() + 1,
      civil.getUTCDate(),
      0,
      0,
      0,
      0,
    )
  })
}

/** Monday 00:00 Asia/Tashkent for the week containing `baseDate`, as epoch ms. */
export function getZonedWeekStartKey(baseDate = new Date()) {
  return getZonedDayDates(baseDate)[0].getTime()
}

/**
 * Build a UTC Date from a Tashkent calendar date plus hour/minute.
 * @param {Date | string | number} date
 * @param {number} hour
 * @param {number} minute
 */
export function zonedWallTimeToUtc(date, hour, minute) {
  const parts = getZonedParts(date)
  const safeHour = Number.isFinite(hour) ? hour : 0
  const safeMinute = Number.isFinite(minute) ? minute : 0
  return zonedDateTimeToUtc(parts.year, parts.month, parts.day, safeHour, safeMinute, 0, 0)
}

/** End of the Tashkent calendar day as a UTC Date. */
export function getZonedDayEnd(date) {
  const parts = getZonedParts(date)
  return zonedDateTimeToUtc(parts.year, parts.month, parts.day, 23, 59, 59, 999)
}

const MONTHS = {
  uz: {
    short: ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'],
    long: ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr'],
  },
  ru: {
    short: ['янв.', 'фев.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сен.', 'окт.', 'ноя.', 'дек.'],
    long: ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'],
  },
}

const WEEKDAYS = {
  uz: {
    short: ['Yak', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'],
    long: ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'],
  },
  ru: {
    short: ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'],
    long: ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'],
  },
}

function resolveLang(lang) {
  return lang === 'ru' ? 'ru' : 'uz'
}

/**
 * Localized month label that does not depend on ICU locale data.
 * @param {number} month 1-12
 * @param {string} [lang]
 * @param {'short' | 'long'} [style]
 */
export function getZonedMonthLabel(month, lang = 'uz', style = 'short') {
  const idx = Number(month) - 1
  const table = MONTHS[resolveLang(lang)][style === 'long' ? 'long' : 'short']
  return table[idx] || String(month)
}

/**
 * @param {Date | string | number} value
 * @param {string} [lang]
 * @param {Intl.DateTimeFormatOptions} [options]
 */
export function formatZonedDate(value, lang = 'uz', options = { day: 'numeric', month: 'short' }) {
  if (!value) return ''
  const parts = getZonedParts(value)
  const locale = resolveLang(lang)
  const chunks = []

  if (options.weekday) {
    const weekdayStyle = options.weekday === 'long' ? 'long' : 'short'
    chunks.push(WEEKDAYS[locale][weekdayStyle][parts.dayOfWeek])
  }

  const dateChunks = []
  if (options.day) {
    dateChunks.push(options.day === '2-digit' ? String(parts.day).padStart(2, '0') : String(parts.day))
  }
  if (options.month) {
    if (options.month === '2-digit' || options.month === 'numeric') {
      dateChunks.push(options.month === '2-digit' ? String(parts.month).padStart(2, '0') : String(parts.month))
    } else {
      dateChunks.push(getZonedMonthLabel(parts.month, locale, options.month === 'long' ? 'long' : 'short'))
    }
  }
  if (options.year) {
    dateChunks.push(String(parts.year))
  }

  if (dateChunks.length) {
    const numericDate = options.day === '2-digit' && (options.month === '2-digit' || options.month === 'numeric')
    chunks.push(numericDate ? dateChunks.join('.') : dateChunks.join(' '))
  }

  return chunks.join(chunks.length > 1 && options.weekday ? ', ' : ' ')
}

/**
 * @param {Date | string | number} value
 * @param {string} [_lang]
 */
export function formatZonedTime(value) {
  if (!value) return ''
  const parts = getZonedParts(value)
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`
}

/** Monday=0 … Sunday=6 index for a Tashkent date. */
export function getZonedWeekdayIndex(date = new Date()) {
  const day = getZonedParts(date).dayOfWeek
  return day === 0 ? 6 : day - 1
}

/** Parse a clock field, keeping midnight `00` instead of falling back. */
export function parseClockPart(value, fallback = 0) {
  const parsed = Number.parseInt(String(value ?? ''), 10)
  return Number.isFinite(parsed) ? parsed : fallback
}

/** True when the student had already joined by the Tashkent session day. */
export function hasJoinedBySessionDate(joinedAt, sessionDate) {
  if (!joinedAt || !sessionDate) return true
  return new Date(joinedAt).getTime() <= getZonedDayEnd(sessionDate).getTime()
}
