/**
 * UZS currency formatter for TutorSpace
 * Format: "120 000 so'm"
 */

function currencySuffix(lang) {
  if (lang === 'ru') return 'сум'
  if (lang === 'uz') return "so'm"
  return 'UZS'
}

function toFiniteNumber(amount) {
  if (amount === null || amount === undefined || amount === '') return 0
  const n = typeof amount === 'number' ? amount : Number(amount)
  return Number.isFinite(n) ? n : 0
}

/**
 * Format a number as UZS (Uzbek Som)
 * @param {number} amount - amount in so'm
 * @param {boolean} compact - use compact format (120K so'm)
 * @param {string} [lang] - 'uz' | 'ru'
 */
export function formatUZS(amount, compact = false, lang) {
  const suffix = currencySuffix(lang)
  const value = toFiniteNumber(amount)
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''

  if (compact && abs >= 1_000_000) {
    const million = lang === 'ru' ? 'млн' : 'mln'
    return `${sign}${(abs / 1_000_000).toFixed(1).replace('.0', '')} ${million} ${suffix}`
  }
  if (compact && abs >= 1_000) {
    const thousand = lang === 'ru' ? 'тыс' : 'K'
    return `${sign}${(abs / 1_000).toFixed(0)}${lang === 'ru' ? ` ${thousand}` : thousand} ${suffix}`
  }

  const formatted = abs
    .toFixed(0)
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

  return `${sign}${formatted} ${suffix}`
}

/**
 * Format for input placeholder (just the number, no suffix)
 */
export function formatUZSNumber(amount) {
  return Math.abs(toFiniteNumber(amount))
    .toFixed(0)
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

/**
 * Format a raw string/number as space-separated digits (e.g. 200000 -> "200 000")
 */
export function formatNumberWithSpaces(val) {
  if (val === null || val === undefined || val === '') return ''
  const clean = String(val).replace(/\D/g, '')
  if (!clean) return ''
  return clean.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

/**
 * Parse a space-separated string back to numeric string (e.g. "200 000" -> "200000")
 */
export function parseFormattedNumber(val) {
  if (!val) return ''
  return String(val).replace(/\D/g, '')
}

// Common presets (in UZS)
export const UZS = {
  sessionFee: 120_000,
  monthlyRate: 200_000,
  teacherMonthly: 3_240_000,
  outstanding: 450_000,
  debt: -145_000,
  balance: 240_000,
}
