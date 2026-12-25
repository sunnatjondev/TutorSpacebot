import { useState } from 'react'
import {
  Coins,
  Calendar,
  CheckCircle2,
  Clock,
  Layers,
  ChevronRight,
  TrendingUp,
} from 'lucide-react'
import { BottomNav } from '../../components/layout/BottomNav'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useTelegram } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { formatUZS } from '../../utils/currency'
import { useTeacherSalary } from '../../hooks/api/useTeacher'

export default function TeacherSalary() {
  const { user, haptic } = useTelegram()
  const { lang } = useI18n()

  const now = new Date()
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1)
  const [selectedYear, setSelectedYear] = useState(now.getFullYear())

  const { data, isLoading, isError, error, refetch, isFetching } = useTeacherSalary(user?.id, selectedMonth, selectedYear)

  if (isError && !data) {
    return (
      <div className="min-h-screen bg-surface-lowest pb-28 text-on-surface px-5 pt-10">
        <QueryErrorState error={error} onRetry={refetch} retrying={isFetching} />
        <BottomNav role="teacher" />
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-lowest">
        <div className="flex flex-col items-center gap-5">
          <div className="h-10 w-10 rounded-full border-[3px] border-surface-container-highest border-t-brand animate-spin" />
          <p className="m3-label text-on-surface-variant font-medium animate-pulse">
            {lang === 'ru' ? 'Загрузка данных о зарплате...' : 'Maosh hisob-kitobi yuklanmoqda...'}
          </p>
        </div>
      </div>
    )
  }

  const {
    salary_type = 'fixed',
    salary_rate = 0,
    lessonsCount = 0,
    totalRevenue = 0,
    calculatedAmount = 0,
    status = 'pending',
    paid_at = null,
    groups = [],
  } = data || {}

  const isPaid = status === 'paid'

  return (
    <div className="min-h-screen bg-surface-lowest pb-28 text-on-surface">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-outline-variant/30 bg-surface/80 px-5 py-4 backdrop-blur-md">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand/10 text-brand shadow-glow-sm">
              <Coins size={24} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-on-surface">
                {lang === 'ru' ? 'Моя Зарплата' : 'Mening Maoshim'}
              </h1>
              <p className="text-xs text-on-surface-variant">
                {lang === 'ru' ? 'Прозрачный расчет от центра' : 'O\'quv markazidagi oylik daromad'}
              </p>
            </div>
          </div>

          {/* Month & Year selectors */}
          <div className="flex gap-1.5">
            <select
              value={selectedMonth}
              onChange={(e) => {
                haptic?.selection()
                setSelectedMonth(Number(e.target.value))
              }}
              className="rounded-lg border border-outline-variant/60 bg-surface px-2 py-1 text-xs font-bold text-on-surface"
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
              className="rounded-lg border border-outline-variant/60 bg-surface px-2 py-1 text-xs font-bold text-on-surface"
            >
              {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((yr) => (
                <option key={yr} value={yr}>{yr}</option>
              ))}
            </select>
          </div>
        </div>
      </header>

      <main className="space-y-5 px-5 pt-5">
        {/* Main Salary Card */}
        <section className="rounded-3xl border border-brand/20 bg-gradient-to-br from-brand/10 to-brand/5 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">
              {lang === 'ru' ? 'Начислено за месяц' : 'Ushbu oy uchun hisoblandi'}
            </span>
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                isPaid
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
              }`}
            >
              {isPaid
                ? (lang === 'ru' ? 'Выплачено' : 'To\'langan')
                : (lang === 'ru' ? 'В обработке' : 'Kutilmoqda')}
            </span>
          </div>

          <p className="mt-4 text-3xl font-extrabold tracking-tight text-on-surface">
            {formatUZS(calculatedAmount)}
          </p>

          <p className="mt-2 text-xs text-on-surface-variant">
            {salary_type === 'percent'
              ? (lang === 'ru'
                ? `Ставка: ${salary_rate}% от собранных платежей (${formatUZS(totalRevenue)})`
                : `Stavka: yig'ilgan to'lovlardan ${salary_rate}% (Jami: ${formatUZS(totalRevenue)})`)
              : (lang === 'ru'
                ? `Ставка: ${formatUZS(salary_rate)} за проведенный урок`
                : `Stavka: har bir o'tilgan dars uchun ${formatUZS(salary_rate)}`)}
          </p>
        </section>

        {/* Detailed Metrics */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-outline-variant/40 bg-surface-container-low p-4 shadow-sm">
            <p className="text-xs text-on-surface-variant">
              {lang === 'ru' ? 'Проведено уроков' : 'O\'tilgan darslar'}
            </p>
            <p className="mt-1 text-2xl font-extrabold text-on-surface">{lessonsCount}</p>
            <p className="text-[11px] text-on-surface-variant mt-0.5">
              {lang === 'ru' ? 'в этом месяце' : 'bu oy hisobida'}
            </p>
          </div>

          <div className="rounded-2xl border border-outline-variant/40 bg-surface-container-low p-4 shadow-sm">
            <p className="text-xs text-on-surface-variant">
              {lang === 'ru' ? 'Мои активные группы' : 'Mening guruhlarim'}
            </p>
            <p className="mt-1 text-2xl font-extrabold text-on-surface">{groups.length}</p>
            <p className="text-[11px] text-on-surface-variant mt-0.5">
              {lang === 'ru' ? 'в центре' : 'markaz tizimida'}
            </p>
          </div>
        </div>

        {/* Groups List */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-on-surface-variant">
            {lang === 'ru' ? 'Мои группы' : 'Mening guruhlarim'}
          </h2>

          {groups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-outline-variant/60 p-6 text-center text-on-surface-variant text-xs">
              {lang === 'ru' ? 'Вам пока не назначены группы' : 'Sizga hali guruh biriktirilmagan'}
            </div>
          ) : (
            <div className="space-y-2">
              {groups.map((group) => (
                <div
                  key={group.id}
                  className="flex items-center justify-between rounded-2xl border border-outline-variant/30 bg-surface-container-low p-4 shadow-sm"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand/10 text-brand">
                      <Layers size={20} />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-on-surface">{group.name}</h3>
                      <p className="text-xs text-on-surface-variant">{group.subject}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      <BottomNav role="teacher" />
    </div>
  )
}
