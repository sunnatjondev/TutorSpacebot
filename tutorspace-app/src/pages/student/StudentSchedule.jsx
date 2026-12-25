import { useMemo, useState } from 'react'
import { CalendarDays, CheckCircle, BookOpen } from 'lucide-react'
import { BottomNav } from '../../components/layout/BottomNav'
import { CustomDatePickerModal } from '../../components/ui/CustomDatePickerModal'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useTelegram } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { useStudentSchedule, useStudentAllSessions, useStudentHomework } from '../../hooks/api/useStudent'

function getDayDates(baseDate = new Date()) {
  const day = baseDate.getDay()
  const monday = new Date(baseDate)
  monday.setDate(baseDate.getDate() - ((day === 0 ? 7 : day) - 1))
  monday.setHours(0, 0, 0, 0)

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday)
    date.setDate(monday.getDate() + index)
    return date
  })
}

function statusStyle(status) {
  switch (status) {
    case 'attended':
      return { border: '2px solid rgba(74,222,128,0.4)', borderLeft: '4px solid #4ade80' }
    case 'ongoing':
      return { border: '2px solid rgba(74,222,128,0.3)', borderLeft: '4px solid #4ade80' }
    case 'upcoming':
      return { border: '2px solid rgba(108,99,255,0.3)', borderLeft: '4px solid #6C63FF' }
    default:
      return { border: '1px solid rgba(70,69,85,0.6)' }
  }
}

const DAY_KEYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']

