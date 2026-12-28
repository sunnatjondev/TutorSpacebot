import { TrendingUp, Users, CalendarDays, AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react'
import { useTeacherAnalytics } from '../../../hooks/api/useTeacher'
import { formatUZS } from '../../../utils/currency'

export function AnalyticsPanel({ telegramId, t, lang }) {
  const { data: analytics, isLoading, error, refetch } = useTeacherAnalytics(telegramId)

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="m3-skeleton h-56 w-full rounded-card" />
        <div className="m3-skeleton h-32 w-full rounded-card" />
        <div className="m3-skeleton h-44 w-full rounded-card" />
      </div>
    )
  }

  if (!analytics?.ok) {
    return (
      <div className="m3-card p-6 text-center space-y-3">
        <p className="text-error font-semibold">{t('teacherAnalytics.loadError')}</p>
        {error?.message && (
          <p className="text-xs text-on-surface-variant bg-surface-high p-3 rounded-xl break-all">
            {error.message}
          </p>
        )}
        <button
          type="button"
          onClick={() => refetch()}
          className="m3-btn-sm-filled px-5"
        >
          {t('common.retry')}
        </button>
      </div>
    )
  }

  const { revenueData = [], studentData = [], attendanceByDay = {}, topDebtors = [] } = analytics

  const getMonthLabel = (mStr) => {
    const idx = parseInt(mStr, 10)
    if (idx < 1 || idx > 12) return mStr
    return t(`teacherAnalytics.monthsShort.${idx}`)
  }

  const maxRevenue = Math.max(...revenueData.map((d) => Math.max(d.earned || 0, d.expected || 0)), 1)
  const maxStudents = Math.max(...studentData.map((d) => d.newStudents || 0), 1)
  const totalNew = studentData.reduce((sum, d) => sum + (d.newStudents || 0), 0)

  const daysOfWeek = [
    t('days.SUN'),
    t('days.MON'),
    t('days.TUE'),
    t('days.WED'),
    t('days.THU'),
    t('days.FRI'),
    t('days.SAT'),
  ]

  const totalPoints = studentData.length || 6
  const viewBoxW = 320
  const viewBoxH = 120
  const padX = 24
  const padBottom = 25
  const padTop = 32
  const availW = viewBoxW - padX * 2
  const availH = viewBoxH - padBottom - padTop

  const points = studentData.map((d, i) => ({
    x: padX + (i / Math.max(totalPoints - 1, 1)) * availW,
    y: viewBoxH - padBottom - ((d.newStudents || 0) / maxStudents) * availH,
    val: d.newStudents || 0,
    month: getMonthLabel(d.month),
    isCurrent: i === totalPoints - 1,
  }))

  const pathD = points.reduce((acc, pt, i, arr) => {
    if (i === 0) return `M ${pt.x},${pt.y}`
    const prev = arr[i - 1]
    const cx1 = prev.x + (pt.x - prev.x) / 2
    const cx2 = prev.x + (pt.x - prev.x) / 2
    return `${acc} C ${cx1},${prev.y} ${cx2},${pt.y} ${pt.x},${pt.y}`
  }, '')

  const areaD = points.length > 0
    ? `${pathD} L ${points[points.length - 1].x},${viewBoxH - padBottom} L ${points[0].x},${viewBoxH - padBottom} Z`
    : ''

  return (
    <div className="space-y-4">
      {/* Revenue Dynamics (6 months) */}
      <div className="m3-card stagger-item">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-8 h-8 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <TrendingUp className="w-4 h-4" />
          </div>
          <h2 className="m3-title-md text-on-surface">{t('teacherAnalytics.revenue')}</h2>
        </div>

        <div className="h-44 flex items-end justify-between gap-2.5 mt-4">
          {revenueData.map((d, i) => {
            const isCurrent = i === revenueData.length - 1
            const hasEarned = (d.earned || 0) > 0
            const hasExpected = (d.expected || 0) > 0
            const earnedHeight = hasEarned ? Math.max((d.earned / maxRevenue) * 100, 8) : 0
            const expectedHeight = hasExpected ? Math.max((d.expected / maxRevenue) * 100, 8) : 0

            return (
              <div key={i} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                <div className="w-full relative h-full flex items-end justify-center">
                  {hasExpected && (
                    <div
                      className="absolute bottom-0 w-full max-w-[26px] bg-surface-highest rounded-full transition-[height] duration-300"
                      style={{ height: `${expectedHeight}%` }}
                    />
                  )}
                  {hasEarned ? (
                    <div
                      className={`absolute bottom-0 w-full max-w-[26px] rounded-full transition-[height] duration-300 ${
                        isCurrent ? 'bg-primary' : 'bg-outline'
                      }`}
                      style={{ height: `${earnedHeight}%` }}
                    />
                  ) : (
                    <div
                      className={`w-full max-w-[26px] h-1.5 rounded-full ${
                        isCurrent ? 'bg-primary/50' : 'bg-surface-highest'
                      }`}
                    />
                  )}
                </div>
                <span className={`text-[11px] ${isCurrent ? 'text-primary font-bold' : 'text-on-surface-variant font-medium'}`}>
                  {getMonthLabel(d.month)}
                </span>
              </div>
            )
          })}
        </div>

        <div className="flex justify-center gap-6 mt-4 text-xs font-medium">
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 bg-primary rounded-full shrink-0" />
            <span className="text-on-surface-variant">{t('teacherAnalytics.paid')}</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 bg-surface-highest rounded-full shrink-0" />
            <span className="text-on-surface-variant">{t('teacherAnalytics.expected')}</span>
          </div>
        </div>
      </div>

      {/* Top Debtors */}
      <div className="m3-card stagger-item">
        <div className="flex items-center gap-2 mb-4">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              topDebtors.length > 0 ? 'bg-error-container text-on-error-container' : 'bg-success-container text-on-success-container'
            }`}
          >
            {topDebtors.length > 0 ? (
              <AlertTriangle className="w-4 h-4" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
          </div>
          <h2 className="m3-title-md text-on-surface">{t('teacherAnalytics.topDebtors')}</h2>
        </div>

        {topDebtors.length === 0 ? (
          <div className="text-center py-5 text-on-surface-variant text-sm font-medium flex items-center justify-center gap-1.5">
            <span>{t('teacherAnalytics.noDebtors')}</span>
            <Sparkles className="w-4 h-4 text-warning" />
          </div>
        ) : (
          <div className="space-y-2.5">
            {topDebtors.map((d, i) => (
              <div
                key={d.studentId || i}
                className="flex items-center justify-between p-3 rounded-2xl bg-surface-high border border-outline-variant/40"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-7 h-7 rounded-full bg-error-container text-on-error-container flex items-center justify-center text-xs font-bold shrink-0">
                    {i + 1}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-on-surface truncate">
                      {d.name || t('teacherAnalytics.studentFallback')}
                    </p>
                    <p className="text-xs text-error font-medium mt-0.5">
                      {t('teacherAnalytics.monthsDebt', { count: d.months || 1 })}
                    </p>
                  </div>
                </div>
                <p className="text-sm font-extrabold text-error tabular-nums shrink-0 ml-2">
                  -{formatUZS(d.debt, false, lang)}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Student Growth Wave Chart */}
      <div className="m3-card stagger-item">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <h2 className="m3-title-md text-on-surface truncate">{t('teacherAnalytics.studentGrowth')}</h2>
          </div>
          <span className="text-xs font-bold bg-success-container text-on-success-container px-2.5 py-1 rounded-full inline-flex items-center gap-1 shrink-0 tabular-nums">
            <Sparkles size={12} />
            {t('teacherAnalytics.totalNew', { count: totalNew })}
          </span>
        </div>

        <div className="mt-3">
          <svg viewBox={`0 0 ${viewBoxW} ${viewBoxH}`} className="w-full h-auto overflow-visible">
            <defs>
              <linearGradient id="ts-student-area-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.32" />
                <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
              </linearGradient>
            </defs>

            <line
              x1={padX}
              y1={viewBoxH - padBottom}
              x2={viewBoxW - padX}
              y2={viewBoxH - padBottom}
              stroke="var(--outline-variant)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />

            {areaD && <path d={areaD} fill="url(#ts-student-area-grad)" />}

            {pathD && (
              <path
                d={pathD}
                fill="none"
                stroke="var(--primary)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {points.map((pt, idx) => (
              <g key={idx}>
                {pt.val > 0 ? (
                  <g>
                    {pt.isCurrent && (
                      <circle cx={pt.x} cy={pt.y} r="9" fill="var(--primary)" opacity="0.22" />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r="5"
                      fill="var(--primary)"
                      stroke="var(--surface-container)"
                      strokeWidth="2"
                    />
                    <g transform={`translate(${pt.x}, ${pt.y - 12})`}>
                      <rect
                        x="-11"
                        y="-12"
                        width="22"
                        height="14"
                        rx="7"
                        fill={pt.isCurrent ? 'var(--primary)' : 'var(--secondary-container)'}
                      />
                      <text
                        x="0"
                        y="-2"
                        textAnchor="middle"
                        fill={pt.isCurrent ? 'var(--on-primary)' : 'var(--on-secondary-container)'}
                        fontSize="9"
                        fontWeight="bold"
                      >
                        +{pt.val}
                      </text>
                    </g>
                  </g>
                ) : (
                  <circle cx={pt.x} cy={pt.y} r="3" fill="var(--outline-variant)" />
                )}

                <text
                  x={pt.x}
                  y={viewBoxH - 6}
                  textAnchor="middle"
                  fill={pt.isCurrent ? 'var(--primary)' : 'var(--on-surface-variant)'}
                  fontSize="10"
                  fontWeight={pt.isCurrent ? 'bold' : 'normal'}
                >
                  {pt.month}
                </text>
              </g>
            ))}
          </svg>
        </div>
      </div>

      {/* Attendance Heatmap */}
      <div className="m3-card stagger-item">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-8 h-8 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <CalendarDays className="w-4 h-4" />
          </div>
          <h2 className="m3-title-md text-on-surface">{t('teacherAnalytics.attendanceByDay')}</h2>
        </div>

        <div className="grid grid-cols-7 gap-2">
          {[1, 2, 3, 4, 5, 6, 0].map((day) => {
            const stats = attendanceByDay[day]
            const percent = stats?.total > 0 ? (stats.present / stats.total) * 100 : 0

            let bgClass = 'bg-surface-high'
            let textClass = 'text-on-surface-variant/60'
            if (stats?.total > 0) {
              if (percent >= 90) {
                bgClass = 'bg-primary font-extrabold'
                textClass = 'text-on-primary'
              } else if (percent >= 75) {
                bgClass = 'bg-primary/75 font-bold'
                textClass = 'text-on-primary'
              } else if (percent >= 50) {
                bgClass = 'bg-primary-container font-bold'
                textClass = 'text-on-primary-container'
              } else {
                bgClass = 'bg-primary-container/50 border border-primary/30'
                textClass = 'text-on-surface'
              }
            }

            return (
              <div key={day} className="flex flex-col items-center gap-1">
                <span className="text-[10px] text-on-surface-variant font-medium">
                  {daysOfWeek[day]}
                </span>
                <div className={`w-full aspect-square rounded-2xl flex items-center justify-center ${bgClass} transition-colors`}>
                  <span className={`text-[10px] font-bold tabular-nums ${textClass}`}>
                    {stats?.total > 0 ? `${Math.round(percent)}%` : '-'}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
