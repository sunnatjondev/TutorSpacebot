import { getZonedDateKey, getZonedDayDates } from '../../../utils/timezone.js'

export function getDayDates(baseDate = new Date()) {
  return getZonedDayDates(baseDate)
}

export function getLocalDateKey(date) {
  return getZonedDateKey(date)
}

export function displayStudentName(name, fallback) {
  if (!name || name.trim() === '' || name.trim() === '—' || name.trim() === '-') {
    return fallback
  }
  return name
}
