import { useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  CheckCircle,
  XCircle,
  Download,
  Bell,
  Users,
  Wallet,
  BarChart3,
  Coins,
  TrendingUp,
  AlertCircle,
} from 'lucide-react'
import { BottomNav } from '../../components/layout/BottomNav'
import { Avatar } from '../../components/ui/Avatar'
import { Modal } from '../../components/ui/Modal'
import { useTelegram, useTelegramBackButton } from '../../hooks/useTelegram'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useI18n } from '../../i18n/index.jsx'
import { formatUZS } from '../../utils/currency'
import { useTeacherPayments, useRecordPayment, useVoidPayment, useExportData } from '../../hooks/api/useTeacher'
import { remindDebtors, remindStudent } from '../../lib/backend'
import { subscriptionErrorMessage } from '../../utils/subscriptionErrors'
import { formatZonedDate, getZonedNowParts, getZonedParts } from '../../utils/timezone'
import { AnalyticsPanel } from './finance/AnalyticsPanel'
import { SalaryPanel } from './finance/SalaryPanel'

function remainingBalance(payment) {
  const invoice = Number(payment?.amount) || 0
  const paid = Number(payment?.paid_amount) || (payment?.status === 'paid' ? invoice : 0)
  return Math.max(invoice - paid, 0)
}

