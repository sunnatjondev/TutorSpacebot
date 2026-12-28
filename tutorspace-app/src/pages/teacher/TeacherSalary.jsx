import { useState } from 'react'
import {
  Coins,
  Layers,
  Calendar,
  ChevronDown,
} from 'lucide-react'
import { BottomNav } from '../../components/layout/BottomNav'
import { Modal } from '../../components/ui/Modal'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useTelegram } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { formatUZS } from '../../utils/currency'
import { getZonedMonthLabel, getZonedNowParts } from '../../utils/timezone'
import { useTeacherSalary } from '../../hooks/api/useTeacher'

export default function TeacherSalary() {
  const { user, haptic } = useTelegram()
  const { t, lang } = useI18n()

  const now = getZonedNowParts()
  const [selectedMonth, setSelectedMonth] = useState(now.month)
  const [selectedYear, setSelectedYear] = useState(now.year)
  const [periodPickerOpen, setPeriodPickerOpen] = useState(false)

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
            {t('salary.loading')}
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
    groups = [],
    earnedNow = calculatedAmount,
    pendingPotential = 0,
    unpaidInvoiceCount = 0,
  } = data || {}

  const isPaid = status === 'paid'

  return (
    <div className="min-h-screen bg-surface-lowest pb-28 text-on-surface">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-outline-variant/30 bg-surface/90 px-4 py-3.5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary">
              <Coins size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="m3-title-md text-on-surface truncate">
                {t('salary.title')}
              </h1>
              <p className="text-xs text-on-surface-variant truncate">
                {t('salary.subtitle')}
              </p>
            </div>
          </div>

          {/* Compact M3 period picker trigger (replaces ugly native Android select) */}
          <button
            type="button"
            onClick={() => {
              haptic?.selection?.()
              setPeriodPickerOpen(true)
            }}
            className="m3-press shrink-0 inline-flex items-center gap-1.5 rounded-full bg-surface-container border border-outline-variant/50 px-3 py-2 text-xs font-bold text-on-surface"
          >
            <Calendar size={14} className="text-primary shrink-0" />
            <span className="capitalize whitespace-nowrap">
              {getZonedMonthLabel(selectedMonth, lang, 'short')} {selectedYear}
            </span>
            <ChevronDown size={14} className="text-on-surface-variant shrink-0" />
          </button>
        </div>
      </header>

      <main className="space-y-5 px-5 pt-5">
        {/* Main Salary Card */}
        <section className="rounded-3xl border border-brand/20 bg-gradient-to-br from-brand/10 to-brand/5 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-on-surface-variant">
              {t('salary.accrued')}
            </span>
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                isPaid
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
              }`}
            >
              {isPaid ? t('salary.paid') : t('salary.pending')}
            </span>
          </div>

          <p className="mt-4 text-3xl font-extrabold tracking-tight text-on-surface">
            {formatUZS(calculatedAmount, false, lang)}
          </p>

          <p className="mt-2 text-xs text-on-surface-variant">
            {salary_type === 'percent'
              ? t('salary.percentHint', { rate: salary_rate, total: formatUZS(totalRevenue, false, lang) })
              : t('salary.fixedHint', { rate: formatUZS(salary_rate, false, lang) })}
          </p>

          {salary_type === 'percent' && (
            <div className="mt-4 grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-surface/70 p-3">
                <p className="text-[10px] font-semibold text-on-surface-variant">{t('salary.earnedNow')}</p>
                <p className="mt-1 text-sm font-extrabold text-on-surface">{formatUZS(earnedNow, true, lang)}</p>
              </div>
              <div className="rounded-2xl bg-surface/70 p-3">
                <p className="text-[10px] font-semibold text-on-surface-variant">{t('salary.pendingPotential')}</p>
                <p className="mt-1 text-sm font-extrabold text-on-surface">{formatUZS(pendingPotential, true, lang)}</p>
              </div>
              <div className="rounded-2xl bg-surface/70 p-3">
                <p className="text-[10px] font-semibold text-on-surface-variant">{t('salary.unpaidInvoices')}</p>
                <p className="mt-1 text-sm font-extrabold text-on-surface">{unpaidInvoiceCount}</p>
              </div>
            </div>
          )}
        </section>

        {/* Detailed Metrics */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-outline-variant/40 bg-surface-container-low p-4 shadow-sm">
            <p className="text-xs text-on-surface-variant">
              {t('salary.lessons')}
            </p>
            <p className="mt-1 text-2xl font-extrabold text-on-surface">{lessonsCount}</p>
            <p className="text-[11px] text-on-surface-variant mt-0.5">
              {t('salary.thisMonth')}
            </p>
          </div>

          <div className="rounded-2xl border border-outline-variant/40 bg-surface-container-low p-4 shadow-sm">
            <p className="text-xs text-on-surface-variant">
              {t('salary.groups')}
            </p>
            <p className="mt-1 text-2xl font-extrabold text-on-surface">{groups.length}</p>
            <p className="text-[11px] text-on-surface-variant mt-0.5">
              {t('salary.inCenter')}
            </p>
          </div>
        </div>

        {/* Groups List */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-on-surface-variant">
            {t('salary.groups')}
          </h2>

          {groups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-outline-variant/60 p-6 text-center text-on-surface-variant text-xs">
              {t('salary.noGroups')}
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

      <Modal
        isOpen={periodPickerOpen}
        onClose={() => setPeriodPickerOpen(false)}
        title={t('salary.selectPeriod')}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {[now.year - 1, now.year, now.year + 1].map((yr) => {
              const active = selectedYear === yr
              return (
                <button
                  key={yr}
                  type="button"
                  onClick={() => {
                    haptic?.selection?.()
                    setSelectedYear(yr)
                  }}
                  className={`m3-press h-10 rounded-full text-sm font-bold tabular-nums transition-colors ${
                    active
                      ? 'bg-primary text-on-primary'
                      : 'bg-surface-high text-on-surface-variant border border-outline-variant/40'
                  }`}
                >
                  {yr}
                </button>
              )
            })}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[...Array(12)].map((_, i) => {
              const monthNum = i + 1
              const active = selectedMonth === monthNum
              return (
                <button
                  key={monthNum}
                  type="button"
                  onClick={() => {
                    haptic?.selection?.()
                    setSelectedMonth(monthNum)
                    setPeriodPickerOpen(false)
                  }}
                  className={`m3-press h-11 rounded-2xl text-sm font-semibold capitalize transition-colors ${
                    active
                      ? 'bg-secondary-container text-on-secondary-container font-bold border border-primary/40'
                      : 'bg-surface-high text-on-surface border border-outline-variant/30'
                  }`}
                >
                  {getZonedMonthLabel(monthNum, lang, 'short')}
                </button>
              )
            })}
          </div>
        </div>
      </Modal>

      <BottomNav role="teacher" />
    </div>
  )
}
