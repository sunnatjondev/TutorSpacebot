import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, CheckCircle, CheckCircle2, Circle, FileText, Link2Off, Save, Trash2, UserPlus } from 'lucide-react'
import { Avatar } from '../../../components/ui/Avatar'
import { Modal } from '../../../components/ui/Modal'
import { CustomDatePickerModal } from '../../../components/ui/CustomDatePickerModal'
import { QueryErrorState } from '../../../components/ui/m3/QueryErrorState'
import { fetchGroupDayAttendance } from '../../../lib/backend'
import { useSaveAttendance } from '../../../hooks/api/useGroups'
import { useCreateSession, useUpdateSession } from '../../../hooks/api/useTeacher'
import { displayStudentName, getDayDates, getLocalDateKey } from './dateUtils.js'
import {
  formatZonedDate,
  getZonedParts,
  getZonedWeekStartKey,
  getZonedWeekdayIndex,
  hasJoinedBySessionDate,
  parseClockPart,
  zonedWallTimeToUtc,
} from '../../../utils/timezone.js'
import { subscriptionErrorMessage } from '../../../utils/subscriptionErrors.js'

const DAY_KEYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']

export function AttendanceSection({
  groupId,
  students,
  manageStudents,
  userId,
  onCopyParentInvite,
  onRemoveStudent,
  onUnlinkStudent,
  onAttendanceChanged,
  haptic,
  showAlert,
  t,
  lang,
}) {
  const createSessionMutation = useCreateSession()
  const saveAttendanceMutation = useSaveAttendance()
  const updateSessionMutation = useUpdateSession()

  const [attendanceBaseDate, setAttendanceBaseDate] = useState(() => new Date())
  const [selectedDayIndex, setSelectedDayIndex] = useState(() => getZonedWeekdayIndex(new Date()))
  const [showDatePicker, setShowDatePicker] = useState(false)

  const [allGroupSessions, setAllGroupSessions] = useState([])
  const [loadingAttendance, setLoadingAttendance] = useState(false)
  const [attendanceError, setAttendanceError] = useState(null)

  const [attendanceOverrides, setAttendanceOverrides] = useState({})
  const [noteDrafts, setNoteDrafts] = useState({})
  const [savingNotes, setSavingNotes] = useState(false)

  const [showCreateSessionModal, setShowCreateSessionModal] = useState(false)
  const [sessionDuration, setSessionDuration] = useState(90)
  const [creatingSession, setCreatingSession] = useState(false)
  const [lessonDate, setLessonDate] = useState(() => new Date())
  const [lessonHour, setLessonHour] = useState('09')
  const [lessonMinute, setLessonMinute] = useState('00')
  const [showLessonCalendar, setShowLessonCalendar] = useState(false)

  const attendanceDays = useMemo(() => getDayDates(attendanceBaseDate), [attendanceBaseDate])
  const selectedAttendanceDate = attendanceDays[selectedDayIndex]
  const selectedAttendanceDateKey = getLocalDateKey(selectedAttendanceDate)

  const loadGroupAttendance = useCallback(async () => {
    if (!groupId) return
    setLoadingAttendance(true)
    setAttendanceError(null)
    try {
      const { sessions } = await fetchGroupDayAttendance({ groupId })
      setAllGroupSessions(sessions || [])
    } catch (err) {
      console.error('[Attendance] load error:', err)
      setAttendanceError(err)
    } finally {
      setLoadingAttendance(false)
    }
  }, [groupId])

  useEffect(() => {
    let cancelled = false
    async function run() {
      if (!groupId) return
      setLoadingAttendance(true)
      setAttendanceError(null)
      try {
        const { sessions } = await fetchGroupDayAttendance({ groupId })
        if (!cancelled) setAllGroupSessions(sessions || [])
      } catch (err) {
        console.error('[Attendance] load error:', err)
        if (!cancelled) setAttendanceError(err)
      } finally {
        if (!cancelled) setLoadingAttendance(false)
      }
    }
    run()
    return () => { cancelled = true }
  }, [groupId])

  const allLessonDateKeys = useMemo(() => {
    const dates = new Set()
    allGroupSessions.forEach((s) => {
      if (s.scheduled_at) dates.add(getLocalDateKey(new Date(s.scheduled_at)))
    })
    return dates
  }, [allGroupSessions])

  const markedLessonDates = useMemo(() => Array.from(allLessonDateKeys), [allLessonDateKeys])

  const activeSession = useMemo(() => (
    allGroupSessions.find((s) => getLocalDateKey(new Date(s.scheduled_at)) === selectedAttendanceDateKey) || null
  ), [allGroupSessions, selectedAttendanceDateKey])

  const sessionId = activeSession?.id || null

  const attendance = useMemo(() => {
    const map = {}
    const overrides = sessionId ? (attendanceOverrides[sessionId] || {}) : {}
    students.forEach((s) => {
      if (Object.prototype.hasOwnProperty.call(overrides, s.id)) {
        map[s.id] = Boolean(overrides[s.id])
      } else {
        const attRow = activeSession?.attendance?.find((a) => a.student_id === s.id)
        map[s.id] = Boolean(attRow?.present)
      }
    })
    return map
  }, [students, activeSession, sessionId, attendanceOverrides])

  const sessionNotes = sessionId
    ? (Object.prototype.hasOwnProperty.call(noteDrafts, sessionId) ? noteDrafts[sessionId] : (activeSession?.notes || ''))
    : ''

  const openCreateSessionModal = () => {
    setLessonDate(new Date(selectedAttendanceDate || new Date()))
    setLessonHour('09')
    setLessonMinute('00')
    setShowCreateSessionModal(true)
  }

  const handleSaveNotes = async () => {
    if (!sessionId) return
    setSavingNotes(true)

    const weekStartKey = selectedAttendanceDate ? getZonedWeekStartKey(selectedAttendanceDate) : null

    try {
      await updateSessionMutation.mutateAsync({
        sessionId,
        notes: sessionNotes,
        telegramId: userId,
        weekStart: weekStartKey,
      })
      setAllGroupSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, notes: sessionNotes } : s)))
      haptic?.success()
    } catch {
      await showAlert(t('errors.generic'))
    } finally {
      setSavingNotes(false)
    }
  }

  const handleConfirmCreateSession = async () => {
    setCreatingSession(true)
    haptic?.medium()
    const scheduledAt = zonedWallTimeToUtc(
      lessonDate,
      parseClockPart(lessonHour, 9),
      parseClockPart(lessonMinute, 0),
    )
    const weekStartKey = getZonedWeekStartKey(scheduledAt)

    try {
      await createSessionMutation.mutateAsync({
        groupId,
        scheduledAt: scheduledAt.toISOString(),
        durationMin: Number(sessionDuration) || 90,
        telegramId: userId,
        weekStart: weekStartKey,
      })
      haptic?.success()
      setAttendanceBaseDate(scheduledAt)
      setSelectedDayIndex(getZonedWeekdayIndex(scheduledAt))
      setShowCreateSessionModal(false)
      await loadGroupAttendance()
      onAttendanceChanged?.()
    } catch (err) {
      await showAlert(subscriptionErrorMessage(err, t) || t('errors.generic'))
    } finally {
      setCreatingSession(false)
    }
  }

  const setLocalAttendance = (targetSessionId, updates) => {
    setAttendanceOverrides((prev) => ({
      ...prev,
      [targetSessionId]: { ...(prev[targetSessionId] || {}), ...updates },
    }))
  }

  const handleMarkAllPresent = async () => {
    haptic?.medium()
    if (!sessionId) {
      await showAlert(t('groupDetail.createLessonFirst'))
      return
    }

    const unMarkedStudents = students.filter((s) => (
      !attendance[s.id] && hasJoinedBySessionDate(s.joined_at, selectedAttendanceDate || activeSession?.scheduled_at)
    ))
    if (!unMarkedStudents.length) return

    const prevMap = {}
    const nextMap = {}
    unMarkedStudents.forEach((s) => {
      prevMap[s.id] = Boolean(attendance[s.id])
      nextMap[s.id] = true
    })
    setLocalAttendance(sessionId, nextMap)

    try {
      await Promise.all(
        unMarkedStudents.map((s) => (
          saveAttendanceMutation.mutateAsync({ sessionId, studentId: s.id, present: true })
        ))
      )
      haptic?.success()
      onAttendanceChanged?.()
    } catch (err) {
      setLocalAttendance(sessionId, prevMap)
      console.error('[Attendance] save all error:', err)
      await showAlert(subscriptionErrorMessage(err, t))
    }
  }

  const toggleAttendance = async (studentId) => {
    haptic?.light()
    if (!sessionId) {
      await showAlert(t('groupDetail.createLessonFirst'))
      return
    }

    const currentVal = Boolean(attendance[studentId])
    const nextVal = !currentVal
    setLocalAttendance(sessionId, { [studentId]: nextVal })

    try {
      await saveAttendanceMutation.mutateAsync({ sessionId, studentId, present: nextVal })
      haptic?.success()
      onAttendanceChanged?.()
    } catch (err) {
      setLocalAttendance(sessionId, { [studentId]: currentVal })
      console.error('[Attendance] save error:', err)
      await showAlert(subscriptionErrorMessage(err, t))
    }
  }

  const noNameFallback = t('common.noName')

  const visibleStudents = students.filter((student) => (
    hasJoinedBySessionDate(student.joined_at, selectedAttendanceDate)
  ))
  const showMarkAllBtn = visibleStudents.some((s) => !attendance[s.id])
  const isPendingReview = activeSession?.status === 'pending_review'

  const handleConfirmSessionDone = async () => {
    if (!sessionId) return
    haptic?.medium()
    try {
      await updateSessionMutation.mutateAsync({
        sessionId,
        status: 'done',
        telegramId: userId,
        weekStart: selectedAttendanceDate ? getZonedWeekStartKey(selectedAttendanceDate) : null,
      })
      setAllGroupSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, status: 'done' } : s)))
      haptic?.success()
      onAttendanceChanged?.()
    } catch (err) {
      await showAlert(subscriptionErrorMessage(err, t))
    }
  }

  return (
    <>
      <div className="m3-card">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="m3-title-md !font-sans !text-base">{t('groupDetail.attendance')}</h3>
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 text-xs font-bold rounded-full bg-primary-container text-on-primary-container">
              {formatZonedDate(selectedAttendanceDate, lang, { month: 'short', day: 'numeric' })}
            </span>
            <button
              onClick={() => {
                haptic?.medium()
                setShowDatePicker(true)
              }}
              className="w-8 h-8 rounded-full bg-surface-high flex items-center justify-center text-on-surface-variant active:scale-90 transition-transform shrink-0"
            >
              <CalendarDays size={14} />
            </button>
          </div>
        </div>

        <div className="mb-4 flex items-center justify-between gap-1 bg-surface-high/40 rounded-[20px] p-2">
          {DAY_KEYS.map((dayKey, idx) => {
            const date = attendanceDays[idx]
            const isSelected = idx === selectedDayIndex
            const isToday = getLocalDateKey(date) === getLocalDateKey(new Date())
            const hasLesson = allLessonDateKeys.has(getLocalDateKey(date))

            return (
              <button
                key={dayKey}
                onClick={() => {
                  setSelectedDayIndex(idx)
                  haptic?.selection()
                }}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-[16px] py-2 flex-1 transition-[transform,background-color,color] duration-200 relative ${
                  isSelected
                    ? 'bg-primary text-on-primary shadow-m3-elevation-1 scale-105 font-bold'
                    : isToday
                      ? 'bg-surface-high text-on-surface'
                      : 'text-on-surface-variant hover:bg-surface-high/30'
                }`}
              >
                <span className={`text-[9px] font-bold uppercase tracking-wider ${isSelected ? 'text-on-primary/80' : 'text-on-surface-variant'}`}>
                  {t(`days.${dayKey}`)}
                </span>
                <span className={`text-sm font-bold ${isSelected ? 'text-on-primary' : 'text-on-surface'}`}>
                  {getZonedParts(date).day}
                </span>
                {hasLesson ? (
                  <span
                    className={`w-1.5 h-1.5 rounded-full mt-0.5 transition-colors ${
                      isSelected ? 'bg-on-primary' : 'bg-primary'
                    }`}
                  />
                ) : (
                  <span className="w-1.5 h-1.5 mt-0.5" />
                )}
              </button>
            )
          })}
        </div>

        {manageStudents && <div className="text-error text-xs font-semibold mb-3">{t('groupDetail.manageMode')}</div>}

        {isPendingReview && sessionId && (
          <div className="mb-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
            <p className="text-xs font-bold text-amber-700 dark:text-amber-300">{t('common.pendingReview')}</p>
            <button
              type="button"
              onClick={handleConfirmSessionDone}
              className="m3-btn-tonal w-full text-xs"
            >
              {t('common.confirmLessonDone')}
            </button>
          </div>
        )}

        {attendanceError ? (
          <QueryErrorState
            compact
            error={attendanceError}
            onRetry={loadGroupAttendance}
            retrying={loadingAttendance}
          />
        ) : loadingAttendance ? (
          <div className="py-8 text-center text-on-surface-variant text-xs animate-pulse">
            {t('groupDetail.loadingAttendance')}
          </div>
        ) : !sessionId ? (
          <div className="py-8 text-center">
            <div className="w-16 h-16 rounded-full bg-primary-container flex items-center justify-center mx-auto mb-4">
              <CalendarDays size={28} className="text-on-primary-container" />
            </div>
            <p className="m3-body-lg mb-6 text-on-surface-variant">
              {t('groupDetail.noLessonOnDate')}
            </p>
            <button
              className="m3-btn-filled mx-auto"
              onClick={() => {
                haptic?.medium()
                openCreateSessionModal()
              }}
            >
              + {t('groupDetail.createLesson')}
            </button>
          </div>
        ) : !visibleStudents.length ? (
          <div className="py-6 text-center text-on-surface-variant text-sm">
            {t('groupDetail.noActiveStudents')}
          </div>
        ) : (
          <div className="space-y-3">
            {showMarkAllBtn && (
              <button
                onClick={handleMarkAllPresent}
                className="w-full py-2.5 px-4 my-1 bg-primary-container/60 hover:bg-primary-container text-on-primary-container rounded-2xl text-xs font-bold border border-primary/30 flex items-center justify-center gap-2 active:scale-[0.98] transition-[transform,background-color] shadow-m3-elevation-1"
              >
                <CheckCircle2 size={16} />
                <span>{t('groupDetail.markAllPresent')}</span>
              </button>
            )}

            {visibleStudents.map((student, index) => (
              <div key={student.id}>
                <div className="flex items-center gap-3 py-3">
                  <Avatar name={displayStudentName(student.name, noNameFallback)} size="md" />
                  <div className="flex-1 min-w-0 pr-1">
                    <p className="font-semibold text-on-surface text-sm truncate">{displayStudentName(student.name, noNameFallback)}</p>
                    <p className="text-on-surface-variant text-[10px] truncate mt-0.5">
                      {student.username ? `@${student.username}` : '—'}
                      {student.joined_at && ` • ${t('groupDetail.joined')}: ${formatZonedDate(student.joined_at, lang, { day: 'numeric', month: 'short' })}`}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {manageStudents && (student.linked ?? Boolean(student.telegram_id)) && (
                      <button
                        onClick={() => onUnlinkStudent?.(student)}
                        className="w-8 h-8 rounded-full bg-surface-high border border-outline-variant/40 flex items-center justify-center text-on-surface-variant active:scale-90 transition-transform"
                        title={t('groupDetail.unlinkStudent')}
                      >
                        <Link2Off size={15} />
                      </button>
                    )}
                    {manageStudents && (
                      <button
                        onClick={() => onRemoveStudent(student.id)}
                        className="w-8 h-8 rounded-full bg-error-container border border-error/30 flex items-center justify-center text-on-error-container active:scale-90 transition-transform"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                    <button
                      onClick={() => onCopyParentInvite(student.id)}
                      className="w-8 h-8 rounded-full bg-primary-container/70 hover:bg-primary-container flex items-center justify-center text-on-primary-container active:scale-90 transition-transform"
                      title={t('groupDetail.parentInvite')}
                    >
                      <UserPlus size={14} />
                    </button>
                    <button
                      onClick={() => toggleAttendance(student.id)}
                      className="w-11 h-11 rounded-2xl flex items-center justify-center transition-transform duration-200 active:scale-90"
                      title={attendance[student.id] ? t('groupDetail.present') : t('groupDetail.absent')}
                    >
                      {attendance[student.id] ? (
                        <CheckCircle size={28} className="text-success" />
                      ) : (
                        <Circle size={28} className="text-outline-variant hover:text-on-surface-variant" />
                      )}
                    </button>
                  </div>
                </div>
                {index < visibleStudents.length - 1 && <hr className="w-full h-px bg-outline-variant/20 border-0" />}
              </div>
            ))}
          </div>
        )}

        {!loadingAttendance && !attendanceError && sessionId && (
          <div className="mt-4 pt-4 border-t border-outline-variant/40">
            <label className="text-xs font-bold text-on-surface mb-2 flex items-center gap-1.5">
              <FileText size={15} className="text-primary" />
              <span>{t('groupDetail.lessonNotes')}</span>
            </label>
            <textarea
              className="m3-input !rounded-xl !h-24 !p-3.5 border !border-primary/30 text-sm resize-none focus:!border-primary"
              value={sessionNotes}
              onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [sessionId]: e.target.value }))}
              placeholder={t('groupDetail.lessonNotesPlaceholder')}
            />
            <button
              className="mt-3 w-full py-3 rounded-xl bg-primary hover:opacity-95 text-on-primary text-xs font-bold active:scale-[0.98] transition-[transform,opacity] shadow-m3-elevation-1 disabled:opacity-50 flex items-center justify-center gap-2"
              onClick={handleSaveNotes}
              disabled={savingNotes}
            >
              <Save size={15} />
              <span>{savingNotes ? t('groupDetail.saving') : t('groupDetail.saveNotes')}</span>
            </button>
          </div>
        )}
      </div>

      <CustomDatePickerModal
        isOpen={showDatePicker}
        onClose={() => setShowDatePicker(false)}
        selectedDate={attendanceBaseDate}
        markedDates={markedLessonDates}
        haptic={haptic}
        onSelectDate={(selected) => {
          setAttendanceBaseDate(selected)
          setSelectedDayIndex(getZonedWeekdayIndex(selected))
        }}
      />

      <Modal isOpen={showCreateSessionModal} onClose={() => setShowCreateSessionModal(false)} title={t('groupDetail.createLesson')} closeOnBackdropClick={false}>
        <div className="space-y-4">
          <div>
            <label className="mb-2 block text-sm font-semibold text-on-surface-variant">
              {t('groupDetail.lessonDate')}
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
                {formatZonedDate(lessonDate, lang, { day: '2-digit', month: '2-digit', year: 'numeric' })}
              </span>
              <CalendarDays size={16} className="text-on-surface-variant" />
            </button>
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold text-on-surface-variant">
              {t('groupDetail.startTime')}
            </label>
            <div className="flex items-center gap-2 bg-surface-container rounded-2xl px-4 py-3.5 border border-outline-variant/30">
              <input
                type="number"
                min="0"
                max="23"
                value={lessonHour}
                onChange={(event) => {
                  const val = parseInt(event.target.value, 10)
                  setLessonHour(isNaN(val) ? '00' : String(val % 100).padStart(2, '0'))
                }}
                className="w-10 text-center bg-transparent text-on-surface text-base font-bold outline-none"
              />
              <span className="text-on-surface font-bold">:</span>
              <input
                type="number"
                min="0"
                max="59"
                value={lessonMinute}
                onChange={(event) => {
                  const val = parseInt(event.target.value, 10)
                  setLessonMinute(isNaN(val) ? '00' : String(val % 100).padStart(2, '0'))
                }}
                className="w-10 text-center bg-transparent text-on-surface text-base font-bold outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-sm font-semibold text-on-surface-variant mb-2 block">
              {t('groupDetail.durationMin')}
            </label>
            <input
              type="number"
              value={sessionDuration}
              onChange={(e) => setSessionDuration(e.target.value)}
              className="m3-input"
              placeholder="90"
            />
          </div>
          <button
            className="m3-btn-filled w-full"
            onClick={handleConfirmCreateSession}
            disabled={creatingSession}
          >
            {creatingSession ? t('groupDetail.saving') : t('groupDetail.create')}
          </button>
        </div>
      </Modal>

      <CustomDatePickerModal
        isOpen={showLessonCalendar}
        onClose={() => setShowLessonCalendar(false)}
        selectedDate={lessonDate}
        markedDates={markedLessonDates}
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