function MarkPaymentModal({ student, onClose, onPaid, t, lang, haptic, showAlert }) {
  const remaining = remainingBalance(student)
  const [method, setMethod] = useState('cash')
  const [amount, setAmount] = useState(String(remaining || student?.amount || 0))
  const [note, setNote] = useState('')
  const [voidReason, setVoidReason] = useState('')
  const [loading, setLoading] = useState(false)
  const [voiding, setVoiding] = useState(false)

  const methods = [
    { key: 'cash', label: t('teacherFinance.cash') },
    { key: 'card', label: t('teacherFinance.card') },
    { key: 'transfer', label: t('teacherFinance.transfer') },
  ]

  const name = student?.student
    ? `${student.student.first_name} ${student.student.last_name || ''}`
    : '?'
  const group = student?.group?.name || '—'

  const recordPaymentMutation = useRecordPayment()
  const voidPaymentMutation = useVoidPayment()
  const canVoid = student?.status === 'paid' || student?.status === 'partial'

  const handleConfirm = async () => {
    const parsed = Number(amount)
    if (!Number.isFinite(parsed) || parsed <= 0) {
      await showAlert(t('errors.generic'))
      return
    }
    setLoading(true)
    haptic?.medium()
    try {
      await recordPaymentMutation.mutateAsync({
        paymentId: student.id,
        amount: parsed,
        method,
        note,
      })
      haptic?.success()
      onPaid()
      onClose()
    } catch (err) {
      haptic?.error()
      await showAlert(subscriptionErrorMessage(err, t))
    } finally {
      setLoading(false)
    }
  }

  const handleVoid = async () => {
    if (voidReason.trim().length < 3) {
      await showAlert(t('groupDetail.voidReasonHint'))
      return
    }
    setVoiding(true)
    haptic?.warning()
    try {
      await voidPaymentMutation.mutateAsync({ paymentId: student.id, reason: voidReason.trim() })
      haptic?.success()
      onPaid()
      onClose()
    } catch (err) {
      haptic?.error()
      await showAlert(subscriptionErrorMessage(err, t))
    } finally {
      setVoiding(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 bg-surface-container rounded-2xl p-4">
        <Avatar name={name} size="md" />
        <div className="flex-1 min-w-0">
          <p className="font-bold text-on-surface truncate">{name}</p>
          <p className="text-on-surface-variant text-sm truncate flex items-center gap-1.5 mt-0.5">
            <Users size={14} className="text-primary shrink-0" />
            <span>{group}</span>
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-xl font-extrabold text-debt-red">{formatUZS(remaining || student?.amount, false, lang)}</p>
          <p className="text-xs text-debt-red font-bold">
            {student?.status === 'partial' ? t('common.partial').toUpperCase() : t('common.unpaid').toUpperCase()}
          </p>
        </div>
      </div>

      <div>
        <label className="text-sm font-semibold text-on-surface-variant mb-2 block">
          {t('teacherFinance.amountReceived')}
        </label>
        <input
          type="number"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          className="m3-input"
          placeholder="0"
        />
      </div>

      <div>
        <label className="text-sm font-semibold text-on-surface-variant mb-2 block">
          {t('teacherFinance.method')}
        </label>
        <div className="flex gap-2">
          {methods.map((item) => (
            <button
              key={item.key}
              onClick={() => {
                setMethod(item.key)
                haptic?.selection()
              }}
              className={`flex-1 h-11 rounded-full border font-semibold text-sm transition-colors duration-200 ${
                method === item.key ? 'bg-brand border-brand text-white' : 'bg-transparent border-outline-variant text-on-surface'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="text-sm font-semibold text-on-surface-variant mb-2 block">
          {t('teacherFinance.note')}
        </label>
        <input
          type="text"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="m3-input"
        />
      </div>

      {student?.status !== 'paid' && (
        <button onClick={handleConfirm} disabled={loading} className="m3-btn-filled mt-2">
          <CheckCircle size={18} /> {loading ? t('groupDetail.saving') : t('teacherFinance.confirmPayment')}
        </button>
      )}

      {canVoid && (
        <div className="space-y-2 pt-2">
          <label className="text-sm font-semibold text-on-surface-variant block">
            {t('teacherFinance.voidReason')}
          </label>
          <input
            type="text"
            value={voidReason}
            onChange={(event) => setVoidReason(event.target.value)}
            className="m3-input"
            placeholder={t('groupDetail.voidReasonHint')}
          />
          <button
            type="button"
            onClick={handleVoid}
            disabled={voiding}
            className="w-full h-11 rounded-2xl border border-error/40 text-error font-bold text-sm"
          >
            {voiding ? t('groupDetail.saving') : t('teacherFinance.voidPayment')}
          </button>
        </div>
      )}
    </div>
  )
}

export default function TeacherFinance({ defaultSection = 'payments' }) {
  const { user, haptic, openTelegramLink, showAlert, showConfirm } = useTelegram()
  const { t, lang } = useI18n()
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const isAdmin = location.pathname.startsWith('/admin')
  const tabParam = searchParams.get('tab')
  const allowedTabs = isAdmin ? ['payments', 'analytics'] : ['payments', 'analytics', 'salary']
  const activeSection = allowedTabs.includes(tabParam)
    ? tabParam
    : (allowedTabs.includes(defaultSection) ? defaultSection : 'payments')

  useTelegramBackButton(() => navigate(isAdmin ? '/admin/home' : '/teacher/home'))

  const setActiveSection = (nextSection) => {
    haptic?.selection?.()
    const next = new URLSearchParams(searchParams)
    next.set('tab', nextSection)
    setSearchParams(next, { replace: true })
  }

  const [activeFilter, setActiveFilter] = useState('all')
  const [monthFilter, setMonthFilter] = useState('current')
  const [markStudent, setMarkStudent] = useState(null)
  const [selectedPayment, setSelectedPayment] = useState(null)
  const [exportModalOpen, setExportModalOpen] = useState(false)
  const [reminding, setReminding] = useState(false)
  const [remindResult, setRemindResult] = useState(null)
  const [sendingReminder, setSendingReminder] = useState(false)

  const telegramId = user?.id
  const { data: payments, isError, error, refetch, isFetching } = useTeacherPayments(telegramId, activeFilter)
  const exportData = useExportData()

  const handleExport = async (type = 'payments') => {
    haptic?.heavy?.()
    try {
      const res = await exportData.mutateAsync({ type })
      if (res?.data) {
        const binary = atob(res.data)
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
        const csvText = new TextDecoder('utf-8').decode(bytes)
        const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csvText], { type: 'text/csv;charset=utf-8;' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.setAttribute('download', res.filename || `${type}.csv`)
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        URL.revokeObjectURL(url)
        haptic?.success?.()
        setExportModalOpen(false)
      }
    } catch (err) {
      await showAlert(err?.message || t('teacherFinance.exportError'))
    }
  }

  const now = getZonedNowParts()
  const currentMonth = now.month
  const currentYear = now.year
  const prevMonth = currentMonth === 1 ? 12 : currentMonth - 1
  const prevYear = currentMonth === 1 ? currentYear - 1 : currentYear

  // Client-side filter by month with robust parsing and fallback to created_at
  const displayPayments = (payments || []).filter((payment) => {
    const created = payment.created_at ? getZonedParts(payment.created_at) : null
    const pMonth = Number(payment.period_month) || created?.month || null
    const pYear = Number(payment.period_year) || created?.year || null

    if (monthFilter === 'current') {
      return pMonth === currentMonth && pYear === currentYear
    }
    if (monthFilter === 'prev') {
      return pMonth === prevMonth && pYear === prevYear
    }
    return true // 'all'
  })

  const filters = [
    { key: 'all', label: t('teacherFinance.filterAll') },
    { key: 'paid', label: t('teacherFinance.filterPaid') },
    { key: 'unpaid', label: t('teacherFinance.filterUnpaid') },
  ]

  const totalEarned = displayPayments.reduce((sum, payment) => {
    if (payment.status === 'paid') return sum + (Number(payment.amount) || 0)
    if (payment.status === 'partial') return sum + (Number(payment.paid_amount) || 0)
    return sum
  }, 0)
  const totalUnpaid = displayPayments
    .filter((payment) => payment.status === 'unpaid' || payment.status === 'partial')
    .reduce((sum, payment) => sum + remainingBalance(payment), 0)
  const unpaidPaymentsCount = displayPayments
    .filter((payment) => payment.status === 'unpaid' || payment.status === 'partial').length

  const handleMassRemind = async () => {
    haptic?.heavy?.()
    setReminding(true)
    try {
      const payload = monthFilter === 'current' 
        ? { month: currentMonth, year: currentYear } 
        : monthFilter === 'prev' 
          ? { month: prevMonth, year: prevYear } 
          : {}
      const res = await remindDebtors(payload)
      setRemindResult(res)
    } catch {
      await showAlert(t('errors.generic'))
    } finally {
      setReminding(false)
    }
  }

  const handleSingleRemind = async (payment) => {
    haptic?.medium?.()
    const student = payment.student
    if (!student) return

    setSendingReminder(true)
    try {
      const res = await remindStudent(payment.id)
      if (res.sent) {
        await showAlert(t('teacherFinance.remindSent'))
        setSelectedPayment(null)
      } else {
        if (student.username) {
          const ok = await showConfirm(
            t('teacherFinance.remindNoChat', { username: student.username.replace(/^@/, '') })
          )
          if (ok) openTelegramLink(`https://t.me/${student.username.replace(/^@/, '')}`)
        } else {
          navigator.clipboard.writeText(res.text).then(() => {
            showAlert(t('teacherFinance.remindCopied', { text: res.text }))
          }).catch(() => {
            showAlert(`Eslatma:\n\n"${res.text}"`)
          })
        }
      }
    } catch {
      await showAlert(t('errors.generic'))
    } finally {
      setSendingReminder(false)
    }
  }

  const getName = (payment) =>
    payment.student
      ? `${payment.student.first_name} ${payment.student.last_name || ''}`.trim()
      : '?'

  const getGroup = (payment) => payment.group?.name || '—'

  return (
    <div className="flex flex-col min-h-screen bg-surface-lowest">
      <div className="page-wrapper px-4 pt-4 pb-28">
        {/* Clean compact header */}
        <header className="mb-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="m3-display-md">{t('teacherFinance.title')}</h1>
            <p className="text-m3-body-sm text-on-surface-variant leading-snug">{t('teacherFinance.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              haptic?.light?.()
              setExportModalOpen(true)
            }}
            disabled={exportData.isPending}
            className="m3-btn-sm-tonal shrink-0 px-3.5 gap-1.5"
          >
            <Download size={15} className="text-primary" />
            <span>{exportData.isPending ? t('common.loading') : t('teacherFinance.exportBtn')}</span>
          </button>
        </header>

        {/* Segmented M3 tab bar: To'lovlar | Analitika | Maosh (teachers) */}
        <div
          role="tablist"
          aria-label={t('teacherFinance.title')}
          className={`grid gap-1 p-1 rounded-full bg-surface-container border border-outline-variant/40 mb-5 ${
            isAdmin ? 'grid-cols-2' : 'grid-cols-3'
          }`}
        >
          {[
            { id: 'payments', label: t('teacherFinance.tabPayments'), Icon: Wallet },
            { id: 'analytics', label: t('teacherFinance.tabAnalytics'), Icon: BarChart3 },
            ...(!isAdmin ? [{ id: 'salary', label: t('nav.salary'), Icon: Coins }] : []),
          ].map(({ id, label, Icon }) => {
            const active = activeSection === id
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveSection(id)}
                className={`m3-press h-10 px-2 rounded-full text-xs font-bold flex items-center justify-center gap-1 transition-colors min-w-0 ${
                  active
                    ? 'bg-primary text-on-primary shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Icon size={15} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </button>
            )
          })}
        </div>

        {activeSection === 'analytics' ? (
          <AnalyticsPanel telegramId={telegramId} t={t} lang={lang} />
        ) : activeSection === 'salary' && !isAdmin ? (
          <SalaryPanel telegramId={telegramId} t={t} lang={lang} haptic={haptic} />
        ) : (
        <>
        {/* Month filter chips */}
        <div className="flex gap-2 mb-4 overflow-x-auto pb-0.5">
          {[
            { key: 'current', label: t('teacherFinance.thisMonth') },
            { key: 'prev', label: t('teacherFinance.prevMonth') },
            { key: 'all', label: t('teacherFinance.allPeriods') }
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => { setMonthFilter(item.key); haptic?.selection() }}
              className={`m3-press px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-colors duration-200 ${
                monthFilter === item.key
                  ? 'bg-secondary-container text-on-secondary-container'
                  : 'bg-surface-container text-on-surface-variant border border-outline-variant/40'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Summary cards — matching Analytics M3 style */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="m3-card p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-m3-label-sm uppercase text-on-surface-variant truncate">
                {t('teacherFinance.received')}
              </p>
              <div className="w-7 h-7 rounded-xl bg-success-container text-on-success-container flex items-center justify-center shrink-0">
                <TrendingUp size={14} aria-hidden="true" />
              </div>
            </div>
            <p className="text-lg font-extrabold text-success tabular-nums truncate">
              {formatUZS(totalEarned, false, lang)}
            </p>
          </div>
          <div className="m3-card p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-m3-label-sm uppercase text-on-surface-variant truncate">
                {t('teacherFinance.debts')}
              </p>
              <div className="w-7 h-7 rounded-xl bg-error-container text-on-error-container flex items-center justify-center shrink-0">
                <AlertCircle size={14} aria-hidden="true" />
              </div>
            </div>
            <p className="text-lg font-extrabold text-error tabular-nums truncate">
              {formatUZS(totalUnpaid, false, lang)}
            </p>
          </div>
        </div>

        {/* Remind debtors CTA */}
        {displayPayments.length > 0 && (
          unpaidPaymentsCount > 0 ? (
            <button
              onClick={handleMassRemind}
              disabled={reminding}
              className="m3-btn-filled w-full h-11 mb-4 rounded-2xl text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Bell size={16} />
              <span>
                {reminding
                  ? t('common.sending')
                  : t('teacherFinance.remindDebtors', { count: unpaidPaymentsCount })}
              </span>
            </button>
          ) : (
            <div className="w-full h-10 mb-4 rounded-2xl bg-success-container/60 border border-success/25 text-success font-semibold text-xs flex items-center justify-center gap-1.5">
              <CheckCircle size={14} />
              <span>{t('teacherFinance.allPaid')}</span>
            </div>
          )
        )}

        {isError && !payments && (
          <QueryErrorState compact className="mb-4" error={error} onRetry={refetch} retrying={isFetching} />
        )}

        {/* Payment status filter */}
        <div className="chip-row mb-4">
          {filters.map((filter) => (
            <button
              key={filter.key}
              onClick={() => {
                setActiveFilter(filter.key)
                haptic?.selection()
              }}
              className={`chip whitespace-nowrap transition-colors duration-200 ${
                activeFilter === filter.key
                  ? 'bg-primary text-on-primary font-bold shadow-xs'
                  : 'bg-surface-high text-on-surface-variant'
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          {displayPayments.map((payment, index) => (
            <div
              key={payment.id || index}
              className={`m3-card stagger-item border-l-[4px] ${
                payment.status === 'paid'
                  ? 'border-l-paid-green'
                  : payment.status === 'unpaid'
                    ? 'border-l-debt-red'
                    : 'border-l-partial-orange'
              }`}
              style={{ animationDelay: `${index * 60}ms` }}
            >
              <div className="flex items-center gap-3 mb-3">
                <Avatar name={getName(payment)} size="md" />
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-on-surface text-sm truncate">{getName(payment)}</p>
                  <p className="text-on-surface-variant text-xs truncate flex items-center gap-1 mt-0.5">
                    <Users size={12} className="text-on-surface-variant/80 shrink-0" />
                    <span>{getGroup(payment)}</span>
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-extrabold text-on-surface text-sm">{formatUZS(payment.amount, false, lang)}</p>
                  {payment.status === 'paid' && <span className="badge-paid text-[10px]">✓ {t('common.paid')}</span>}
                  {payment.status === 'unpaid' && (
                    <span className="badge-unpaid text-[10px] flex items-center gap-0.5">
                      <XCircle size={10} /> {t('common.unpaid')}
                    </span>
                  )}
                  {payment.status === 'partial' && (
                    <span className="badge-partial text-[10px]">{t('common.partial')}</span>
                  )}
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => {
                    haptic?.light()
                    setSelectedPayment(payment)
                  }}
                  className="m3-btn-sm-tonal flex-1"
                >
                  {t('common.details')}
                </button>
                {(payment.status === 'unpaid' || payment.status === 'partial') && (
                  <button
                    onClick={() => {
                      haptic?.medium()
                      setMarkStudent(payment)
                    }}
                    className="m3-btn-sm-filled flex-1"
                  >
                    ✓ {t('teacherFinance.markPaid')}
                  </button>
                )}
                {(payment.status === 'paid' || payment.status === 'partial') && (
                  <button
                    onClick={() => {
                      haptic?.medium()
                      setMarkStudent(payment)
                    }}
                    className="m3-btn-sm-tonal flex-1"
                  >
                    {t('teacherFinance.voidPayment')}
                  </button>
                )}
              </div>
            </div>
          ))}

          {!displayPayments.length && (
            <div className="m3-card text-center py-10 text-on-surface-variant space-y-2">
              <p>{t('teacherFinance.noPayments')}</p>
              {monthFilter !== 'all' && (payments || []).length > 0 && (
                <button
                  onClick={() => {
                    setMonthFilter('all')
                    haptic?.light()
                  }}
                  className="text-xs font-bold text-primary underline"
                >
                  {t('teacherFinance.showAllPeriods')}
                </button>
              )}
            </div>
          )}
        </div>
        </>
        )}
      </div>

      <Modal isOpen={!!selectedPayment} onClose={() => setSelectedPayment(null)} title={t('common.details')}>
        {selectedPayment && (
          <div className="space-y-4 text-on-surface">
            <div className="flex items-center gap-3 bg-surface-container rounded-2xl p-4">
              <Avatar name={getName(selectedPayment)} size="md" />
              <div className="flex-1 min-w-0">
                <p className="font-bold truncate">{getName(selectedPayment)}</p>
                <p className="text-on-surface-variant text-sm truncate flex items-center gap-1">
                  <Users size={14} className="text-on-surface-variant/70 shrink-0" />
                  <span>{getGroup(selectedPayment)}</span>
                </p>
              </div>
            </div>
            
            <div className="m3-card space-y-3 p-4">
              <div className="flex justify-between text-sm">
                <span className="text-on-surface-variant">{t('teacherFinance.periodLabel')}:</span>
                <span className="font-semibold">{selectedPayment.period_month}/{selectedPayment.period_year}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-on-surface-variant">{t('teacherFinance.amountLabel')}:</span>
                <span className="font-semibold text-brand">{formatUZS(selectedPayment.amount, false, lang)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-on-surface-variant">{t('teacherFinance.statusLabel')}:</span>
                <span className={`font-semibold ${selectedPayment.status === 'paid' ? 'text-paid-green' : 'text-debt-red'}`}>
                  {selectedPayment.status === 'paid' ? t('common.paid') : selectedPayment.status === 'partial' ? t('common.partial') : t('common.unpaid')}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-on-surface-variant">{t('teacherFinance.dateLabel')}:</span>
                <span className="font-semibold text-xs">
                  {formatZonedDate(selectedPayment.created_at, lang, { day: 'numeric', month: 'long', year: 'numeric' })}
                </span>
              </div>
            </div>

            {selectedPayment.status !== 'paid' && (
              <div className="flex gap-2">
                <button
                  onClick={() => handleSingleRemind(selectedPayment)}
                  disabled={sendingReminder}
                  className="m3-btn-filled flex-1 gap-1.5"
                >
                  <Bell size={15} />
                  <span>{sendingReminder ? t('common.sending') : t('common.remind')}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal isOpen={!!markStudent} onClose={() => setMarkStudent(null)} title={t('teacherFinance.markPayment')} closeOnBackdropClick={false}>
        <MarkPaymentModal
          student={markStudent}
          onClose={() => setMarkStudent(null)}
          onPaid={refetch}
          t={t}
          lang={lang}
          haptic={haptic}
          showAlert={showAlert}
        />
      </Modal>

      <Modal isOpen={!!remindResult} onClose={() => setRemindResult(null)} title={t('teacherFinance.remindResult')}>
        {remindResult && (
          <div className="space-y-4">
            <div className="bg-surface-container rounded-2xl p-4 text-center">
              <p className="text-xs font-semibold text-on-surface-variant mb-1">
                {t('teacherFinance.remindSentAuto')}
              </p>
              <p className="text-3xl font-extrabold text-paid-green">{remindResult.sentCount}</p>
            </div>
            
            {remindResult.failedStudents?.length > 0 && (
              <div className="space-y-3">
                <p className="text-xs font-bold text-error px-1">
                  {t('teacherFinance.remindFailed')}
                </p>
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {remindResult.failedStudents.map(student => (
                    <div key={student.id} className="bg-surface-high p-3 rounded-xl flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-sm text-on-surface truncate">{student.name}</p>
                        <p className="text-xs text-on-surface-variant font-serif">{formatUZS(student.amount, false, lang)}</p>
                      </div>
                      <button 
                        onClick={() => {
                          haptic?.selection()
                          navigator.clipboard.writeText(student.text)
                          showAlert(t('common.copied'))
                        }}
                        className="bg-brand/20 text-primary font-bold text-xs px-3 py-1.5 rounded-lg active:scale-95 transition-transform whitespace-nowrap"
                      >
                        {t('common.copy')}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            
            <button className="m3-btn-filled w-full mt-4" onClick={() => setRemindResult(null)}>
              {t('common.close')}
            </button>
          </div>
        )}
      </Modal>

      <Modal isOpen={exportModalOpen} onClose={() => setExportModalOpen(false)} title={t('teacherFinance.exportTitle')}>
        <div className="space-y-2.5">
          {[
            { type: 'payments', label: t('teacherFinance.exportPayments') },
            { type: 'students', label: t('teacherFinance.exportStudents') },
            { type: 'attendance', label: t('teacherFinance.exportAttendance') },
          ].map((item) => (
            <button
              key={item.type}
              type="button"
              disabled={exportData.isPending}
              onClick={() => handleExport(item.type)}
              className="m3-press w-full flex items-center gap-3 p-4 rounded-2xl bg-surface-high border border-outline-variant/40 text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                <Download size={18} />
              </div>
              <span className="m3-title-sm text-on-surface flex-1">{item.label}</span>
            </button>
          ))}
        </div>
      </Modal>

      <BottomNav role={isAdmin ? 'admin' : 'teacher'} />
    </div>
  )
}