export default function StudentSchedule() {
  const { user, haptic } = useTelegram()
  const { t } = useI18n()
  const [baseDate, setBaseDate] = useState(() => new Date())
  const today = new Date()
  const [selectedDay, setSelectedDay] = useState(() => {
    const d = new Date().getDay()
    return d === 0 ? 6 : d - 1
  })
  const [showDatePicker, setShowDatePicker] = useState(false)
  const days = getDayDates(baseDate)
  const weekStartKey = days[0].getTime()
  const { data: sessions, isError: sessionsError, error: sessionsErr, refetch: refetchSessions, isFetching: fetchingSessions } = useStudentSchedule(user?.id, weekStartKey)
  const { data: allSessions } = useStudentAllSessions(user?.id)
  const { data: homeworks, isError: hwError, error: hwErr, refetch: refetchHw, isFetching: fetchingHw } = useStudentHomework(user?.id)

  const allMarkedDates = useMemo(() => {
    const dates = new Set()
    ;(allSessions || []).forEach((s) => {
      if (s.scheduled_at) {
        const d = new Date(s.scheduled_at)
        dates.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
      }
    })
    return Array.from(dates)
  }, [allSessions])

  const weekSessionDates = useMemo(() => {
    const set = new Set()
    ;(sessions || []).forEach((s) => {
      if (s.scheduled_at) {
        set.add(new Date(s.scheduled_at).toDateString())
      }
    })
    return set
  }, [sessions])

  const selectedDate = days[selectedDay]
  const selectedDayKey = selectedDate?.toDateString()

  const pendingHomeworks = (homeworks || []).filter(h => h.status === 'pending' && h.homework?.due_at)

  const daySessions = (sessions || [])
    .filter((session) => new Date(session.scheduled_at).toDateString() === selectedDayKey)
    .map((session) => {
      const attended = session.attendance?.some((item) => item.present)
      
      const scheduledAt = new Date(session.scheduled_at)
      const durationMin = session.duration_min || 90
      const endsAt = new Date(scheduledAt.getTime() + durationMin * 60000)
      const now = new Date()

      let effectiveStatus = session.status || 'upcoming'
      if (effectiveStatus !== 'cancelled') {
        if (now >= endsAt) {
          effectiveStatus = 'done'
        } else if (now >= scheduledAt && now < endsAt) {
          effectiveStatus = 'ongoing'
        }
      }

      const hwDue = pendingHomeworks.some(h => {
        const dueDate = new Date(h.homework.due_at).toDateString()
        return dueDate === selectedDayKey && h.homework.group?.subject === session.group?.subject
      })

      return {
        id: session.id,
        subject: session.group?.name || session.group?.subject || '-',
        teacher: session.group?.teacher
          ? `${session.group.teacher.first_name} ${session.group.teacher.last_name || ''}`.trim()
          : '-',
        time: new Date(session.scheduled_at).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' }),
        duration: session.duration_min ? `${session.duration_min} min` : '-',
        status: attended ? 'attended' : effectiveStatus,
        hwDue,
      }
    })

  return (
    <div className="flex flex-col min-h-screen bg-surface-lowest">
      <div className="page-wrapper px-4 pt-6">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h1 className="m3-display-md">{t('studentSchedule.title')}</h1>
            <p className="text-on-surface-variant text-sm">{t('studentSchedule.subtitle')}</p>
          </div>
          <button
            onClick={() => {
              haptic?.medium()
              setShowDatePicker(true)
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[#8b5cf6]/25 dark:border-[#a855f7]/25 bg-surface-container active:scale-90 transition-transform shrink-0"
          >
            <CalendarDays size={18} className="text-on-surface-variant" />
          </button>
        </div>

        <div className="m3-card mb-5 flex items-center justify-between gap-1 p-3">
          {DAY_KEYS.map((dayKey, index) => {
            const date = days[index]
            const isToday = date.toDateString() === today.toDateString()
            const isSelected = index === selectedDay

            return (
              <button
                key={dayKey}
                onClick={() => {
                  setSelectedDay(index)
                  haptic?.selection()
                }}
                className={`flex flex-1 flex-col items-center gap-0.5 rounded-2xl px-0.5 py-2 transition-transform duration-200 active:scale-95 ${
                  isSelected ? 'bg-primary shadow-sm' : isToday ? 'bg-surface-high' : ''
                }`}
              >
                <span className={`text-[10px] font-bold tracking-wide ${isSelected ? 'text-on-primary' : 'text-on-surface-variant'}`}>
                  {t(`days.${dayKey}`)}
                </span>
                <span className={`text-sm font-black ${isSelected ? 'text-on-primary' : 'text-on-surface'}`}>
                  {date.getDate()}
                </span>
                {weekSessionDates.has(date.toDateString()) ? (
                  <span className={`h-1.5 w-1.5 rounded-full mt-0.5 ${isSelected ? 'bg-on-primary' : 'bg-primary shadow-glow-primary'}`} />
                ) : isToday && !isSelected ? (
                  <span className="mt-0.5 h-1 w-1 rounded-full bg-brand" />
                ) : (
                  <span className="h-1.5 w-1.5 mt-0.5" />
                )}
              </button>
            )
          })}
        </div>

        {(sessionsError || hwError) && (
          <QueryErrorState
            compact
            className="mb-4"
            error={sessionsErr || hwErr}
            retrying={fetchingSessions || fetchingHw}
            onRetry={() => {
              if (sessionsError) refetchSessions()
              if (hwError) refetchHw()
            }}
          />
        )}

        <div className="space-y-3">
          {daySessions.length > 0 ? (
            daySessions.map((lesson, index) => (
              <div
                key={lesson.id}
                className="stagger-item rounded-[24px] bg-surface-container p-4"
                style={{ ...statusStyle(lesson.status), animationDelay: `${index * 80}ms` }}
              >
                <div className="mb-1 flex items-start justify-between">
                  <h3 className={`flex-1 truncate pr-3 text-base font-bold ${lesson.status === 'attended' ? 'text-on-surface-variant line-through' : 'text-on-surface'}`}>
                    {lesson.subject}
                  </h3>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-bold text-on-surface">{lesson.time}</p>
                    <p className="text-xs text-on-surface-variant">{lesson.duration}</p>
                  </div>
                </div>
                <p className="mb-3 truncate text-xs text-on-surface-variant">
                  O'qituvchi: {lesson.teacher}
                </p>
                <div className="flex flex-wrap gap-2">
                  {lesson.status === 'upcoming' && (
                    <span className="flex items-center gap-1 rounded-full border border-brand/25 bg-brand/15 px-3 py-1 text-xs font-semibold text-primary">
                      <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
                      {t('common.upcoming')}
                    </span>
                  )}
                  {lesson.status === 'ongoing' && (
                    <span className="flex items-center gap-1 rounded-full border border-paid-green/20 bg-paid-green/10 px-3 py-1 text-xs font-semibold text-paid-green">
                      <span className="h-1.5 w-1.5 rounded-full bg-paid-green" />
                      {t('common.inProgress')}
                    </span>
                  )}
                  {lesson.status === 'attended' && (
                    <span className="flex items-center gap-1 rounded-full border border-paid-green/20 bg-paid-green/10 px-3 py-1 text-xs font-semibold text-paid-green">
                      <CheckCircle size={12} /> {t('common.attended')}
                    </span>
                  )}
                  {lesson.hwDue && (
                    <span className="flex items-center gap-1 rounded-full border border-partial-orange/20 bg-partial-orange/10 px-3 py-1 text-xs font-semibold text-partial-orange">
                      <BookOpen size={12} /> {t('studentSchedule.hwDue')}
                    </span>
                  )}
                </div>
              </div>
            ))
          ) : (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-on-surface-variant">
              <CalendarDays size={44} className="opacity-25" />
              <p className="text-sm font-medium">{t('studentSchedule.noClasses')}</p>
            </div>
          )}
        </div>
      </div>
      <BottomNav role="student" />

      <CustomDatePickerModal
        isOpen={showDatePicker}
        onClose={() => setShowDatePicker(false)}
        selectedDate={baseDate}
        markedDates={allMarkedDates}
        haptic={haptic}
        t={t}
        onSelectDate={(selected) => {
          setBaseDate(selected)
          const day = selected.getDay()
          setSelectedDay(day === 0 ? 6 : day - 1)
        }}
      />
    </div>
  )
}
