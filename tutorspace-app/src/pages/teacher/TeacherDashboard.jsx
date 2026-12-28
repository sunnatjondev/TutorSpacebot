import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Layers,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react'
import { BottomNav } from '../../components/layout/BottomNav'
import { Avatar } from '../../components/ui/Avatar'
import {
  Banner,
  BottomSheet,
  Button,
  Card,
  CardInset,
  EmptyState,
  FabMenu,
  Field,
  ListGroup,
  ListGroupItem,
  ListRow,
  SplitButton,
  TeacherDashboardSkeleton,
  useSnackbar,
} from '../../components/ui/m3'
import { useTelegram } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { formatUZS } from '../../utils/currency'
import { formatZonedDate, formatZonedTime, getZonedDateKey, getZonedMonthLabel, getZonedNowParts, hasJoinedBySessionDate } from '../../utils/timezone'
import { getSubscriptionAccess } from '../../utils/subscriptionErrors'
import {
  fetchGroupDayAttendance,
  fetchGroupDetail,
  remindStudent,
} from '../../lib/backend'
import {
  useCreateGroup,
  useDeleteSession,
  useMarkPaymentPaid,
  useTeacherDashboard,
  useTeacherGroups,
  useTeacherPayments,
  useUpdateSession,
} from '../../hooks/api/useTeacher'
import { useSaveAttendance } from '../../hooks/api/useGroups'

function getLocalDateKey(date) {
  return getZonedDateKey(date)
}

function CreateGroupSheet({ isOpen, onClose, onCreated, telegramId, haptic }) {
  const { t } = useI18n()
  const { showSnackbar } = useSnackbar()
  const createGroupMutation = useCreateGroup()

  const [name, setName] = useState('')
  const [subject, setSubject] = useState('')
  const [nameError, setNameError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const submittingRef = useRef(false)

  const handleClose = () => {
    setNameError('')
    setSubmitError('')
    onClose()
  }

  const handleCreate = async (event) => {
    event?.preventDefault()
    if (submittingRef.current) return

    const trimmedName = name.trim()
    if (!trimmedName) {
      setNameError(t('teacherHome.groupNameRequired'))
      haptic?.warning?.()
      return
    }

    submittingRef.current = true
    setNameError('')
    setSubmitError('')
    haptic?.medium?.()

    try {
      const data = await createGroupMutation.mutateAsync({
        telegramId,
        name: trimmedName,
        subject: subject.trim() || 'Boshqa',
      })
      haptic?.success?.()
      setName('')
      setSubject('')
      showSnackbar({
        variant: 'success',
        message: t('teacherHome.groupCreated', { name: trimmedName }),
      })
      onClose()
      await onCreated?.(data)
    } catch (err) {
      let message = err?.message || t('teacherHome.groupCreateError')
      if (err?.message === 'plan_limit_reached') {
        message = t('teacherHome.groupLimit')
      } else if (err?.status === 402 || err?.code === 'SUBSCRIPTION_GRACE_READ_ONLY' || err?.code === 'SUBSCRIPTION_EXPIRED' || err?.message === 'subscription_expired' || err?.message === 'subscription_grace_read_only') {
        message = err?.code === 'SUBSCRIPTION_GRACE_READ_ONLY' || err?.message === 'subscription_grace_read_only'
          ? t('subscription.graceReadOnly')
          : t('subscription.expiredWrite')
      }
      setSubmitError(message)
      haptic?.error?.()
    } finally {
      submittingRef.current = false
    }
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={handleClose}
      title={t('teacherHome.newGroup')}
    >
      <form onSubmit={handleCreate} className="space-y-4" noValidate>
        <Field
          label={t('teacherHome.groupName')}
          required
          error={nameError}
        >
          <input
            className={`m3-input ${nameError ? 'm3-input-error' : ''}`}
            placeholder={t('teacherHome.groupNamePlaceholder')}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
              if (nameError) setNameError('')
            }}
            autoFocus
            enterKeyHint="next"
          />
        </Field>

        <Field
          label={t('teacherHome.subject')}
          hint={t('teacherHome.subjectOptional')}
        >
          <input
            className="m3-input"
            placeholder={t('teacherHome.subjectPlaceholder')}
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            enterKeyHint="done"
          />
        </Field>

        {submitError && (
          <Banner variant="error" icon={AlertCircle} description={submitError} />
        )}

        <Button
          type="submit"
          size="lg"
          loading={createGroupMutation.isPending}
          className="w-full"
        >
          {t('teacherHome.createGroup')}
        </Button>
      </form>
    </BottomSheet>
  )
}

