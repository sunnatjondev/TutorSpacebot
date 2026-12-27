import { useState } from 'react'
import { Modal } from './Modal'
import { useI18n } from '../../i18n/index.jsx'
import { getZonedDateKey, getZonedParts, zonedDateTimeToUtc } from '../../utils/timezone'

export function CustomDatePickerModal({ isOpen, onClose, selectedDate, onSelectDate, haptic, markedDates = [] }) {
  const { t } = useI18n()
  const [currentMonth, setCurrentMonth] = useState(() => getZonedParts(selectedDate || new Date()))

  const year = currentMonth.year
  const month = currentMonth.month - 1
  const displayMonth = t(`modal.months.${month}`)

  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const firstDayIndex = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7

  const handlePrevMonth = () => {
    haptic?.light()
    const next = month === 0 ? { year: year - 1, month: 12 } : { year, month }
    setCurrentMonth({ ...currentMonth, year: next.year, month: next.month, day: 1 })
  }

  const handleNextMonth = () => {
    haptic?.light()
    const next = month === 11 ? { year: year + 1, month: 1 } : { year, month: month + 2 }
    setCurrentMonth({ ...currentMonth, year: next.year, month: next.month, day: 1 })
  }

  const days = []
  for (let index = 0; index < firstDayIndex; index += 1) {
    days.push(null)
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    days.push({ year, month: month + 1, day, dateKey: `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}` })
  }

  const selectedKey = selectedDate ? getZonedDateKey(selectedDate) : ''
  const todayKey = getZonedDateKey(new Date())

  const weekdayLabels = [
    t('days.MON'),
    t('days.TUE'),
    t('days.WED'),
    t('days.THU'),
    t('days.FRI'),
    t('days.SAT'),
    t('days.SUN'),
  ]

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('modal.pickDate')}>
      <div className="space-y-4 text-on-surface">
        <div className="flex items-center justify-between px-1">
          <button
            onClick={handlePrevMonth}
            className="w-9 h-9 rounded-full bg-surface-container flex items-center justify-center font-bold text-lg active:scale-90 transition-transform text-on-surface"
          >
            &lt;
          </button>
          <span className="font-extrabold text-base text-on-surface">{displayMonth} {year}</span>
          <button
            onClick={handleNextMonth}
            className="w-9 h-9 rounded-full bg-surface-container flex items-center justify-center font-bold text-lg active:scale-90 transition-transform text-on-surface"
          >
            &gt;
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center">
          {weekdayLabels.map((label) => (
            <span key={label} className="text-[11px] font-bold text-on-surface-variant py-1">
              {label}
            </span>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {days.map((dateObj, index) => {
            if (!dateObj) {
              return <div key={`empty-${index}`} />
            }

            const isSelected = dateObj.dateKey === selectedKey
            const isToday = dateObj.dateKey === todayKey
            const hasLesson = markedDates.some((d) => {
              if (typeof d === 'string') return d === dateObj.dateKey || d.startsWith(dateObj.dateKey)
              return getZonedDateKey(d) === dateObj.dateKey
            })

            return (
              <button
                key={`day-${index}`}
                onClick={() => {
                  haptic?.selection()
                  onSelectDate(zonedDateTimeToUtc(dateObj.year, dateObj.month, dateObj.day))
                  onClose()
                }}
                className={`h-10 w-full rounded-xl text-sm font-semibold flex flex-col items-center justify-center relative transition-colors duration-150 ${
                  isSelected
                    ? 'bg-brand text-on-primary shadow-glow-sm font-bold'
                    : isToday
                      ? 'bg-surface-high border border-brand/50 text-primary font-bold'
                      : 'text-on-surface hover:bg-surface-high active:scale-90'
                }`}
              >
                <span>{dateObj.day}</span>
                {hasLesson && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full absolute bottom-1 ${
                      isSelected ? 'bg-on-primary' : 'bg-primary shadow-glow-primary'
                    }`}
                  />
                )}
              </button>
            )
          })}
        </div>
      </div>
    </Modal>
  )
}
