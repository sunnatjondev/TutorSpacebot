import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarDays, CheckCircle, Play, Plus, Square, Trash2, Users } from 'lucide-react'
import { BottomNav } from '../../components/layout/BottomNav'
import { Modal } from '../../components/ui/Modal'
import { CustomDatePickerModal } from '../../components/ui/CustomDatePickerModal'
import { useTelegram } from '../../hooks/useTelegram'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useI18n } from '../../i18n/index.jsx'
import { useCreateSession, useDeleteSession, useTeacherGroups, useTeacherSchedule, useTeacherAllSessions, useUpdateSession } from '../../hooks/api/useTeacher'
import {
  formatZonedDate,
  formatZonedTime,
  getZonedDateKey,
  getZonedDayDates,
  getZonedParts,
  getZonedWeekdayIndex,
  parseClockPart,
  zonedWallTimeToUtc,
} from '../../utils/timezone'
import { subscriptionErrorMessage } from '../../utils/subscriptionErrors'

function getDayDates(baseDate = new Date()) {
  return getZonedDayDates(baseDate)
}

function CreateLessonModal({ groups, initialDate, onClose, onCreated, haptic, t, weekStartKey, markedDates = [], existingSessions = [] }) {
  const navigate = useNavigate()
  const { user } = useTelegram()
  const { lang } = useI18n()
  const [selectedGroupId, setSelectedGroupId] = useState(groups[0]?.id || '')
  const [lessonDate, setLessonDate] = useState(() => new Date(initialDate || new Date()))
  const [lessonHour, setLessonHour] = useState('09')
  const [lessonMinute, setLessonMinute] = useState('00')
  const [showLessonCalendar, setShowLessonCalendar] = useState(false)
  const [durationMin, setDurationMin] = useState('90')
  const [repeat, setRepeat] = useState('none')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      setLessonDate(new Date(initialDate || new Date()))
    })

    return () => window.cancelAnimationFrame(frameId)
  }, [initialDate])

  const formatDisplayDate = (date) => {
    if (!date) return ''
    return formatZonedDate(date, lang, { day: '2-digit', month: '2-digit', year: 'numeric' })
  }

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      if (!groups.length) {
        setSelectedGroupId('')
        return
      }

      setSelectedGroupId((currentValue) => {
        if (currentValue && groups.some((group) => group.id === currentValue)) return currentValue
        return groups[0].id
      })
    })

    return () => window.cancelAnimationFrame(frameId)
  }, [groups])

  const createSessionMutation = useCreateSession()

  const isCreating = useRef(false)
  const createdKeys = useRef(new Set())

  const handleCreate = async () => {
    if (isCreating.current) return
    if (!selectedGroupId || !lessonDate) {
      setError(t('teacherSchedule.fillRequired'))
      haptic?.warning?.()
      return
    }

    isCreating.current = true
    setLoading(true)
    setError(null)
    haptic?.medium()

    const parsedDuration = Number.parseInt(durationMin, 10)
    const duration = Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : 90

    const hour = parseClockPart(lessonHour, 9)
    const minute = parseClockPart(lessonMinute, 0)
    const datesToCreate = []
    const baseDate = zonedWallTimeToUtc(lessonDate, hour, minute)

    if (repeat === 'none') {
      datesToCreate.push(baseDate)
    } else {
      const weekDays = getZonedDayDates(baseDate)
      const targetDays = repeat === 'odd' ? [0, 2, 4] : [1, 3, 5]

      for (let week = 0; week < 4; week++) {
        for (const offset of targetDays) {
          const dayDate = new Date(weekDays[offset].getTime() + week * 7 * 24 * 60 * 60 * 1000)
          datesToCreate.push(zonedWallTimeToUtc(dayDate, hour, minute))
        }
      }
    }

    let allSuccess = true
    for (const date of datesToCreate) {
      const key = `${selectedGroupId}:${date.toISOString()}`
      const alreadyCreated = createdKeys.current.has(key) || existingSessions.some((session) => (
        session.group_id === selectedGroupId
        && new Date(session.scheduled_at).getTime() === date.getTime()
      ))
      if (alreadyCreated) continue
      try {
        await createSessionMutation.mutateAsync({
          groupId: selectedGroupId,
          scheduledAt: date.toISOString(),
          durationMin: duration,
          telegramId: user?.id,
          weekStart: weekStartKey,
        })
        createdKeys.current.add(key)
      } catch (err) {
        allSuccess = false
        setError(subscriptionErrorMessage(err, t) || t('teacherSchedule.createError'))
      }
    }

    setLoading(false)
    isCreating.current = false

    if (allSuccess) {
      haptic?.success?.()
      createdKeys.current.clear()
      await onCreated()
      onClose()
      return
    }

    haptic?.warning?.()
    await onCreated()
  }

  if (!groups.length) {
    return (
      <div className="space-y-4">
        <div className="rounded-[24px] border border-outline-variant bg-level-1 px-4 py-5">
          <p className="text-sm font-semibold text-on-surface">{t('teacherSchedule.createGroupFirst')}</p>
          <p className="mt-2 text-sm text-on-surface-variant">{t('teacherSchedule.noGroups')}</p>
        </div>
        <button
          className="m3-btn-filled"
          onClick={() => {
            haptic?.light?.()
            onClose()
            navigate('/teacher/groups')
          }}
        >
          {t('teacherGroups.createGroup')}
        </button>
      </div>
    )
  }

  return (
    <>
      <div className="space-y-4">
        <div>
          <label className="mb-2 block text-sm font-semibold text-on-surface-variant">
            {t('teacherSchedule.selectGroup')}
          </label>
          <div className="flex flex-wrap gap-2">
            {groups.map((group) => {
              const active = group.id === selectedGroupId

              return (
                <button
                  key={group.id}
                  onClick={() => {
                    setSelectedGroupId(group.id)
                    haptic?.selection?.()
                  }}
                  className={`rounded-[16px] border px-4 py-3 text-left transition-colors duration-200 ${
                    active
                      ? 'border-brand bg-brand/15 text-on-surface'
                      : 'border-outline-variant bg-level-1 text-on-surface-variant'
                  }`}
                >
                  <div className="font-semibold">{group.name}</div>
                  <div className="mt-1 text-xs">{group.subject || '-'}</div>
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <label className="mb-2 block text-sm font-semibold text-on-surface-variant">
            {t('teacherSchedule.lessonDate')}
          </label>
          <button
            type="button"
            onClick={() => {
              haptic?.light()
              setShowLessonCalendar(true)
            }}
            className="m3-input w-full text-left flex items-center justify-between"
          >
            <span className="text-on-surface">
              {formatDisplayDate(lessonDate)}, {lessonHour}:{lessonMinute}
            </span>
            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-on-surface-variant" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </button>
          <div className="flex items-center gap-3 mt-3">
            <span className="text-sm text-on-surface-variant">{t('teacherSchedule.time')}</span>
            <div className="flex items-center gap-2 bg-surface-container border border-outline-variant/40 dark:border-white/15 rounded-xl px-3 py-1.5 shadow-sm">
              <input
                type="number"
                min="0"
                max="23"
                value={lessonHour}
                onChange={(event) => {
                  const val = parseInt(event.target.value, 10);
                  setLessonHour(isNaN(val) ? '00' : String(val % 100).padStart(2, '0'));
                }}
                className="w-10 text-center bg-transparent text-on-surface text-sm font-bold outline-none"
              />
              <span className="text-on-surface-variant font-bold">:</span>
              <input
                type="number"
                min="0"
                max="59"
                value={lessonMinute}
                onChange={(event) => {
                  const val = parseInt(event.target.value, 10);
                  setLessonMinute(isNaN(val) ? '00' : String(val % 100).padStart(2, '0'));
                }}
                className="w-10 text-center bg-transparent text-on-surface text-sm font-bold outline-none"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="mb-2 block text-sm font-semibold text-on-surface-variant">{t('teacherSchedule.repeat')}</label>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => { setRepeat('none'); haptic?.selection() }} className={`px-4 py-2.5 text-xs font-semibold rounded-[12px] border ${repeat === 'none' ? 'bg-brand/20 border-brand text-primary' : 'bg-surface-high border-outline-variant text-on-surface-variant'}`}>{t('teacherSchedule.repeatNone')}</button>
            <button onClick={() => { setRepeat('odd'); haptic?.selection() }} className={`px-4 py-2.5 text-xs font-semibold rounded-[12px] border ${repeat === 'odd' ? 'bg-brand/20 border-brand text-primary' : 'bg-surface-high border-outline-variant text-on-surface-variant'}`}>{t('teacherSchedule.repeatOdd')}</button>
            <button onClick={() => { setRepeat('even'); haptic?.selection() }} className={`px-4 py-2.5 text-xs font-semibold rounded-[12px] border ${repeat === 'even' ? 'bg-brand/20 border-brand text-primary' : 'bg-surface-high border-outline-variant text-on-surface-variant'}`}>{t('teacherSchedule.repeatEven')}</button>
          </div>
        </div>

        <div>
          <label className="mb-2 block text-sm font-semibold text-on-surface-variant">
            {t('teacherSchedule.duration')}
          </label>
          <input
            type="number"
            min="15"
            step="5"
            className="m3-input"
            value={durationMin}
            onChange={(event) => setDurationMin(event.target.value)}
            placeholder="90"
          />
        </div>

        {error && (
          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3">
            <p className="text-sm text-red-300">{error}</p>
          </div>
        )}

        <button className="m3-btn-filled w-full py-3.5 flex items-center justify-center gap-2 mt-2 font-bold" onClick={handleCreate} disabled={loading}>
          {loading ? t('teacherSchedule.creating') : t('teacherSchedule.create')}
        </button>
      </div>

      <CustomDatePickerModal
        isOpen={showLessonCalendar}
        onClose={() => setShowLessonCalendar(false)}
        selectedDate={lessonDate}
        markedDates={markedDates}
        onSelectDate={(date) => {
          setLessonDate(date)
          setShowLessonCalendar(false)
        }}
        haptic={haptic}
        t={t}
      />
    </>
  )
}

export default function TeacherSchedule() {
  const { user, haptic, showConfirm } = useTelegram()
  const { t, lang } = useI18n()
  const [baseDate, setBaseDate] = useState(() => new Date())
  const today = new Date()
  const [selectedDay, setSelectedDay] = useState(() => getZonedWeekdayIndex(new Date()))
  const [showCreate, setShowCreate] = useState(false)
  const [showDatePicker, setShowDatePicker] = useState(false)
  const [processingSessionId, setProcessingSessionId] = useState(null)
  const days = getDayDates(baseDate)
  const dayKeys = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
  const weekLabel = `${formatZonedDate(days[0], lang, { month: 'short', day: 'numeric' })} - ${formatZonedDate(days[6], lang, { month: 'short', day: 'numeric' })}`

  const weekStart = days[0]
  const weekStartKey = weekStart.getTime()
  const { data: sessions, isError: sessionsError, error: sessionsErr, refetch, isFetching: fetchingSessions } = useTeacherSchedule(user?.id, weekStartKey)
  const { data: allSessions } = useTeacherAllSessions(user?.id)
  const { data: groups, isError: groupsError, error: groupsErr, refetch: refetchGroups, isFetching: fetchingGroups } = useTeacherGroups(user?.id)

  const allMarkedDates = useMemo(() => {
    const dates = new Set()
    ;(allSessions || []).forEach((s) => {
      if (s.scheduled_at) {
        const d = new Date(s.scheduled_at)
        dates.add(getZonedDateKey(d))
      }
    })
    return Array.from(dates)
  }, [allSessions])

  const weekSessionDates = useMemo(() => {
    const set = new Set()
    ;(sessions || []).forEach((s) => {
      if (s.scheduled_at) {
        set.add(getZonedDateKey(s.scheduled_at))
      }
    })
    return set
  }, [sessions])

  const selectedDayKey = getZonedDateKey(days[selectedDay])
  const displaySessions = (sessions || []).filter(
    (session) => session.scheduled_at && getZonedDateKey(session.scheduled_at) === selectedDayKey
  )

  const formatTime = (iso) => formatZonedTime(iso, lang)

  const getStatusLabel = (status) => {
    if (status === 'done') return t('common.done')
    if (status === 'ongoing') return t('common.inProgress')
    if (status === 'pending_review') return t('common.pendingReview')
    return t('common.upcoming')
  }

  const updateSessionMutation = useUpdateSession()
  const deleteSessionMutation = useDeleteSession()

  const handleStartLesson = async (sessionId) => {
    setProcessingSessionId(sessionId)
    haptic?.medium()

    try {
      await updateSessionMutation.mutateAsync({ 
        sessionId, 
        status: 'ongoing',
        telegramId: user?.id,
        weekStart: weekStartKey
      })
      haptic?.success?.()
      refetch()
    } catch {
      haptic?.error?.()
    } finally {
      setProcessingSessionId(null)
    }
  }

  const handleFinishLesson = async (sessionId) => {
    setProcessingSessionId(sessionId)
    haptic?.medium()

    try {
      await updateSessionMutation.mutateAsync({ 
        sessionId, 
        status: 'done',
        telegramId: user?.id,
        weekStart: weekStartKey
      })
      haptic?.success?.()
      refetch()
    } catch {
      haptic?.error?.()
    } finally {
      setProcessingSessionId(null)
    }
  }

  const handleDeleteLesson = async (sessionId) => {
    haptic?.heavy?.()
    const confirmed = await showConfirm(t('teacherSchedule.deleteConfirm'))
    if (!confirmed) return

    setProcessingSessionId(sessionId)
    try {
      await deleteSessionMutation.mutateAsync({ 
        sessionId,
        telegramId: user?.id,
        weekStart: weekStartKey
      })
      haptic?.success?.()
      refetch()
    } catch {
      haptic?.error?.()
    } finally {
      setProcessingSessionId(null)
    }
  }

  return (
    <div className="flex flex-col min-h-screen bg-surface-lowest">
      <div className="page-wrapper px-4 pt-6">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h1 className="m3-display-md">{t('teacherSchedule.title')}</h1>
            <p className="text-sm text-on-surface-variant">{weekLabel}</p>
          </div>
          <button
            onClick={() => {
              haptic?.medium()
              setShowDatePicker(true)
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-outline-variant bg-surface-container active:scale-90 transition-transform shrink-0"
          >
            <CalendarDays size={18} className="text-on-surface-variant" />
          </button>
        </div>

        <div className="m3-card mb-5 flex items-center justify-between gap-1 p-3">
          {dayKeys.map((dayKey, index) => {
            const date = days[index]
            const isToday = getZonedDateKey(date) === getZonedDateKey(today)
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
                  {getZonedParts(date).day}
                </span>
                {weekSessionDates.has(getZonedDateKey(date)) ? (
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

        {(sessionsError || groupsError) && (
          <QueryErrorState
            compact
            className="mb-4"
            error={sessionsErr || groupsErr}
            retrying={fetchingSessions || fetchingGroups}
            onRetry={() => {
              if (sessionsError) refetch()
              if (groupsError) refetchGroups()
            }}
          />
        )}

        <div className="space-y-3">
          {displaySessions.length > 0 ? (
            displaySessions.map((lesson, index) => {
              const time = formatTime(lesson.scheduled_at)
              const name = lesson.group?.name || '-'
              const subject = lesson.group?.subject || '-'
              const studentCount = lesson.group?.group_members?.[0]?.count ?? 0
              const duration = lesson.duration_min ? `${lesson.duration_min} ${t('teacherSchedule.minutes')}` : ''
              
              const scheduledAt = new Date(lesson.scheduled_at)
              const durationMin = lesson.duration_min || 90
              const endsAt = new Date(scheduledAt.getTime() + durationMin * 60000)
              const now = new Date()

              let effectiveStatus = lesson.status
              if (effectiveStatus !== 'cancelled' && effectiveStatus !== 'pending_review') {
                if (now >= endsAt) {
                  effectiveStatus = 'done'
                } else if (now >= scheduledAt && now < endsAt) {
                  effectiveStatus = 'ongoing'
                }
              }

              const isDone = effectiveStatus === 'done'
              const isInProgress = effectiveStatus === 'ongoing'
              const isPendingReview = effectiveStatus === 'pending_review'
              const isProcessing = processingSessionId === lesson.id

              const colorsMap = {
                purple: '#a855f7',
                blue: '#3b82f6',
                green: '#22c55e',
                orange: '#f97316',
                rose: '#f43f5e',
                teal: '#14b8a6',
              }
              const groupColor = colorsMap[lesson.group?.color] || '#a855f7'

              return (
                <div key={lesson.id} className="stagger-item flex gap-3" style={{ animationDelay: `${index * 80}ms` }}>
                  <div className="w-14 flex-shrink-0 pt-3">
                    <p className="text-xs font-semibold text-on-surface-variant">{time}</p>
                  </div>
                  <div
                    className={`flex-1 rounded-[24px] border p-4 transition-colors duration-200 ${
                      isDone
                        ? 'border-outline-variant bg-surface-container'
                        : isInProgress
                          ? 'card-in-progress border-paid-green/30 bg-surface-container'
                          : 'border-brand/30 bg-surface-container'
                    }`}
                    style={{
                      borderLeft: `5px solid ${groupColor}`,
                      boxShadow: isDone
                        ? undefined
                        : isInProgress
                          ? '0 0 0 1px rgba(74,222,128,0.18)'
                          : '0 0 0 1px rgba(108,99,255,0.2)'
                    }}
                  >
                    <div className="mb-2 flex items-start justify-between">
                      <span
                        className={`max-w-[150px] truncate rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide ${
                          isDone
                            ? 'bg-surface-high text-on-surface-variant'
                            : isInProgress
                              ? 'bg-paid-green/15 text-paid-green'
                              : 'bg-brand/20 text-primary'
                        }`}
                      >
                        {subject}
                      </span>
                      {isDone ? (
                        <CheckCircle size={16} className="shrink-0 text-paid-green" />
                      ) : (
                        <span className="flex shrink-0 items-center gap-1 text-[10px] text-on-surface-variant">
                          <span className={`h-1.5 w-1.5 rounded-full ${isInProgress ? 'bg-paid-green animate-ping' : 'bg-primary'} ${isInProgress ? '' : 'animate-pulse'}`} />
                          {getStatusLabel(effectiveStatus)}
                        </span>
                      )}
                    </div>
                    <h3 className="mb-2 truncate text-base font-bold text-on-surface">{name}</h3>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs text-on-surface-variant">
                        <Users size={12} /> {studentCount} {t('teacherSchedule.students')} {duration ? ` - ${duration}` : ''}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleDeleteLesson(lesson.id)}
                          disabled={isProcessing}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-red-500/30 bg-red-500/10 text-red-300 active:scale-90 transition-transform disabled:opacity-50"
                        >
                          <Trash2 size={14} />
                        </button>
                        {!isDone && (
                          <button
                            onClick={() => ((isInProgress || isPendingReview) ? handleFinishLesson(lesson.id) : handleStartLesson(lesson.id))}
                            disabled={isProcessing}
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full active:scale-90 transition-transform disabled:opacity-50 ${
                              isInProgress || isPendingReview ? 'bg-paid-green text-white' : 'bg-primary text-on-primary'
                            }`}
                            title={isPendingReview ? t('common.confirmLessonDone') : (isInProgress ? t('teacherSchedule.finishLesson') : t('teacherSchedule.startLesson'))}
                          >
                            {isProcessing ? (
                              <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                            ) : isInProgress || isPendingReview ? (
                              <Square size={13} className="fill-white text-white" />
                            ) : (
                              <Play size={14} className="fill-white text-white" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                    {!isDone && (
                      <div className="mt-3 text-[11px] font-medium text-on-surface-variant flex items-center gap-1.5">
                        {isPendingReview ? (
                          <span className="text-amber-600 dark:text-amber-300 font-bold">{t('common.pendingReview')}</span>
                        ) : isInProgress ? (
                          <>
                            <span className="flex h-2 w-2 relative">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-paid-green opacity-75"></span>
                              <span className="relative inline-flex rounded-full h-2 w-2 bg-paid-green"></span>
                            </span>
                            <span className="text-paid-green font-bold animate-pulse">{t('teacherSchedule.lessonInProgress')}</span>
                          </>
                        ) : (
                          <span>{t('teacherSchedule.startHint')}</span>
                        )}
                      </div>
                    )}
                    {isDone && (
                      <div className="mt-3 text-[11px] font-medium text-paid-green flex items-center gap-1">
                        <span>{t('teacherSchedule.lessonFinished')}</span>
                      </div>
                    )}
                  </div>
                </div>
              )
            })
          ) : (
            <div className="py-10 text-center text-on-surface-variant">
              <CalendarDays size={32} className="mx-auto mb-3 opacity-40" />
              <p className="text-sm">{t('teacherSchedule.noLessons')}</p>
            </div>
          )}
        </div>
      </div>

      <button
        className="fixed bottom-[96px] right-4 h-16 w-16 flex items-center justify-center rounded-[24px] bg-primary text-on-primary shadow-m3-elevation-3 transition-[transform,background-color,color,border-color,opacity] duration-300 active:scale-90 z-40"
        onClick={() => {
          haptic?.medium()
          setShowCreate(true)
        }}
      >
        <Plus size={28} />
      </button>

      <Modal isOpen={showCreate} onClose={() => setShowCreate(false)} title={t('teacherSchedule.createTitle')}>
        <CreateLessonModal
          groups={groups || []}
          initialDate={days[selectedDay] || today}
          onClose={() => setShowCreate(false)}
          onCreated={refetch}
          haptic={haptic}
          t={t}
          weekStartKey={weekStartKey}
          markedDates={allMarkedDates}
          existingSessions={allSessions || sessions || []}
        />
      </Modal>

      <BottomNav role="teacher" />

      <CustomDatePickerModal
        isOpen={showDatePicker}
        onClose={() => setShowDatePicker(false)}
        selectedDate={baseDate}
        markedDates={allMarkedDates}
        haptic={haptic}
        t={t}
        onSelectDate={(selected) => {
          setBaseDate(selected)
          setSelectedDay(getZonedWeekdayIndex(selected))
        }}
      />
    </div>
  )
}