function QuickAttendanceSheet({ session, onClose, onSaved, haptic }) {
  const { t, lang } = useI18n()
  const navigate = useNavigate()
  const { showSnackbar } = useSnackbar()
  const queryClient = useQueryClient()
  const saveAttendanceMutation = useSaveAttendance()

  const groupId = session?.group?.id
  const sessionId = session?.id
  const [state, setState] = useState({
    loading: false,
    error: null,
    students: [],
    attendance: {},
    savingIds: {},
    markingAll: false,
  })
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    if (!session || !groupId || !sessionId) return undefined
    let cancelled = false

    async function load() {
      setState((prev) => ({ ...prev, loading: true, error: null }))
      try {
        const [detail, attRes] = await Promise.all([
          fetchGroupDetail(groupId),
          fetchGroupDayAttendance({ groupId, date: session.scheduled_at }),
        ])
        if (cancelled) return

        const students = (detail?.students || []).filter((student) => (
          hasJoinedBySessionDate(student.joined_at, session.scheduled_at)
        ))
        const targetKey = getLocalDateKey(session.scheduled_at)
        const matchingSession = (attRes?.sessions || []).find((s) => s.id === sessionId)
          || (attRes?.sessions || []).find((s) => getLocalDateKey(s.scheduled_at) === targetKey)

        const attMap = {}
        students.forEach((student) => {
          const row = matchingSession?.attendance?.find((a) => a.student_id === student.id)
          attMap[student.id] = Boolean(row?.present)
        })

        setState({
          loading: false,
          error: null,
          students,
          attendance: attMap,
          savingIds: {},
          markingAll: false,
        })
      } catch (err) {
        if (cancelled) return
        setState((prev) => ({
          ...prev,
          loading: false,
          error: err?.message || t('teacherHome.loadStudentsError'),
        }))
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [session, groupId, sessionId, reloadTick, t])

  const handleToggle = async (studentId) => {
    if (!sessionId || state.savingIds[studentId] || state.markingAll) return
    const prevVal = Boolean(state.attendance[studentId])
    const nextVal = !prevVal

    haptic?.selection?.()
    setState((prev) => ({
      ...prev,
      attendance: { ...prev.attendance, [studentId]: nextVal },
      savingIds: { ...prev.savingIds, [studentId]: true },
    }))

    try {
      await saveAttendanceMutation.mutateAsync({
        sessionId,
        studentId,
        present: nextVal,
      })
      haptic?.success?.()
      queryClient.invalidateQueries({ queryKey: ['teacher-dashboard'] })
      onSaved?.()
    } catch (err) {
      haptic?.error?.()
      setState((prev) => ({
        ...prev,
        attendance: { ...prev.attendance, [studentId]: prevVal },
      }))
      showSnackbar({
        variant: 'error',
        message: err?.message || t('teacherHome.saveAttendanceError'),
        actionLabel: t('common.retryShort'),
        onAction: () => handleToggle(studentId),
      })
    } finally {
      setState((prev) => {
        const nextSaving = { ...prev.savingIds }
        delete nextSaving[studentId]
        return { ...prev, savingIds: nextSaving }
      })
    }
  }

  const handleMarkAll = async () => {
    if (!sessionId || state.markingAll) return
    const absent = state.students.filter((s) => !state.attendance[s.id])
    if (!absent.length) return

    const prevMap = { ...state.attendance }
    const optimisticMap = { ...state.attendance }
    absent.forEach((s) => { optimisticMap[s.id] = true })

    haptic?.medium?.()
    setState((prev) => ({
      ...prev,
      attendance: optimisticMap,
      markingAll: true,
    }))

    try {
      await Promise.all(
        absent.map((student) =>
          saveAttendanceMutation.mutateAsync({
            sessionId,
            studentId: student.id,
            present: true,
          })
        )
      )
      haptic?.success?.()
      queryClient.invalidateQueries({ queryKey: ['teacher-dashboard'] })
      showSnackbar({
        variant: 'success',
        message: t('teacherHome.markedAllPresent'),
      })
      onSaved?.()
    } catch {
      haptic?.error?.()
      setState((prev) => ({ ...prev, attendance: prevMap }))
      showSnackbar({
        variant: 'error',
        message: t('teacherHome.markAllError'),
        actionLabel: t('common.retryShort'),
        onAction: handleMarkAll,
      })
    } finally {
      setState((prev) => ({ ...prev, markingAll: false }))
    }
  }

  const presentCount = state.students.filter((s) => state.attendance[s.id]).length
  const allPresent = state.students.length > 0 && presentCount === state.students.length

  return (
    <BottomSheet
      isOpen={Boolean(session)}
      onClose={onClose}
      title={session?.group?.name || t('teacherHome.attendance')}
    >
      {session && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-m3-body-sm text-on-surface-variant">
              {formatZonedTime(session.scheduled_at, lang)}
              {session.group?.subject ? ` · ${session.group.subject}` : ''}
            </span>
            {!state.loading && state.students.length > 0 && (
              <span className="badge-upcoming tabular-nums">
                {presentCount} / {state.students.length}
              </span>
            )}
          </div>

          {state.loading ? (
            <div className="space-y-2" aria-busy="true">
              <div className="m3-skeleton h-14 w-full rounded-xl" />
              <div className="m3-skeleton h-14 w-full rounded-xl" />
              <div className="m3-skeleton h-14 w-full rounded-xl" />
            </div>
          ) : state.error ? (
            <Banner
              variant="error"
              icon={AlertCircle}
              title={t('teacherHome.loadErrorTitle')}
              description={state.error}
              actionLabel={t('common.retry')}
              onAction={() => setReloadTick((v) => v + 1)}
            />
          ) : state.students.length === 0 ? (
            <EmptyState
              icon={Users}
              title={t('teacherHome.noStudentsInGroup')}
              action={(
                <Button
                  variant="tonal"
                  size="sm"
                  onClick={() => {
                    onClose()
                    navigate('/teacher/add-student', { state: { groupId } })
                  }}
                >
                  <UserPlus size={16} />
                  {t('teacherHome.addStudent')}
                </Button>
              )}
            />
          ) : (
            <>
              {!allPresent && (
                <Button
                  variant="tonal"
                  size="sm"
                  loading={state.markingAll}
                  onClick={handleMarkAll}
                  className="w-full"
                >
                  <CheckCircle2 size={16} />
                  {t('teacherHome.markAllPresent')}
                </Button>
              )}

              <ListGroup>
                {state.students.map((student) => {
                  const isPresent = Boolean(state.attendance[student.id])
                  const isSaving = Boolean(state.savingIds[student.id])
                  return (
                    <ListGroupItem
                      key={student.id}
                      as="button"
                      type="button"
                      interactive
                      disabled={isSaving || state.markingAll}
                      onClick={() => handleToggle(student.id)}
                      className="flex items-center gap-3 min-h-[56px] bg-surface-high"
                    >
                      <Avatar name={student.name} size="sm" />
                      <div className="min-w-0 flex-1 text-left">
                        <p className="text-m3-body-md font-semibold text-on-surface truncate">
                          {student.name}
                        </p>
                        <p className="text-m3-body-sm text-on-surface-variant truncate">
                          {isPresent
                            ? t('teacherHome.present')
                            : t('teacherHome.absent')}
                        </p>
                      </div>
                      <span
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform duration-150 ${
                          isPresent
                            ? 'bg-success-container text-on-success-container'
                            : 'bg-surface-highest text-on-surface-variant'
                        }`}
                      >
                        {isPresent ? <Check size={18} strokeWidth={2.6} /> : <Circle size={18} />}
                      </span>
                    </ListGroupItem>
                  )
                })}
              </ListGroup>

              <Button
                variant="text"
                className="w-full"
                onClick={() => {
                  onClose()
                  navigate(`/teacher/groups/${groupId}`)
                }}
              >
                {t('teacherHome.openGroupPage')}
                <ArrowRight size={16} />
              </Button>
            </>
          )}
        </div>
      )}
    </BottomSheet>
  )
}

function AttendanceSummarySheet({
  isOpen,
  onClose,
  groups,
  groupAttendance,
  attendanceMonth,
  attendanceYear,
  onChangeMonth,
  haptic,
}) {
  const { t, lang } = useI18n()
  const [expandedGroupId, setExpandedGroupId] = useState(null)

  const monthName = getZonedMonthLabel(attendanceMonth, lang, 'long')

  const shiftMonth = (delta) => {
    haptic?.selection?.()
    const next = new Date(attendanceYear, attendanceMonth - 1 + delta, 1)
    onChangeMonth(next.getMonth() + 1, next.getFullYear())
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={t('teacherHome.attendance')}
    >
      <div className="space-y-4">
        <CardInset className="flex items-center justify-between !p-2">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="m3-btn-icon"
            aria-label={t('teacherHome.prevMonth')}
          >
            <ChevronRight size={20} className="rotate-180" />
          </button>
          <span className="text-m3-title-sm text-on-surface capitalize px-2 truncate">
            {monthName} {attendanceYear}
          </span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            className="m3-btn-icon"
            aria-label={t('teacherHome.nextMonth')}
          >
            <ChevronRight size={20} />
          </button>
        </CardInset>

        {!groupAttendance?.length ? (
          <EmptyState
            icon={CalendarDays}
            title={t('teacherHome.noMonthData')}
          />
        ) : (
          <ListGroup>
            {groupAttendance.map((ga) => {
              const group = groups?.find((g) => g.id === ga.groupId)
              if (!group) return null
              const isExpanded = expandedGroupId === ga.groupId

              return (
                <ListGroupItem key={ga.groupId} className="!p-0 overflow-hidden bg-surface-high">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => {
                      haptic?.selection?.()
                      setExpandedGroupId(isExpanded ? null : ga.groupId)
                    }}
                    className="m3-press w-full flex items-center justify-between gap-3 p-4 min-h-touch text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={group.name} size="md" color={group.color} />
                      <div className="min-w-0">
                        <p className="text-m3-body-md font-semibold text-on-surface truncate">
                          {group.name}
                        </p>
                        <p className="text-m3-body-sm text-on-surface-variant truncate">
                          {group.subject} · {ga.present}/{ga.total}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-m3-title-sm text-on-surface tabular-nums">
                        {ga.percent}%
                      </span>
                      <ChevronRight
                        size={18}
                        className="text-on-surface-variant transition-transform duration-200"
                        style={{ transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)' }}
                      />
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-outline-variant/40 bg-surface-container px-4 py-2 divide-y divide-outline-variant/25">
                      {!ga.students?.length ? (
                        <p className="text-m3-body-sm text-on-surface-variant text-center py-3">
                          {t('teacherHome.noEnrolledStudents')}
                        </p>
                      ) : (
                        ga.students.map((student) => {
                          const absentCount = student.totalCount - student.presentCount
                          return (
                            <div
                              key={student.studentId}
                              className="flex items-center justify-between gap-2 py-2.5 min-w-0"
                            >
                              <span className="text-m3-body-sm font-semibold text-on-surface truncate">
                                {student.name}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                                {absentCount === 0 ? (
                                  <span className="badge-paid">
                                    <CheckCircle2 size={12} /> {student.presentCount}/{student.totalCount}
                                  </span>
                                ) : (
                                  <>
                                    <span className="text-m3-label-sm text-on-surface-variant">
                                      {student.presentCount}/{student.totalCount}
                                    </span>
                                    <span className="badge-debt">
                                      <XCircle size={12} /> {absentCount}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          )
                        })
                      )}
                    </div>
                  )}
                </ListGroupItem>
              )
            })}
          </ListGroup>
        )}
      </div>
    </BottomSheet>
  )
}

export default function TeacherDashboard() {
  const { user, haptic, openTelegramLink, showConfirm } = useTelegram()
  const { t, lang } = useI18n()
  const navigate = useNavigate()
  const { showSnackbar } = useSnackbar()

  const [showCreate, setShowCreate] = useState(false)
  const [showAttendanceSummary, setShowAttendanceSummary] = useState(false)
  const [quickAttendanceSession, setQuickAttendanceSession] = useState(null)
  const [selectedHomework, setSelectedHomework] = useState(null)
  const [busySessionId, setBusySessionId] = useState(null)
  const [busyPaymentId, setBusyPaymentId] = useState(null)
  const [payingPaymentId, setPayingPaymentId] = useState(null)

  const [nowRef] = useState(() => new Date())
  const zonedNow = getZonedNowParts()
  const heroMonth = zonedNow.month
  const heroYear = zonedNow.year
  const [attendanceMonth, setAttendanceMonth] = useState(() => zonedNow.month)
  const [attendanceYear, setAttendanceYear] = useState(() => zonedNow.year)

  const telegramId = user?.id
  const {
    data: dash,
    isLoading: loadingDash,
    isError: dashError,
    error: dashErrorObj,
    refetch: refetchDash,
  } = useTeacherDashboard(telegramId, heroMonth, heroYear)
  const {
    data: groups,
    isLoading: loadingGroups,
    refetch: refetchGroups,
  } = useTeacherGroups(telegramId)
  const {
    data: payments,
    isLoading: loadingPayments,
    isError: paymentsError,
    refetch: refetchPayments,
  } = useTeacherPayments(telegramId, 'all')

  const updateSessionMutation = useUpdateSession()
  const deleteSessionMutation = useDeleteSession()
  const markPaymentPaidMutation = useMarkPaymentPaid()

  const showSkeleton = loadingDash && !dash

  const currentMonthPayments = useMemo(() => {
    return (payments || []).filter(
      (p) => Number(p.period_month) === heroMonth && Number(p.period_year) === heroYear
    )
  }, [payments, heroMonth, heroYear])

  const earnedThisMonth = currentMonthPayments.reduce((sum, p) => {
    if (p.status === 'paid') return sum + (Number(p.amount) || 0)
    if (p.status === 'partial') return sum + (Number(p.paid_amount) || 0)
    return sum
  }, 0)

  const unpaidThisMonth = currentMonthPayments.filter(
    (p) => p.status === 'unpaid' || p.status === 'partial'
  )
  const debtThisMonth = unpaidThisMonth.reduce((sum, p) => {
    const invoice = Number(p.amount) || 0
    const paid = Number(p.paid_amount) || 0
    return sum + Math.max(invoice - paid, 0)
  }, 0)

  const allUnpaidPayments = useMemo(
    () => (payments || []).filter((p) => p.status === 'unpaid' || p.status === 'partial'),
    [payments]
  )
  const totalDebtAll = allUnpaidPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)

  const overallPaymentPercent = currentMonthPayments.length > 0
    ? Math.round((currentMonthPayments.filter((p) => p.status === 'paid').length / currentMonthPayments.length) * 100)
    : 0

  const monthName = getZonedMonthLabel(heroMonth, lang, 'long')
  const attendanceMonthName = getZonedMonthLabel(attendanceMonth, lang, 'long')
  const todayLabel = formatZonedDate(nowRef, lang, { day: 'numeric', month: 'short' })
  const firstName = user?.first_name || t('teacherHome.teacherFallback')
  const recentGroups = (groups || []).slice(0, 3)

  // Pick the most relevant lesson for 1-tap attendance from the hero SplitButton
  const primaryTodaySession = useMemo(() => {
    const list = dash?.todaySessions || []
    if (!list.length) return null
    return list.find((s) => s.status === 'ongoing')
      || list.find((s) => s.status === 'upcoming')
      || list[0]
  }, [dash?.todaySessions])

  const sparkline = useMemo(() => {
    const base = new Date()
    const values = Array.from({ length: 7 }).map((_, idx) => {
      const d = new Date(base)
      d.setDate(base.getDate() - (6 - idx))
      const key = getLocalDateKey(d)
      return (payments || [])
        .filter((p) => p.status === 'paid' && p.created_at && getLocalDateKey(p.created_at) === key)
        .reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    })
    const maxVal = Math.max(...values, 1)
    const width = 96
    const height = 34
    const points = values
      .map((val, idx) => `${(idx * width) / 6},${height - (val / maxVal) * (height - 8) - 4}`)
      .join(' ')
    return {
      width,
      height,
      points,
      fillPoints: `0,${height} ${points} ${width},${height}`,
    }
  }, [payments])

  const getSessionBadgeClass = (status) => {
    if (status === 'done') return 'badge-paid'
    if (status === 'ongoing') return 'badge-partial'
    if (status === 'pending_review') return 'badge-debt'
    return 'badge-upcoming'
  }

  const getSessionStatusLabel = (status) => {
    if (status === 'done') return t('common.done')
    if (status === 'ongoing') return t('common.inProgress')
    if (status === 'pending_review') return t('common.pendingReview')
    return t('common.upcoming')
  }

  const getPaidBadgeClass = (percent) => {
    if (percent >= 100) return 'badge-paid'
    if (percent > 0) return 'badge-partial'
    return 'badge-unpaid'
  }

  const handleOverdueAction = async (sessionId, action) => {
    if (busySessionId) return
    if (action === 'delete') {
      const confirmed = await showConfirm(
        t('teacherHome.deleteLessonConfirm')
      )
      if (!confirmed) return
    }

    setBusySessionId(sessionId)
    haptic?.medium?.()
    try {
      if (action === 'done') {
        await updateSessionMutation.mutateAsync({ sessionId, status: 'done' })
        showSnackbar({
          variant: 'success',
          message: t('teacherHome.lessonDone'),
        })
      } else {
        await deleteSessionMutation.mutateAsync({ sessionId, telegramId })
        showSnackbar({
          variant: 'info',
          message: t('teacherHome.lessonDeleted'),
        })
      }
      haptic?.success?.()
      refetchDash()
    } catch (err) {
      haptic?.error?.()
      showSnackbar({
        variant: 'error',
        message: err?.message || t('teacherHome.actionError'),
        actionLabel: t('common.retryShort'),
        onAction: () => handleOverdueAction(sessionId, action),
      })
    } finally {
      setBusySessionId(null)
    }
  }

  const handleRemindPayment = async (payment) => {
    if (!payment?.id || busyPaymentId) return
    setBusyPaymentId(payment.id)
    haptic?.medium?.()

    try {
      const res = await remindStudent(payment.id)
      if (res?.sent) {
        haptic?.success?.()
        showSnackbar({
          variant: 'success',
          message: t('teacherHome.remindSent'),
        })
      } else if (payment.student?.username) {
        const cleanUsername = payment.student.username.replace(/^@/, '')
        haptic?.warning?.()
        showSnackbar({
          variant: 'warning',
          message: t('teacherHome.remindNoBot'),
          actionLabel: t('common.chat'),
          onAction: () => openTelegramLink(`https://t.me/${cleanUsername}`),
          duration: 5000,
        })
      } else {
        const text = res?.text || ''
        if (text && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text).catch(() => {})
        }
        haptic?.warning?.()
        showSnackbar({
          variant: 'info',
          message: t('teacherHome.remindCopied'),
        })
      }
    } catch (err) {
      haptic?.error?.()
      showSnackbar({
        variant: 'error',
        message: err?.message || t('teacherHome.remindError'),
        actionLabel: t('common.retryShort'),
        onAction: () => handleRemindPayment(payment),
      })
    } finally {
      setBusyPaymentId(null)
    }
  }

  const handleQuickMarkPaid = async (payment) => {
    if (!payment?.id || payingPaymentId) return
    const name = `${payment.student?.first_name || ''} ${payment.student?.last_name || ''}`.trim() || t('common.noName')
    const confirmed = await showConfirm(
      t('teacherHome.markPaidConfirm', { name, amount: formatUZS(payment.amount, false, lang) })
    )
    if (!confirmed) return

    setPayingPaymentId(payment.id)
    haptic?.medium?.()
    try {
      await markPaymentPaidMutation.mutateAsync({ paymentId: payment.id, method: 'cash' })
      haptic?.success?.()
      showSnackbar({
        variant: 'success',
        message: t('teacherHome.paymentConfirmed'),
      })
      refetchPayments()
      refetchDash()
    } catch (err) {
      haptic?.error?.()
      showSnackbar({
        variant: 'error',
        message: err?.message || t('teacherHome.markPaidError'),
      })
    } finally {
      setPayingPaymentId(null)
    }
  }

  const handleRetryAll = () => {
    haptic?.selection?.()
    refetchDash()
    refetchGroups()
    refetchPayments()
  }

  const subscriptionDaysLeft = dash?.subscription?.daysLeft
    ?? (dash?.subscription?.expiresAt
      ? Math.ceil((new Date(dash.subscription.expiresAt) - new Date()) / (1000 * 60 * 60 * 24))
      : null)

  const attPct = dash?.attendancePercent || 0
  const attStrokeClass = attPct >= 80
    ? 'text-success'
    : attPct >= 50
    ? 'text-warning'
    : attPct > 0
    ? 'text-error'
    : 'text-outline-variant'

  const fabActions = [
    {
      key: 'group',
      label: t('teacherHome.newGroup'),
      icon: Layers,
      onClick: () => setShowCreate(true),
    },
    {
      key: 'student',
      label: t('teacherHome.addStudent'),
      icon: UserPlus,
      onClick: () => navigate('/teacher/add-student'),
    },
    {
      key: 'schedule',
      label: t('teacherHome.openSchedule'),
      icon: CalendarDays,
      onClick: () => navigate('/teacher/schedule'),
    },
  ]

  const primaryActionMenu = [
    {
      key: 'finance',
      label: t('teacherHome.debtorsAndPayments'),
      icon: Wallet,
      onClick: () => navigate('/teacher/finance'),
    },
    {
      key: 'add-student',
      label: t('teacherHome.addStudent'),
      icon: UserPlus,
      onClick: () => navigate('/teacher/add-student'),
    },
    {
      key: 'new-group',
      label: t('teacherHome.createGroupAction'),
      icon: Plus,
      onClick: () => setShowCreate(true),
    },
  ]

  return (
    <div className="flex min-h-screen flex-col bg-surface-lowest">
      <div className="page-wrapper page-shell">
        <header className="mb-4 flex items-center justify-between gap-3 pt-1">
          <div className="min-w-0">
            <p className="text-m3-label-md text-primary capitalize">{todayLabel}</p>
            <h1 className="m3-display-md truncate">
              {t('teacherHome.hello', { name: firstName })}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => {
              haptic?.selection?.()
              navigate('/teacher/settings')
            }}
            aria-label={t('nav.settings')}
            className="m3-press rounded-full p-0.5 shrink-0"
          >
            <Avatar name={firstName} photoUrl={user?.photo_url} size="md" />
          </button>
        </header>

        {showSkeleton ? (
          <TeacherDashboardSkeleton />
        ) : dashError && !dash ? (
          <Banner
            variant="error"
            icon={AlertCircle}
            title={t('teacherHome.loadDashError')}
            description={dashErrorObj?.message || t('teacherHome.loadDashHint')}
            actionLabel={t('common.retry')}
            onAction={handleRetryAll}
          />
        ) : (
          <div className="space-y-4">
            {/* Subscription status banner */}
            {getSubscriptionAccess(dash?.subscription) === 'expired' && (
              <Banner
                className="stagger-item"
                variant="error"
                icon={AlertCircle}
                title={t('subscription.expiredTitle')}
                description={t('subscription.expiredBanner')}
                actionLabel={t('subscription.renew')}
                onAction={() => {
                  haptic?.selection?.()
                  navigate('/teacher/subscription')
                }}
              />
            )}

            {getSubscriptionAccess(dash?.subscription) === 'grace' && (
              <Banner
                className="stagger-item"
                variant="warning"
                icon={AlertCircle}
                title={t('subscription.graceTitle')}
                description={t('subscription.graceBanner', { days: dash?.subscription?.graceDaysLeft || 0 })}
                actionLabel={t('subscription.extend')}
                onAction={() => {
                  haptic?.selection?.()
                  navigate('/teacher/subscription')
                }}
              />
            )}

            {dash?.subscription && (dash.subscription.status === 'trial' || dash.subscription.status === 'active') && subscriptionDaysLeft > 0 && subscriptionDaysLeft <= 3 && (
              <Banner
                className="stagger-item"
                variant={subscriptionDaysLeft <= 1 ? 'error' : 'warning'}
                icon={AlertCircle}
                title={t('teacherHome.expiringTitle', { days: subscriptionDaysLeft })}
                description={t('teacherHome.expiringHint')}
                actionLabel={t('subscription.extend')}
                onAction={() => {
                  haptic?.selection?.()
                  navigate('/teacher/subscription')
                }}
              />
            )}

            {/* Hero Expressive Card: Monthly Revenue + Single Primary Action (SplitButton) */}
            <Card expressive className="stagger-item relative z-30 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    haptic?.selection?.()
                    navigate('/teacher/finance?tab=analytics')
                  }}
                  className="m3-press text-left min-w-0 flex-1 rounded-lg"
                >
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="text-m3-label-md text-on-surface-variant capitalize">
                      {t('teacherHome.revenueMonth', { month: monthName })}
                    </span>
                    <span className="badge-upcoming tabular-nums">
                      {overallPaymentPercent}%
                    </span>
                  </div>
                  <p className="text-[22px] leading-7 sm:text-[26px] sm:leading-8 font-extrabold tracking-tight text-on-surface tabular-nums">
                    {loadingPayments && !payments ? '—' : formatUZS(earnedThisMonth, false, lang)}
                  </p>
                </button>

                <div className="flex flex-col items-end gap-1 shrink-0 pt-1">
                  <svg width={sparkline.width} height={sparkline.height} className="overflow-visible" aria-hidden="true">
                    <defs>
                      <linearGradient id="ts-sparkline-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <polygon points={sparkline.fillPoints} fill="url(#ts-sparkline-fill)" />
                    <polyline
                      points={sparkline.points}
                      fill="none"
                      stroke="var(--primary)"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="text-[10px] font-semibold text-on-surface-variant">
                    {t('teacherHome.last7Days')}
                  </span>
                </div>
              </div>

              <CardInset className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    haptic?.selection?.()
                    navigate('/teacher/finance')
                  }}
                  className="m3-press flex-1 text-left min-w-0 rounded-md"
                >
                  <p className="text-m3-label-sm text-on-surface-variant truncate">
                    {t('teacherHome.expected')}
                  </p>
                  <p className="text-m3-title-sm text-on-surface tabular-nums truncate mt-0.5">
                    {formatUZS(debtThisMonth, false, lang)}
                  </p>
                </button>
                <span className="w-px h-9 bg-outline-variant/60 shrink-0" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => {
                    haptic?.selection?.()
                    navigate('/teacher/finance')
                  }}
                  className="m3-press flex-1 text-left min-w-0 rounded-md"
                >
                  <p className="text-m3-label-sm text-on-surface-variant truncate">
                    {t('teacherHome.debtors')}
                  </p>
                  <p className={`text-m3-title-sm tabular-nums truncate mt-0.5 ${unpaidThisMonth.length > 0 ? 'text-error' : 'text-on-surface'}`}>
                    {t('common.paymentsCount', { count: unpaidThisMonth.length })}
                  </p>
                </button>
              </CardInset>

              <SplitButton
                className="w-full"
                icon={CheckCircle2}
                label={
                  primaryTodaySession
                    ? t('teacherHome.markAttendance')
                    : t('teacherHome.openScheduleCta')
                }
                menuLabel={t('teacherHome.moreActions')}
                onClick={() => {
                  haptic?.medium?.()
                  if (primaryTodaySession) {
                    setQuickAttendanceSession(primaryTodaySession)
                  } else {
                    navigate('/teacher/schedule')
                  }
                }}
                menuItems={primaryActionMenu}
              />
            </Card>

            {/* Overdue sessions warning */}
            {dash?.overdueSessions?.length > 0 && (
              <section className="m3-banner-warning stagger-item">
                <h2 className="text-m3-title-sm flex items-center gap-2">
                  <AlertTriangle size={18} className="shrink-0" aria-hidden="true" />
                  <span>{t('teacherHome.overdueLessons')}</span>
                </h2>
                <div className="space-y-2">
                  {dash.overdueSessions.map((session) => {
                    const isBusy = busySessionId === session.id
                    return (
                      <div
                        key={session.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-surface-container/80 p-3 min-w-0"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-m3-body-md font-semibold text-on-surface truncate">
                            {session.groups?.name}
                          </p>
                          <p className="text-m3-body-sm text-on-surface-variant">
                            {formatZonedDate(session.scheduled_at, lang, { day: 'numeric', month: 'short' })}
                            {' · '}
                            {formatZonedTime(session.scheduled_at, lang)}
                            {session.status === 'pending_review' ? ` · ${t('common.pendingReview')}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            variant="tonal"
                            size="sm"
                            loading={isBusy}
                            disabled={Boolean(busySessionId) && !isBusy}
                            onClick={() => handleOverdueAction(session.id, 'done')}
                          >
                            {session.status === 'pending_review' ? t('common.confirm') : t('common.done')}
                          </Button>
                          <button
                            type="button"
                            disabled={Boolean(busySessionId)}
                            onClick={() => handleOverdueAction(session.id, 'delete')}
                            aria-label={t('teacherHome.deleteLesson')}
                            className="m3-btn-icon !bg-transparent text-error"
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            {/* Today's Lessons — 1 tap opens QuickAttendanceSheet */}
            <section className="stagger-item">
              <div className="section-header">
                <h2 className="section-title">{t('teacherHome.today')}</h2>
                <Button
                  variant="text"
                  size="sm"
                  onClick={() => {
                    haptic?.selection?.()
                    navigate('/teacher/schedule')
                  }}
                >
                  {t('teacherHome.schedule')}
                </Button>
              </div>

              {dash?.todaySessions?.length > 0 ? (
                <ListGroup>
                  {dash.todaySessions.map((session) => (
                    <ListGroupItem
                      key={session.id}
                      as="button"
                      type="button"
                      interactive
                      onClick={() => {
                        haptic?.selection?.()
                        setQuickAttendanceSession(session)
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar name={session.group?.name || '?'} size="md" />
                        <div className="min-w-0 flex-1">
                          <p className="text-m3-body-md font-semibold text-on-surface truncate">
                            {session.group?.name}
                          </p>
                          <p className="text-m3-body-sm text-on-surface-variant truncate tabular-nums">
                            {formatZonedTime(session.scheduled_at, lang)}
                            {session.group?.subject ? ` · ${session.group.subject}` : ''}
                          </p>
                        </div>
                        <span className={getSessionBadgeClass(session.status)}>
                          {session.status === 'done' ? <CheckCircle2 size={12} /> : null}
                          {getSessionStatusLabel(session.status)}
                        </span>
                      </div>
                    </ListGroupItem>
                  ))}
                </ListGroup>
              ) : (
                <Card>
                  <EmptyState
                    icon={CalendarDays}
                    title={t('teacherHome.noLessonsToday')}
                    action={(
                      <Button
                        variant="tonal"
                        size="sm"
                        onClick={() => {
                          haptic?.selection?.()
                          navigate('/teacher/schedule')
                        }}
                      >
                        {t('teacherHome.addLesson')}
                      </Button>
                    )}
                  />
                </Card>
              )}
            </section>

            {/* Debtors — quick remind & mark paid directly on dashboard */}
            <section className="stagger-item">
              <div className="section-header">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="section-title truncate">
                    {t('teacherHome.debtors')}
                  </h2>
                  {allUnpaidPayments.length > 0 && (
                    <span className="badge-debt tabular-nums">
                      {formatUZS(totalDebtAll, true, lang)}
                    </span>
                  )}
                </div>
                <Button
                  variant="text"
                  size="sm"
                  onClick={() => {
                    haptic?.selection?.()
                    navigate('/teacher/finance')
                  }}
                >
                  {t('common.viewAll')}
                </Button>
              </div>

              {paymentsError ? (
                <Banner
                  variant="error"
                  icon={AlertCircle}
                  title={t('teacherHome.loadPaymentsError')}
                  actionLabel={t('common.retry')}
                  onAction={() => refetchPayments()}
                />
              ) : loadingPayments && !payments ? (
                <div className="space-y-1">
                  <div className="m3-skeleton h-16 w-full rounded-xl" />
                  <div className="m3-skeleton h-16 w-full rounded-xl" />
                </div>
              ) : allUnpaidPayments.length === 0 ? (
                <Card>
                  <EmptyState
                    icon={CheckCircle2}
                    title={t('teacherHome.noDebtors')}
                    description={t('teacherHome.allPaid')}
                  />
                </Card>
              ) : (
                <ListGroup>
                  {allUnpaidPayments.slice(0, 4).map((payment) => {
                    const studentName = `${payment.student?.first_name || ''} ${payment.student?.last_name || ''}`.trim() || t('common.noName')
                    const isReminding = busyPaymentId === payment.id
                    const isPaying = payingPaymentId === payment.id
                    return (
                      <ListGroupItem key={payment.id} className="flex items-center gap-3 min-w-0">
                        <Avatar name={studentName} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="text-m3-body-md font-semibold text-on-surface truncate">
                            {studentName}
                          </p>
                          <p className="text-m3-body-sm text-error font-semibold tabular-nums truncate">
                            {formatUZS(payment.amount, false, lang)}
                            {payment.group?.name ? ` · ${payment.group.name}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isReminding || isPaying}
                            aria-label={t('common.remind')}
                            onClick={() => handleRemindPayment(payment)}
                            className="m3-btn-icon bg-secondary-container text-on-secondary-container"
                          >
                            {isReminding ? <RefreshCw size={18} className="animate-spin" /> : <Bell size={18} />}
                          </button>
                          <button
                            type="button"
                            disabled={isReminding || isPaying}
                            aria-label={t('teacherHome.markPaid')}
                            onClick={() => handleQuickMarkPaid(payment)}
                            className="m3-btn-icon bg-success-container text-on-success-container"
                          >
                            {isPaying ? <RefreshCw size={18} className="animate-spin" /> : <Check size={18} strokeWidth={2.5} />}
                          </button>
                        </div>
                      </ListGroupItem>
                    )
                  })}
                </ListGroup>
              )}
            </section>

            {/* Recent Groups */}
            <section className="stagger-item">
              <div className="section-header">
                <h2 className="section-title">{t('teacherHome.recentGroups')}</h2>
                <Button
                  variant="text"
                  size="sm"
                  onClick={() => {
                    haptic?.selection?.()
                    navigate('/teacher/groups')
                  }}
                >
                  {t('teacherHome.allGroups')}
                </Button>
              </div>

              {loadingGroups && !groups ? (
                <div className="space-y-1">
                  <div className="m3-skeleton h-16 w-full rounded-xl" />
                  <div className="m3-skeleton h-16 w-full rounded-xl" />
                </div>
              ) : recentGroups.length > 0 ? (
                <ListGroup>
                  {recentGroups.map((group) => (
                    <ListGroupItem
                      key={group.id}
                      as="button"
                      type="button"
                      interactive
                      onClick={() => {
                        haptic?.selection?.()
                        navigate(`/teacher/groups/${group.id}`)
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar name={group.name} size="md" color={group.color} />
                        <div className="min-w-0 flex-1">
                          <p className="text-m3-body-md font-semibold text-on-surface truncate">
                            {group.name}
                          </p>
                          <p className="text-m3-body-sm text-on-surface-variant truncate">
                            {group.subject} · {group.group_members?.[0]?.count ?? 0} {t('common.studentShort')}
                          </p>
                        </div>
                        <span className={`${getPaidBadgeClass(group.paidPercent ?? 0)} tabular-nums`}>
                          {group.paidPercent ?? 0}%
                        </span>
                      </div>
                    </ListGroupItem>
                  ))}
                </ListGroup>
              ) : (
                <Card>
                  <EmptyState
                    icon={Layers}
                    title={t('teacherHome.noGroups')}
                    action={(
                      <Button variant="tonal" size="sm" onClick={() => setShowCreate(true)}>
                        <Plus size={16} />
                        {t('teacherHome.createGroup')}
                      </Button>
                    )}
                  />
                </Card>
              )}
            </section>

            {/* Attendance ring summary card */}
            <Card
              as="button"
              type="button"
              interactive
              onClick={() => {
                haptic?.selection?.()
                setShowAttendanceSummary(true)
              }}
              className="stagger-item w-full text-left"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="relative w-16 h-16 shrink-0">
                  <svg viewBox="0 0 36 36" className="w-16 h-16 -rotate-90" aria-hidden="true">
                    <path
                      d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3.2"
                      className="text-surface-highest"
                    />
                    <path
                      d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3.2"
                      className={attStrokeClass}
                      strokeDasharray={`${attPct}, 100`}
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center text-m3-title-sm text-on-surface tabular-nums">
                    {attPct}%
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-m3-title-sm text-on-surface capitalize truncate">
                    {t('teacherHome.attendanceMonth', { month: attendanceMonthName })}
                  </p>
                  <p className="text-m3-body-sm text-on-surface-variant mt-0.5 text-balance-safe">
                    {dash?.attendanceTotalRecords > 0
                      ? t('teacherHome.attendanceMarks', { present: dash.attendancePresent, total: dash.attendanceTotalRecords })
                      : t('teacherHome.noAttendanceMonth')}
                  </p>
                </div>
                <ChevronRight size={20} className="text-on-surface-variant shrink-0" aria-hidden="true" />
              </div>
            </Card>

            {/* Upcoming homeworks */}
            <section className="stagger-item">
              <div className="section-header">
                <h2 className="section-title">
                  {t('teacherHome.upcomingHomework')}
                </h2>
              </div>
              {dash?.upcomingHomeworks?.length > 0 ? (
                <ListGroup>
                  {dash.upcomingHomeworks.map((hw) => (
                    <ListGroupItem
                      key={hw.id}
                      as="button"
                      type="button"
                      interactive
                      onClick={() => {
                        haptic?.selection?.()
                        setSelectedHomework(hw)
                      }}
                    >
                      <ListRow
                        className="!py-0.5"
                        leading={(
                          <div className="w-10 h-10 rounded-lg bg-tertiary-container text-on-tertiary-container flex items-center justify-center shrink-0">
                            <BookOpen size={18} aria-hidden="true" />
                          </div>
                        )}
                        title={hw.title}
                        subtitle={hw.group?.name}
                        trailing={(
                          <span className="badge-debt tabular-nums">
                            <Clock size={11} />
                            {formatZonedDate(hw.due_at, lang, { day: 'numeric', month: 'short' })}
                          </span>
                        )}
                        showChevron
                      />
                    </ListGroupItem>
                  ))}
                </ListGroup>
              ) : (
                <Card>
                  <EmptyState
                    icon={BookOpen}
                    title={t('teacherHome.noHomeworkDue')}
                  />
                </Card>
              )}
            </section>
          </div>
        )}
      </div>

      <FabMenu
        actions={fabActions}
        label={t('teacherHome.quickActions')}
        closeLabel={t('teacherHome.closeMenu')}
        haptic={haptic}
      />

      <CreateGroupSheet
        isOpen={showCreate}
        onClose={() => setShowCreate(false)}
        telegramId={telegramId}
        haptic={haptic}
        onCreated={async (group) => {
          if (group?.id) navigate(`/teacher/groups/${group.id}`)
          else navigate('/teacher/groups')
        }}
      />

      <QuickAttendanceSheet
        session={quickAttendanceSession}
        onClose={() => setQuickAttendanceSession(null)}
        onSaved={() => refetchDash()}
        haptic={haptic}
      />

      <AttendanceSummarySheet
        isOpen={showAttendanceSummary}
        onClose={() => setShowAttendanceSummary(false)}
        groups={groups}
        groupAttendance={dash?.groupAttendance}
        attendanceMonth={attendanceMonth}
        attendanceYear={attendanceYear}
        onChangeMonth={(m, y) => {
          setAttendanceMonth(m)
          setAttendanceYear(y)
        }}
        haptic={haptic}
      />

      <BottomSheet
        isOpen={Boolean(selectedHomework)}
        onClose={() => setSelectedHomework(null)}
        title={t('teacherHome.homeworkDetails')}
      >
        {selectedHomework && (
          <div className="space-y-4">
            <div className="space-y-2">
              <h3 className="m3-title-lg">{selectedHomework.title}</h3>
              <div className="flex flex-wrap items-center gap-2 text-m3-body-sm text-on-surface-variant">
                <span className="inline-flex items-center gap-1 font-semibold text-primary">
                  <Users size={14} /> {selectedHomework.group?.name}
                </span>
                {selectedHomework.due_at && (
                  <span className="badge-debt tabular-nums">
                    <Clock size={12} />
                    {formatZonedDate(selectedHomework.due_at, lang, { day: 'numeric', month: 'long' })}
                  </span>
                )}
              </div>
            </div>

            <CardInset className="space-y-1">
              <p className="text-m3-label-sm text-on-surface-variant uppercase">
                {t('teacherHome.description')}
              </p>
              <p className="text-m3-body-md text-on-surface whitespace-pre-wrap leading-relaxed">
                {selectedHomework.description || t('teacherHome.noDescription')}
              </p>
            </CardInset>

            <Button
              className="w-full"
              onClick={() => {
                const gid = selectedHomework.group_id || selectedHomework.group?.id
                setSelectedHomework(null)
                navigate(gid ? `/teacher/groups/${gid}` : '/teacher/groups')
              }}
            >
              <span>{t('teacherHome.goToGroup')}</span>
              <ArrowRight size={18} />
            </Button>
          </div>
        )}
      </BottomSheet>

      <BottomNav role="teacher" />
    </div>
  )
}
