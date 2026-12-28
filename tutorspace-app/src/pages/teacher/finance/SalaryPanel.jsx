import { useState } from 'react'
import { Layers, Calendar, ChevronDown } from 'lucide-react'
import { Modal } from '../../../components/ui/Modal'
import { QueryErrorState } from '../../../components/ui/m3/QueryErrorState'
import { useTeacherSalary } from '../../../hooks/api/useTeacher'
import { formatUZS } from '../../../utils/currency'
import { getZonedMonthLabel, getZonedNowParts } from '../../../utils/timezone'

export function SalaryPanel({ telegramId, t, lang, haptic }) {
  const now = getZonedNowParts()
  const [selectedMonth, setSelectedMonth] = useState(now.month)
  const [selectedYear, setSelectedYear] = useState(now.year)
  const [periodPickerOpen, setPeriodPickerOpen] = useState(false)

  const { data, isLoading, isError, error, refetch, isFetching } = useTeacherSalary(
    telegramId,
    selectedMonth,
    selectedYear
  )

  if (isError && !data) {
    return <QueryErrorState error={error} onRetry={refetch} retrying={isFetching} />
  }

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="m3-skeleton h-40 w-full rounded-card" />
        <div className="grid grid-cols-2 gap-3">
          <div className="m3-skeleton h-24 w-full rounded-card" />
          <div className="m3-skeleton h-24 w-full rounded-card" />
        </div>
        <div className="m3-skeleton h-20 w-full rounded-card" />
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
    <div className="space-y-4">
      {/* Period picker row */}
      <div className="flex items-center justify-between gap-3">
        <p className="text-m3-body-sm text-on-surface-variant min-w-0">
          {t('salary.subtitle')}
        </p>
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

      {/* Main Salary Card */}
      <section className="m3-card stagger-item p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-m3-label-md text-on-surface-variant">
            {t('salary.accrued')}
          </span>
          <span className={isPaid ? 'badge-paid' : 'badge-partial'}>
            {isPaid ? t('salary.paid') : t('salary.pending')}
          </span>
        </div>

        <p className="text-3xl font-extrabold tracking-tight text-on-surface tabular-nums">
          {formatUZS(calculatedAmount, false, lang)}
        </p>

        <p className="text-xs text-on-surface-variant">
          {salary_type === 'percent'
            ? t('salary.percentHint', { rate: salary_rate, total: formatUZS(totalRevenue, false, lang) })
            : t('salary.fixedHint', { rate: formatUZS(salary_rate, false, lang) })}
        </p>

        {salary_type === 'percent' && (
          <div className="pt-1 grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-surface-high p-3">
              <p className="text-[10px] font-semibold text-on-surface-variant">{t('salary.earnedNow')}</p>
              <p className="mt-1 text-sm font-extrabold text-on-surface tabular-nums">{formatUZS(earnedNow, true, lang)}</p>
            </div>
            <div className="rounded-2xl bg-surface-high p-3">
              <p className="text-[10px] font-semibold text-on-surface-variant">{t('salary.pendingPotential')}</p>
              <p className="mt-1 text-sm font-extrabold text-on-surface tabular-nums">{formatUZS(pendingPotential, true, lang)}</p>
            </div>
            <div className="rounded-2xl bg-surface-high p-3">
              <p className="text-[10px] font-semibold text-on-surface-variant">{t('salary.unpaidInvoices')}</p>
              <p className="mt-1 text-sm font-extrabold text-on-surface tabular-nums">{unpaidInvoiceCount}</p>
            </div>
          </div>
        )}
      </section>

      {/* Detailed Metrics */}
      <div className="grid grid-cols-2 gap-3 stagger-item">
        <div className="m3-card p-4">
          <p className="text-xs text-on-surface-variant">{t('salary.lessons')}</p>
          <p className="mt-1 text-2xl font-extrabold text-on-surface tabular-nums">{lessonsCount}</p>
          <p className="text-[11px] text-on-surface-variant mt-0.5">{t('salary.thisMonth')}</p>
        </div>

        <div className="m3-card p-4">
          <p className="text-xs text-on-surface-variant">{t('salary.groups')}</p>
          <p className="mt-1 text-2xl font-extrabold text-on-surface tabular-nums">{groups.length}</p>
          <p className="text-[11px] text-on-surface-variant mt-0.5">{t('salary.inCenter')}</p>
        </div>
      </div>

      {/* Groups List */}
      <section className="space-y-3 stagger-item">
        <h2 className="text-xs font-bold uppercase tracking-wider text-on-surface-variant px-0.5">
          {t('salary.groups')}
        </h2>

        {groups.length === 0 ? (
          <div className="m3-card border-dashed p-6 text-center text-on-surface-variant text-xs">
            {t('salary.noGroups')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {groups.map((group) => (
              <div
                key={group.id}
                className="m3-card p-4 flex items-center gap-3"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <Layers size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold text-on-surface truncate">{group.name}</h3>
                  <p className="text-xs text-on-surface-variant truncate">{group.subject}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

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
    </div>
  )
}
