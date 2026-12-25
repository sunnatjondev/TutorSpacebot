import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Users,
  GraduationCap,
  Building2,
  TrendingUp,
  AlertTriangle,
  Clock,
  Plus,
  Share2,
  Calendar,
  Layers,
  ChevronRight,
  Sparkles,
} from 'lucide-react'
import { BottomNav } from '../../components/layout/BottomNav'
import { Avatar } from '../../components/ui/Avatar'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useTelegram } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { formatUZS } from '../../utils/currency'
import { useAdminDashboard } from '../../hooks/api/useAdmin'

export default function AdminDashboard() {
  const { user, haptic } = useTelegram()
  const { lang, t } = useI18n()
  const navigate = useNavigate()

  const now = new Date()
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1)
  const [selectedYear, setSelectedYear] = useState(now.getFullYear())

  const { data, isLoading, isError, error, refetch, isFetching } = useAdminDashboard(user?.id, selectedMonth, selectedYear)

  if (isError && !data) {
    return (
      <div className="min-h-screen bg-surface-lowest pb-28 text-on-surface px-5 pt-10">
        <QueryErrorState error={error} onRetry={refetch} retrying={isFetching} />
        <BottomNav role="admin" />
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-lowest">
        <div className="flex flex-col items-center gap-5">
          <div className="h-10 w-10 rounded-full border-[3px] border-surface-container-highest border-t-brand animate-spin" />
          <p className="m3-label text-on-surface-variant font-medium animate-pulse">
            {lang === 'ru' ? 'Загрузка данных центра...' : 'Markaz ma\'lumotlari yuklanmoqda...'}
          </p>
        </div>
      </div>
    )
  }

  const {
    center = null,
    subscription = null,
    totalGroups = 0,
    totalTeachers = 0,
    totalRooms = 0,
    totalStudents = 0,
    earnedRevenue = 0,
    unpaidDebt = 0,
    totalExpected = 0,
    todaySessions = [],
  } = data || {}

  const collectionRate = totalExpected > 0 ? Math.round((earnedRevenue / totalExpected) * 100) : 0

  return (
    <div className="min-h-screen bg-surface-lowest pb-28 text-on-surface">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-outline-variant/30 bg-surface/80 px-5 py-4 backdrop-blur-md">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand/10 text-brand shadow-glow-sm">
              <Building2 size={24} />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-brand">
                {lang === 'ru' ? 'Панель управления' : 'Boshqaruv paneli'}
              </p>
              <h1 className="text-lg font-bold text-on-surface">
                {center?.name || (lang === 'ru' ? 'Учебный Центр' : "O'quv Markazi")}
              </h1>
            </div>
          </div>
          <button
            onClick={() => navigate('/admin/settings')}
            className="rounded-full p-2 text-on-surface-variant hover:bg-surface-container active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
          >
            <Avatar name={user?.first_name || 'Admin'} photoUrl={user?.photo_url} size="sm" />
          </button>
        </div>
      </header>

      <main className="space-y-6 px-5 pt-5">
        {/* Subscription Banner */}
        {subscription && (subscription.status === 'expired' || (subscription.daysLeft > 0 && subscription.daysLeft <= 5)) && (
          <div className={`rounded-3xl border p-4 flex items-center justify-between gap-3 ${
            subscription.status === 'expired'
              ? 'border-rose-500/40 bg-rose-500/10'
              : 'border-amber-500/40 bg-amber-500/10'
          }`}>
            <div className="min-w-0">
              <p className={`text-xs font-bold flex items-center gap-1.5 ${
                subscription.status === 'expired' ? 'text-rose-500' : 'text-amber-500'
              }`}>
                <AlertTriangle size={14} />
                {subscription.status === 'expired'
                  ? (lang === 'ru' ? 'Подписка истекла' : 'Obuna muddati tugagan')
                  : (lang === 'ru' ? `Осталось ${subscription.daysLeft} дн. подписки` : `Obuna tugashiga ${subscription.daysLeft} kun qoldi`)}
              </p>
              <p className="text-[11px] text-on-surface-variant mt-0.5 truncate">
                {subscription.plan ? (lang === 'ru' ? subscription.plan.name_ru : subscription.plan.name_uz) : ''}
              </p>
            </div>
            <button
              onClick={() => {
                haptic?.selection()
                navigate('/admin/subscription')
              }}
              className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold text-white ${
                subscription.status === 'expired' ? 'bg-rose-500' : 'bg-amber-500'
              }`}
            >
              {lang === 'ru' ? 'Оплатить' : "To'lash"}
            </button>
          </div>
        )}

        {/* Metric Cards Grid */}
        <div className="grid grid-cols-2 gap-3">
          {/* Total Students */}
          <div className="rounded-3xl border border-outline-variant/40 bg-surface-container-low p-4 shadow-sm">
            <div className="flex items-center justify-between text-brand">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand/15">
                <Users size={18} />
              </div>
              <span className="text-[11px] font-semibold text-on-surface-variant">
                {lang === 'ru' ? 'Ученики' : 'O\'quvchilar'}
              </span>
            </div>
            <p className="mt-3 text-2xl font-extrabold tracking-tight text-on-surface">{totalStudents}</p>
            <p className="text-[11px] text-on-surface-variant">
              {lang === 'ru' ? 'во всех группах' : 'jami faol o\'quvchi'}
            </p>
          </div>

          {/* Total Teachers */}
          <div
            onClick={() => {
              haptic?.selection()
              navigate('/admin/teachers')
            }}
            className="cursor-pointer rounded-3xl border border-outline-variant/40 bg-surface-container-low p-4 shadow-sm active:scale-98 transition-[transform,background-color,color,border-color,opacity]"
          >
            <div className="flex items-center justify-between text-secondary">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary/15">
                <GraduationCap size={18} />
              </div>
              <span className="text-[11px] font-semibold text-on-surface-variant">
                {lang === 'ru' ? 'Учителя' : 'O\'qituvchilar'}
              </span>
            </div>
            <p className="mt-3 text-2xl font-extrabold tracking-tight text-on-surface">{totalTeachers}</p>
            <p className="text-[11px] text-brand flex items-center gap-1 font-medium">
              {lang === 'ru' ? 'Управление' : 'Boshqarish'} <ChevronRight size={12} />
            </p>
          </div>

          {/* Active Groups */}
          <div
            onClick={() => {
              haptic?.selection()
              navigate('/admin/groups')
            }}
            className="cursor-pointer rounded-3xl border border-outline-variant/40 bg-surface-container-low p-4 shadow-sm active:scale-98 transition-[transform,background-color,color,border-color,opacity]"
          >
            <div className="flex items-center justify-between text-tertiary">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-tertiary/15">
                <Layers size={18} />
              </div>
              <span className="text-[11px] font-semibold text-on-surface-variant">
                {lang === 'ru' ? 'Группы' : 'Guruhlar'}
              </span>
            </div>
            <p className="mt-3 text-2xl font-extrabold tracking-tight text-on-surface">{totalGroups}</p>
            <p className="text-[11px] text-brand flex items-center gap-1 font-medium">
              {lang === 'ru' ? 'Все группы' : 'Barcha guruhlar'} <ChevronRight size={12} />
            </p>
          </div>

          {/* Rooms */}
          <div
            onClick={() => {
              haptic?.selection()
              navigate('/admin/rooms')
            }}
            className="cursor-pointer rounded-3xl border border-outline-variant/40 bg-surface-container-low p-4 shadow-sm active:scale-98 transition-[transform,background-color,color,border-color,opacity]"
          >
            <div className="flex items-center justify-between text-primary">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/15">
                <Building2 size={18} />
              </div>
              <span className="text-[11px] font-semibold text-on-surface-variant">
                {lang === 'ru' ? 'Кабинеты' : 'Xonalar'}
              </span>
            </div>
            <p className="mt-3 text-2xl font-extrabold tracking-tight text-on-surface">{totalRooms}</p>
            <p className="text-[11px] text-brand flex items-center gap-1 font-medium">
              {lang === 'ru' ? 'Аудитории' : 'Auditoriyalar'} <ChevronRight size={12} />
            </p>
          </div>
        </div>

        {/* Center Treasury Overview */}
        <section className="rounded-3xl border border-outline-variant/40 bg-surface-container-low p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-on-surface">
              {lang === 'ru' ? 'Касса центра' : 'Markaz kassasi'}
            </h2>
            <div className="flex items-center gap-1.5">
              <select
                value={selectedMonth}
                onChange={(e) => {
                  haptic?.selection()
                  setSelectedMonth(Number(e.target.value))
                }}
                className="rounded-lg border border-outline-variant/60 bg-surface px-2 py-1 text-[11px] font-bold text-on-surface"
              >
                {[...Array(12)].map((_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {new Date(selectedYear, i, 1).toLocaleString(lang === 'ru' ? 'ru' : 'uz', { month: 'short' })}
                  </option>
                ))}
              </select>
              <select
                value={selectedYear}
                onChange={(e) => {
                  haptic?.selection()
                  setSelectedYear(Number(e.target.value))
                }}
                className="rounded-lg border border-outline-variant/60 bg-surface px-2 py-1 text-[11px] font-bold text-on-surface"
              >
                {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((yr) => (
                  <option key={yr} value={yr}>{yr}</option>
                ))}
              </select>
              <span className="rounded-full bg-surface-container px-2.5 py-1 text-[11px] font-semibold text-on-surface-variant">
                {collectionRate}%
              </span>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-on-surface-variant">
                {lang === 'ru' ? 'Собрано оплат' : 'Yig\'ilgan summa'}
              </p>
              <p className="mt-1 text-lg font-bold text-emerald-600 dark:text-emerald-400">
                {formatUZS(earnedRevenue)}
              </p>
            </div>
            <div>
              <p className="text-xs text-on-surface-variant">
                {lang === 'ru' ? 'Остаток долгов' : 'Qarzdorlik'}
              </p>
              <p className="mt-1 text-lg font-bold text-rose-500">
                {formatUZS(unpaidDebt)}
              </p>
            </div>
          </div>

          {/* Progress bar */}
          <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-surface-container">
            <div
              className="h-full rounded-full bg-emerald-500 transition-[width] duration-500"
              style={{ width: `${Math.min(100, collectionRate)}%` }}
            />
          </div>

          <div className="mt-4 pt-4 border-t border-outline-variant/30 flex justify-between items-center">
            <span className="text-xs text-on-surface-variant font-medium">
              {lang === 'ru' ? 'Ожидаемый план:' : 'Kutilayotgan reja:'} {formatUZS(totalExpected)}
            </span>
            <button
              onClick={() => {
                haptic?.selection()
                navigate('/admin/finance')
              }}
              className="text-xs font-bold text-brand hover:underline"
            >
              {lang === 'ru' ? 'Подробнее' : 'Batafsil'} →
            </button>
          </div>
        </section>

        {/* Quick Admin Actions */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-on-surface-variant">
            {lang === 'ru' ? 'Быстрые действия' : 'Tezkor amallar'}
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => {
                haptic?.medium()
                navigate('/admin/teachers')
              }}
              className="flex items-center gap-3 rounded-2xl border border-brand/20 bg-brand/5 p-4 text-left active:scale-98 transition-[transform,background-color,color,border-color,opacity]"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-on-brand shadow-sm">
                <Plus size={20} />
              </div>
              <div>
                <p className="text-xs font-bold text-on-surface">
                  {lang === 'ru' ? '+ Учитель' : '+ O\'qituvchi'}
                </p>
                <p className="text-[10px] text-on-surface-variant">
                  {lang === 'ru' ? 'Ссылка-инвайт' : 'Taklif havolasi'}
                </p>
              </div>
            </button>

            <button
              onClick={() => {
                haptic?.medium()
                navigate('/admin/rooms')
              }}
              className="flex items-center gap-3 rounded-2xl border border-secondary/20 bg-secondary/5 p-4 text-left active:scale-98 transition-[transform,background-color,color,border-color,opacity]"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-on-secondary shadow-sm">
                <Building2 size={20} />
              </div>
              <div>
                <p className="text-xs font-bold text-on-surface">
                  {lang === 'ru' ? '+ Кабинет' : '+ Yangi xona'}
                </p>
                <p className="text-[10px] text-on-surface-variant">
                  {lang === 'ru' ? 'Аудитории' : 'Auditoriyalar'}
                </p>
              </div>
            </button>
          </div>
        </section>

        {/* Today's Center Sessions */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-on-surface-variant">
              {lang === 'ru' ? 'Уроки сегодня в центре' : 'Bugungi darslar jadvali'}
            </h2>
            <span className="rounded-full bg-surface-container px-2.5 py-0.5 text-xs font-semibold text-on-surface-variant">
              {todaySessions.length}
            </span>
          </div>

          {todaySessions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-outline-variant/60 p-6 text-center text-on-surface-variant">
              <Clock size={28} className="mx-auto mb-2 opacity-50" />
              <p className="text-xs">
                {lang === 'ru' ? 'На сегодня занятий не запланировано' : 'Bugun markazda darslar belgilanmagan'}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {todaySessions.map((session) => {
                const time = new Date(session.scheduled_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                const teacherName = session.group?.teacher
                  ? `${session.group.teacher.first_name} ${session.group.teacher.last_name || ''}`.trim()
                  : (lang === 'ru' ? 'Преподаватель' : 'O\'qituvchi')

                return (
                  <div
                    key={session.id}
                    className="flex items-center justify-between rounded-2xl border border-outline-variant/30 bg-surface-container-low p-3.5 shadow-sm"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 font-bold text-brand text-xs">
                        {time}
                      </div>
                      <div>
                        <p className="text-sm font-bold text-on-surface">{session.group?.name}</p>
                        <p className="text-xs text-on-surface-variant">
                          {session.group?.subject} • {teacherName}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                        session.status === 'done'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                          : session.status === 'ongoing'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                          : 'bg-surface-container text-on-surface-variant'
                      }`}
                    >
                      {session.status}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </main>

      <BottomNav role="admin" />
    </div>
  )
}
