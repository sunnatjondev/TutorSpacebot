import { useState, useMemo } from 'react'
import { BookOpen, Wallet, CalendarDays, Users, Sparkles, ChevronRight, Clock } from 'lucide-react'
import { BottomNav } from '../../components/layout/BottomNav'
import { Avatar } from '../../components/ui/Avatar'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useTelegram } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { formatUZS } from '../../utils/currency'
import { formatZonedDate, formatZonedTime, getZonedMonthLabel, getZonedWeekStartKey } from '../../utils/timezone'
import { useParentChildren, useStudentDashboard, useStudentHomework, useStudentSchedule, useStudentPayments } from '../../hooks/api/useStudent'

export default function ParentDashboard() {
  const { user, haptic } = useTelegram()
  const { t, lang } = useI18n()
  const [demoMode, setDemoMode] = useState(false)

  // 1. Fetch connected children
  const { data: realChildren, isLoading: loadingChildren, isError: childrenError, error: childrenLoadError, refetch: refetchChildren, isFetching: fetchingChildren } = useParentChildren(user?.id)

  const children = useMemo(() => {
    if (realChildren && realChildren.length > 0) return realChildren
    if (demoMode) {
      return [{
        id: 'demo-child-1',
        first_name: t('parent.demoFirstName'),
        last_name: t('parent.demoLastName'),
        username: 'aziz_k'
      }]
    }
    return []
  }, [realChildren, demoMode, t])

  const [selectedChildId, setSelectedChildId] = useState(null)
  const [demoNow] = useState(() => Date.now())

  const resolvedChildId = (selectedChildId && children.some((c) => c.id === selectedChildId))
    ? selectedChildId
    : (children[0]?.id || null)

  const selectedChild = useMemo(() => {
    return (children || []).find(c => c.id === resolvedChildId)
  }, [children, resolvedChildId])

  // Week start for Schedule (Monday of current week)
  const weekStartKey = useMemo(() => getZonedWeekStartKey(new Date()), [])

  // 2. Fetch data for selected child
  const isDemo = demoMode && (!realChildren || realChildren.length === 0)
  const { data: realDash, isError: dashError, error: dashErr, refetch: refetchDash, isFetching: fetchingDash } = useStudentDashboard(user?.id, isDemo ? null : resolvedChildId)
  const { data: realHomeworks, isLoading: loadingHw, isError: hwError, error: hwErr, refetch: refetchHw, isFetching: fetchingHw } = useStudentHomework(user?.id, isDemo ? null : resolvedChildId)
  const { data: realPayments, isLoading: loadingPayments, isError: payError, error: payErr, refetch: refetchPay, isFetching: fetchingPay } = useStudentPayments(user?.id, isDemo ? null : resolvedChildId)
  const { data: realSessions, isLoading: loadingSchedule, isError: schedError, error: schedErr, refetch: refetchSched, isFetching: fetchingSched } = useStudentSchedule(user?.id, weekStartKey, isDemo ? null : resolvedChildId)

  const dash = isDemo ? {
    attendance: 94,
    balance: 0,
    homeworkCount: 2,
    homeworkOverdue: 0,
    nextLesson: {
      scheduled_at: new Date(demoNow + 3600000 * 3).toISOString(),
      group: {
        subject: t('parent.demoSubject'),
        teacher: { first_name: 'Sunnatjon', last_name: 'Dev' }
      }
    }
  } : realDash

  const homeworks = isDemo ? [
    {
      id: 'demo-hw-1',
      status: 'done',
      homework: {
        title: t('parent.demoHw1Title'),
        description: t('parent.demoHw1Desc'),
        due_at: new Date(demoNow + 86400000).toISOString(),
        group: { subject: t('parent.demoMath') }
      }
    },
    {
      id: 'demo-hw-2',
      status: 'pending',
      homework: {
        title: t('parent.demoHw2Title'),
        description: t('parent.demoHw2Desc'),
        due_at: new Date(demoNow + 86400000 * 2).toISOString(),
        group: { subject: t('parent.demoPhysics') }
      }
    }
  ] : realHomeworks

  const payments = isDemo ? [
    {
      id: 'demo-pay-1',
      status: 'paid',
      amount: 450000,
      period_month: '09',
      period_year: 2026,
      group: { name: t('parent.demoGroup'), subject: t('parent.demoMath') }
    }
  ] : realPayments

  const sessions = isDemo ? [
    {
      id: 'demo-s-1',
      scheduled_at: new Date(demoNow + 3600000 * 3).toISOString(),
      duration_min: 90,
      status: 'upcoming',
      group: { name: t('parent.demoGroup'), subject: t('parent.demoMath') },
      attendance: [{ student_id: 'demo-child-1', present: true }]
    }
  ] : realSessions

  const [activeSubTab, setActiveSubTab] = useState('summary') // 'summary' | 'schedule' | 'payments' | 'homework'

  const attendance = dash?.attendance ?? 0
  const balance = dash?.balance ?? 0
  const hwCount = dash?.homeworkCount ?? 0
  const hwOverdue = dash?.homeworkOverdue ?? 0
  const nextLesson = dash?.nextLesson

  const childName = selectedChild 
    ? `${selectedChild.first_name} ${selectedChild.last_name || ''}`.trim()
    : t('parent.childFallback')

  if (loadingChildren && !demoMode) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-lowest">
        <div className="flex flex-col items-center gap-5">
          <div className="h-10 w-10 rounded-full border-[3px] border-surface-container-highest border-t-brand animate-spin" />
          <p className="m3-label text-on-surface-variant font-medium animate-pulse">{t('common.loading')}</p>
        </div>
      </div>
    )
  }

  if (childrenError && !demoMode) {
    return (
      <div className="flex min-h-screen flex-col bg-surface-lowest px-4 pt-12 pb-24">
        <QueryErrorState
          title={t('parent.loadError')}
          error={childrenLoadError}
          onRetry={refetchChildren}
          retrying={fetchingChildren}
        />
        <BottomNav role="parent" />
      </div>
    )
  }

  // If parent has no linked children yet
  if (!children || children.length === 0) {
    return (
      <div className="flex min-h-screen flex-col bg-surface-lowest">
        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center space-y-6">
          <div className="w-16 h-16 rounded-full bg-brand/10 flex items-center justify-center text-primary shadow-glow-sm">
            <Users size={32} />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-extrabold text-on-surface">
              {t('parent.linkChildTitle')}
            </h1>
            <p className="text-on-surface-variant text-xs max-w-xs leading-relaxed">
              {t('parent.linkChildHint')}
            </p>
          </div>

          <button
            onClick={() => {
              haptic?.medium?.()
              setDemoMode(true)
            }}
            className="w-full max-w-xs py-3.5 px-4 rounded-2xl bg-brand text-on-primary font-bold text-sm shadow-glow-sm active:scale-95 transition-[transform,background-color,color,border-color,opacity] flex items-center justify-center gap-2"
          >
            <Sparkles size={16} />
            <span>{t('parent.enableDemo')}</span>
          </button>
        </div>
        <BottomNav role="parent" />
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface-lowest">
      <div className="page-wrapper px-4 pt-6 pb-24 space-y-4">
        {/* Child Selector Header */}
        <div className="animate-slide-down flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-extrabold text-on-surface">
              {t('parent.title')}
            </h1>
            <p className="text-xs text-on-surface-variant mt-0.5">
              {t('parent.subtitle')}
            </p>
            {isDemo && (
              <button
                type="button"
                onClick={() => {
                  haptic?.light?.()
                  setDemoMode(false)
                  setSelectedChildId(null)
                }}
                className="mt-2 text-xs font-bold text-primary"
              >
                {t('parent.exitDemo')}
              </button>
            )}
          </div>
          {children.length > 1 && (
            <div className="flex items-center gap-1 bg-surface-high/30 rounded-full p-1 border border-[#8b5cf6]/25 dark:border-[#a855f7]/25">
              {children.map(c => {
                const isSel = c.id === resolvedChildId
                return (
                  <button
                    key={c.id}
                    onClick={() => {
                      haptic?.selection()
                      setSelectedChildId(c.id)
                    }}
                    className={`px-3 py-1 rounded-full text-xs font-bold transition-colors ${
                      isSel ? 'bg-brand text-on-primary shadow-m3-elevation-1' : 'text-on-surface-variant'
                    }`}
                  >
                    {c.first_name}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Selected Child Info Banner */}
        <div className="flex items-center gap-3 bg-surface-high/20 rounded-[24px] p-4 border border-[#8b5cf6]/25 dark:border-[#a855f7]/25">
          <Avatar name={childName} size="md" />
          <div>
            <p className="font-bold text-on-surface text-base">{childName}</p>
            {selectedChild?.username && <p className="text-xs text-on-surface-variant">@{selectedChild.username}</p>}
          </div>
        </div>

        {!isDemo && (dashError || hwError || payError || schedError) && (
          <QueryErrorState
            compact
            error={dashErr || hwErr || payErr || schedErr}
            retrying={fetchingDash || fetchingHw || fetchingPay || fetchingSched}
            onRetry={() => {
              if (dashError) refetchDash()
              if (hwError) refetchHw()
              if (payError) refetchPay()
              if (schedError) refetchSched()
            }}
          />
        )}

        {/* Navigation Tabs (Summary | Schedule | Homework | Payments) */}
        <div className="flex gap-1 bg-surface-high/40 rounded-[20px] p-1.5 border border-[#8b5cf6]/25 dark:border-[#a855f7]/25">
          {[
            { key: 'summary', label: t('parent.tabSummary') },
            { key: 'schedule', label: t('parent.tabSchedule') },
            { key: 'homework', label: t('parent.tabHomework') },
            { key: 'payments', label: t('parent.tabPayments') }
          ].map(tab => {
            const isAct = activeSubTab === tab.key
            return (
              <button
                key={tab.key}
                onClick={() => {
                  haptic?.selection()
                  setActiveSubTab(tab.key)
                }}
                className={`flex-1 py-2 text-center text-xs font-bold rounded-[16px] transition-colors duration-200 ${
                  isAct ? 'bg-surface text-primary shadow-m3-elevation-1' : 'text-on-surface-variant hover:bg-surface/30'
                }`}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        {/* Dynamic Sub-Tab Rendering */}
        {activeSubTab === 'summary' && (
          <div className="space-y-4 animate-fade-in">
            {/* Next Lesson Hero Card */}
            <div
              className="stagger-item m3-card !p-5 bg-gradient-to-br from-[#8b5cf6]/20 via-surface-container to-surface-container border border-[#8b5cf6]/35 dark:border-[#a855f7]/35 cursor-pointer active:scale-[0.98] transition-[transform,background-color,color,border-color,opacity] duration-200 shadow-sm"
              onClick={() => {
                haptic?.light()
                setActiveSubTab('schedule')
              }}
            >
              <div className="mb-3 flex items-center justify-between">
                <span className="rounded-full bg-primary/20 text-primary px-3 py-1 text-[11px] font-bold tracking-wider uppercase border border-[#8b5cf6]/35 dark:border-[#a855f7]/35 flex items-center gap-1.5">
                  <Sparkles size={12} />
                  <span>{t('parent.nextLesson')}</span>
                </span>
                {nextLesson?.scheduled_at ? (
                  <span className="rounded-full bg-surface-high px-2.5 py-0.5 text-xs font-semibold text-on-surface flex items-center gap-1">
                    <Clock size={12} className="text-primary" />
                    <span>
                      {formatZonedTime(nextLesson.scheduled_at, lang)}
                    </span>
                  </span>
                ) : null}
              </div>

              <h2 className="mb-3 truncate text-xl font-extrabold leading-tight text-on-surface">
                {nextLesson?.group?.subject || t('parent.noLessons')}
              </h2>

              {nextLesson?.group?.teacher ? (
                <div className="flex items-center justify-between pt-2 border-t border-[#8b5cf6]/20">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar name={nextLesson.group.teacher.first_name} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-on-surface">
                        {nextLesson.group.teacher.first_name} {nextLesson.group.teacher.last_name || ''}
                      </p>
                      <p className="text-[10px] text-on-surface-variant">
                        {t('parent.teacher')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 text-primary text-xs font-bold shrink-0">
                    <span>{t('parent.lessons')}</span>
                    <ChevronRight size={14} />
                  </div>
                </div>
              ) : (
                <p className="text-xs text-on-surface-variant pt-1">
                  {t('parent.openSchedule')}
                </p>
              )}
            </div>

            {/* 3-Column Metrics Grid */}
            <div className="grid grid-cols-3 gap-2.5 stagger-item">
              <div className="m3-card !border-[#8b5cf6]/25 dark:!border-[#a855f7]/25 flex flex-col items-center justify-center px-1.5 py-3 text-center overflow-hidden">
                <span className="text-[10px] font-bold text-on-surface-variant uppercase tracking-tight truncate max-w-full px-0.5">{t('studentHome.attendance')}</span>
                <span className={`text-xl font-extrabold mt-1.5 ${
                  attendance >= 80 ? 'text-paid-green' : attendance > 0 ? 'text-amber-400' : 'text-on-surface-variant/70'
                }`}>
                  {attendance > 0 ? `${attendance}%` : '—'}
                </span>
                <span className="text-[9px] text-on-surface-variant/70 mt-0.5 truncate max-w-full">{t('parent.attendance')}</span>
              </div>

              <div className="m3-card !border-[#8b5cf6]/25 dark:!border-[#a855f7]/25 flex flex-col items-center justify-center px-1.5 py-3 text-center overflow-hidden">
                <span className="text-[10px] font-bold text-on-surface-variant uppercase tracking-tight truncate max-w-full px-0.5">{t('parent.homeworkShort')}</span>
                <span className="text-xl font-extrabold text-on-surface mt-1.5">{hwCount}</span>
                <span className={`text-[9px] mt-0.5 font-semibold truncate max-w-full ${hwOverdue > 0 ? 'text-debt-red' : 'text-on-surface-variant/70'}`}>
                  {hwOverdue > 0 ? t('parent.homeworkDebt', { count: hwOverdue }) : t('parent.homeworkActive')}
                </span>
              </div>

              <div
                className="m3-card !border-[#8b5cf6]/25 dark:!border-[#a855f7]/25 flex flex-col items-center justify-center px-1.5 py-3 text-center cursor-pointer active:scale-95 transition-transform overflow-hidden"
                onClick={() => {
                  haptic?.light()
                  setActiveSubTab('payments')
                }}
              >
                <span className="text-[10px] font-bold text-on-surface-variant uppercase tracking-tight truncate max-w-full px-0.5">{t('studentHome.balance')}</span>
                <span className={`text-[11px] font-extrabold mt-1.5 leading-tight break-words max-w-full px-0.5 ${
                  balance < 0 ? 'text-debt-red' : balance > 0 ? 'text-paid-green' : 'text-on-surface'
                }`}>
                  {formatUZS(balance, true, lang)}
                </span>
                <span className="text-[9px] text-primary font-semibold mt-0.5 flex items-center gap-0.5">
                  <span>{t('parent.paymentShort')}</span>
                  <ChevronRight size={9} />
                </span>
              </div>
            </div>
          </div>
        )}

        {activeSubTab === 'schedule' && (
          <div className="space-y-3 animate-fade-in">
            <h3 className="m3-title-md !font-sans !text-base">{t('parent.scheduleTitle')}</h3>
            {loadingSchedule ? (
              <p className="py-8 text-center text-xs text-on-surface-variant">{t('common.loading')}</p>
            ) : !sessions || sessions.length === 0 ? (
              <div className="m3-card py-8 text-center text-on-surface-variant">
                <CalendarDays size={32} className="mx-auto text-on-surface-variant/40 mb-3" />
                <p className="text-sm">{t('parent.scheduleEmpty')}</p>
              </div>
            ) : (
              <div className="space-y-3">
                {sessions.map(s => {
                  const dayName = formatZonedDate(s.scheduled_at, lang, { weekday: 'long' })
                  const dateStr = formatZonedDate(s.scheduled_at, lang, { day: 'numeric', month: 'short' })
                  const timeStr = formatZonedTime(s.scheduled_at, lang)
                  const isAttended = s.attendance?.some(a => a.student_id === resolvedChildId && a.present)
                  
                  return (
                    <div key={s.id} className="m3-card p-4 border border-[#8b5cf6]/25 dark:border-[#a855f7]/25 flex justify-between items-center">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-primary tracking-wider bg-brand/10 px-2 py-0.5 rounded-full">{dayName}, {dateStr}</span>
                        <h4 className="font-bold text-on-surface text-base mt-1.5">{s.group?.subject || t('studentHome.otherSubject')}</h4>
                        <p className="text-xs text-on-surface-variant mt-0.5 flex items-center gap-1">
                          <Users size={12} className="text-primary shrink-0" />
                          <span>{s.group?.name}</span>
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-extrabold text-on-surface text-base">{timeStr}</p>
                        <span className={`text-[10px] font-bold uppercase tracking-wider block mt-1 ${isAttended ? 'text-paid-green bg-paid-green/10' : 'text-on-surface-variant bg-surface-high'} px-2 py-0.5 rounded-full`}>
                          {isAttended ? t('parent.attended') : t('parent.absentOrUpcoming')}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {activeSubTab === 'homework' && (
          <div className="space-y-3 animate-fade-in">
            <h3 className="m3-title-md !font-sans !text-base">{t('parent.homeworkTitle')}</h3>
            <p className="text-[11px] text-on-surface-variant">{t('parent.homeworkReadOnly')}</p>
            {loadingHw ? (
              <p className="py-8 text-center text-xs text-on-surface-variant">{t('common.loading')}</p>
            ) : !homeworks || homeworks.length === 0 ? (
              <div className="m3-card py-8 text-center text-on-surface-variant">
                <BookOpen size={32} className="mx-auto text-on-surface-variant/40 mb-3" />
                <p className="text-sm">{t('parent.homeworkEmpty')}</p>
              </div>
            ) : (
              <div className="space-y-3">
                {homeworks.map(hw => {
                  const done = hw.status === 'done' || hw.status === 'graded'
                  const due = hw.homework?.due_at
                    ? formatZonedDate(hw.homework.due_at, lang, { month: 'short', day: 'numeric' })
                    : '-'
                  
                  return (
                    <div key={hw.id} className="m3-card p-4 border border-[#8b5cf6]/25 dark:border-[#a855f7]/25 flex justify-between items-center">
                      <div className="min-w-0 flex-1 pr-2">
                        <span className="text-[10px] font-bold text-on-surface-variant bg-surface-high px-2.5 py-0.5 rounded-full">{hw.homework?.group?.subject || t('parent.homeworkFallback')}</span>
                        <h4 className="font-bold text-on-surface text-sm truncate mt-1.5">{hw.homework?.title || '-'}</h4>
                        {hw.homework?.description && <p className="text-xs text-on-surface-variant truncate mt-0.5">{hw.homework.description}</p>}
                        <span className="text-[10px] text-on-surface-variant block mt-1">{t('parent.due')}: <b>{due}</b></span>
                      </div>
                      <div className="shrink-0 flex items-center gap-2">
                        {done ? (
                          <span className="text-[10px] font-bold text-paid-green bg-paid-green/10 px-2 py-1 rounded-full uppercase tracking-wider">
                            {t('parent.done')}
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-debt-red bg-debt-red/10 px-2 py-1 rounded-full uppercase tracking-wider">
                            {t('parent.notDone')}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {activeSubTab === 'payments' && (
          <div className="space-y-3 animate-fade-in">
            <h3 className="m3-title-md !font-sans !text-base">{t('parent.paymentsTitle')}</h3>
            {loadingPayments ? (
              <p className="py-8 text-center text-xs text-on-surface-variant">{t('common.loading')}</p>
            ) : !payments || payments.length === 0 ? (
              <div className="m3-card py-8 text-center text-on-surface-variant">
                <Wallet size={32} className="mx-auto text-on-surface-variant/40 mb-3" />
                <p className="text-sm">{t('parent.paymentsEmpty')}</p>
              </div>
            ) : (
              <div className="space-y-3">
                {payments.map(p => {
                  const paid = p.status === 'paid'
                  return (
                    <div key={p.id} className="m3-card p-4 border border-[#8b5cf6]/25 dark:border-[#a855f7]/25 flex justify-between items-center">
                      <div>
                        <span className="text-[10px] font-bold text-on-surface-variant bg-surface-high px-2 py-0.5 rounded-full">
                          {getZonedMonthLabel(p.period_month, lang, 'short')} {p.period_year}
                        </span>
                        <h4 className="font-bold text-on-surface text-sm mt-1.5">{p.group?.subject || t('studentFinance.lessonPayment')}</h4>
                        <p className="text-xs text-on-surface-variant mt-0.5 flex items-center gap-1">
                          <Users size={12} className="text-primary shrink-0" />
                          <span>{p.group?.name}</span>
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-extrabold text-on-surface text-base">{formatUZS(p.amount, false, lang)}</p>
                        <span className={`text-[10px] font-bold uppercase tracking-wider block mt-1.5 ${paid ? 'text-paid-green bg-paid-green/10' : 'text-debt-red bg-debt-red/10'} px-2 py-0.5 rounded-full`}>
                          {paid ? t('parent.paid') : t('parent.unpaid')}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>
      <BottomNav role="parent" />
    </div>
  )
}
