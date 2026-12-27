import { useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import {
  CreditCard,
  Check,
  Copy,
  Clock,
  CheckCircle2,
  XCircle,
  Send,
  AlertCircle,
  Infinity as InfinityIcon,
  Building2,
} from 'lucide-react'
import { BottomNav } from '../../components/layout/BottomNav'
import { Modal } from '../../components/ui/Modal'
import { useTelegram, useTelegramBackButton } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { formatUZS } from '../../utils/currency'
import { formatZonedDate } from '../../utils/timezone'
import { getSubscriptionAccess } from '../../utils/subscriptionErrors'
import {
  useBillingStatus,
  useCreateBillingOrder,
  useSubmitBillingPayment,
  useCancelBillingOrder,
} from '../../hooks/api/useTeacher'

function formatLimit(value) {
  if (value === null || value === undefined) {
    return <InfinityIcon size={14} className="inline align-middle" />
  }
  return value
}

export default function Subscription() {
  const { user, haptic, openTelegramLink, showAlert, showConfirm } = useTelegram()
  const { lang, t } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const isAdmin = location.pathname.startsWith('/admin')

  useTelegramBackButton(() => navigate(isAdmin ? '/admin/settings' : '/teacher/settings'))

  const { data, isLoading, error, refetch } = useBillingStatus(user?.id)
  const createOrderMutation = useCreateBillingOrder()
  const submitPaymentMutation = useSubmitBillingPayment()
  const cancelOrderMutation = useCancelBillingOrder()

  const [activeOrder, setActiveOrder] = useState(null)
  const [note, setNote] = useState('')
  const [copiedField, setCopiedField] = useState(null)


  const handleCopy = async (value, field) => {
    try {
      await navigator.clipboard.writeText(String(value))
      setCopiedField(field)
      haptic?.success?.()
      setTimeout(() => setCopiedField(null), 1800)
    } catch {
      await showAlert(String(value))
    }
  }

  const handleSelectPlan = async (plan) => {
    haptic?.medium?.()
    try {
      const order = await createOrderMutation.mutateAsync({ planId: plan.slug })
      setNote('')
      setActiveOrder(order)
      haptic?.success?.()
    } catch (err) {
      haptic?.error?.()
      await showAlert(err.message || t('subscription.createOrderError'))
    }
  }

  const handleConfirmPaid = async () => {
    if (!activeOrder?.orderId) return
    haptic?.medium?.()
    try {
      await submitPaymentMutation.mutateAsync({ orderId: activeOrder.orderId, note: note.trim() })
      const botUsername = activeOrder.botUsername || data?.botUsername || 'tutorspace_app_bot'
      setActiveOrder(null)
      haptic?.success?.()
      await showAlert(t('subscription.receiptHint'))
      openTelegramLink(`https://t.me/${botUsername}`)
    } catch (err) {
      haptic?.error?.()
      await showAlert(err.message || t('subscription.submitOrderError'))
    }
  }

  const handleCancelOrder = async (orderId) => {
    const ok = await showConfirm(t('subscription.cancelOrderConfirm'))
    if (!ok) return
    haptic?.warning?.()
    try {
      await cancelOrderMutation.mutateAsync(orderId)
      if (activeOrder?.orderId === orderId) setActiveOrder(null)
      haptic?.success?.()
    } catch (err) {
      haptic?.error?.()
      await showAlert(err.message)
    }
  }

  const statusMeta = (status) => {
    if (status === 'paid') return { label: t('subscription.statusPaid'), cls: 'bg-emerald-500/15 text-emerald-500', icon: CheckCircle2 }
    if (status === 'pending_review') return { label: t('subscription.statusReview'), cls: 'bg-amber-500/15 text-amber-500', icon: Clock }
    if (status === 'preparing') return { label: t('subscription.statusReceipt'), cls: 'bg-sky-500/15 text-sky-500', icon: Clock }
    if (status === 'cancelled') return { label: t('subscription.statusCancelled'), cls: 'bg-rose-500/15 text-rose-500', icon: XCircle }
    return { label: t('subscription.statusPending'), cls: 'bg-surface-high text-on-surface-variant', icon: Clock }
  }

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-lowest">
        <div className="h-10 w-10 rounded-full border-[3px] border-surface-container-highest border-t-brand animate-spin" />
      </div>
    )
  }

  if (error || !data?.ok) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-surface-lowest px-6 text-center space-y-4">
        <AlertCircle size={36} className="text-error" />
        <p className="text-sm text-on-surface-variant">{error?.message || t('subscription.loadError')}</p>
        <button className="m3-btn-filled px-6" onClick={() => refetch()}>
          {t('common.retry')}
        </button>
        <BottomNav role={isAdmin ? 'admin' : 'teacher'} />
      </div>
    )
  }

  const { center, canManage, subscription, plans = [], transactions, cardNumber, cardHolder } = data
  const usage = subscription?.usage || { teachersCount: 0, pendingInvitesCount: 0, groupsCount: 0, studentsCount: 0 }
  const limits = subscription?.limits || {}
  const activePlan = subscription?.plan
  const access = getSubscriptionAccess(subscription)
  const isExpired = access === 'expired'
  const isGrace = access === 'grace'
  const isTrial = subscription?.status === 'trial'
  const visibleTransactions = Array.isArray(transactions) ? transactions : []
  const hasCardDetails = Boolean(cardNumber || cardHolder)
  const expiresLabel = subscription?.expiresAt
    ? formatZonedDate(subscription.expiresAt, lang, { day: 'numeric', month: 'long', year: 'numeric' })
    : '—'

  return (
    <div className="flex min-h-screen flex-col bg-surface-lowest text-on-surface">
      <div className="page-wrapper px-4 pt-6 pb-28 space-y-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand/15 text-brand">
            <CreditCard size={22} />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold truncate">
              {t('subscription.title')}
            </h1>
            <p className="text-xs text-on-surface-variant flex items-center gap-1 truncate">
              <Building2 size={12} /> {center?.name || 'Workspace'}
            </p>
          </div>
        </div>

        {/* Current Plan Card */}
        <section className={`rounded-3xl border p-5 space-y-4 ${
          isExpired
            ? 'border-rose-500/40 bg-rose-500/10'
            : isGrace
            ? 'border-amber-500/40 bg-amber-500/10'
            : isTrial
            ? 'border-amber-500/40 bg-amber-500/10'
            : 'border-brand/30 bg-brand/10'
        }`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                {t('subscription.currentPlan')}
              </p>
              <h2 className="text-2xl font-extrabold mt-0.5">
                {activePlan ? (lang === 'ru' ? activePlan.name_ru : activePlan.name_uz) : '—'}
              </h2>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${
              isExpired
                ? 'bg-rose-500 text-white'
                : isGrace
                ? 'bg-amber-500 text-white'
                : isTrial
                ? 'bg-amber-500 text-white'
                : 'bg-emerald-600 text-white'
            }`}>
              {isExpired
                ? t('subscription.expiredBadge')
                : isGrace
                ? t('subscription.graceTitle')
                : isTrial
                ? t('subscription.trialBadge', { days: subscription?.daysLeft || 0 })
                : t('subscription.activeBadge', { days: subscription?.daysLeft || 0 })}
            </span>
          </div>

          <p className="text-xs text-on-surface-variant">
            {isExpired
              ? t('subscription.expiredBanner')
              : isGrace
              ? t('subscription.graceBanner', { days: subscription?.graceDaysLeft || 0 })
              : t('subscription.validUntil', { date: expiresLabel })}
          </p>

          {/* Usage grid */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="rounded-2xl bg-surface/70 p-3 text-center">
              <p className="text-[10px] font-semibold text-on-surface-variant">{t('subscription.teachers')}</p>
              <p className="text-sm font-extrabold mt-1">
                {usage.teachersCount + usage.pendingInvitesCount} / {formatLimit(limits.maxTeachers)}
              </p>
            </div>
            <div className="rounded-2xl bg-surface/70 p-3 text-center">
              <p className="text-[10px] font-semibold text-on-surface-variant">{t('subscription.groups')}</p>
              <p className="text-sm font-extrabold mt-1">
                {usage.groupsCount} / {formatLimit(limits.maxGroups)}
              </p>
            </div>
            <div className="rounded-2xl bg-surface/70 p-3 text-center">
              <p className="text-[10px] font-semibold text-on-surface-variant">{t('subscription.students')}</p>
              <p className="text-sm font-extrabold mt-1">
                {usage.studentsCount} / {formatLimit(limits.maxStudents)}
              </p>
            </div>
          </div>
        </section>

        {!canManage && (
          <div className="m3-card text-xs text-on-surface-variant">
            {t('subscription.ownerOnly')}
          </div>
        )}

        {/* Plans List */}
        {canManage && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-on-surface-variant">
              {t('subscription.plansTitle')}
            </h2>
            <div className="space-y-3">
              {plans.map((plan) => {
                const isCurrent = activePlan?.slug === plan.slug && !isExpired && !isTrial
                return (
                  <div
                    key={plan.id}
                    className={`rounded-3xl border p-4 space-y-3 ${
                      isCurrent ? 'border-brand bg-brand/5' : 'border-outline-variant/40 bg-surface-container-low'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-base font-extrabold">{lang === 'ru' ? plan.name_ru : plan.name_uz}</h3>
                        <p className="text-xs text-on-surface-variant mt-0.5">
                          {t('subscription.planPayHint')}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-lg font-extrabold text-brand">{formatUZS(plan.price_uzs, false, lang)}</p>
                        <p className="text-[10px] text-on-surface-variant">/ {t('subscription.perMonth')}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="rounded-xl bg-surface-container px-2.5 py-1 font-semibold">
                        {t('subscription.teachersLimit')} {formatLimit(plan.max_teachers)}
                      </span>
                      <span className="rounded-xl bg-surface-container px-2.5 py-1 font-semibold">
                        {t('subscription.groupsLimit')} {formatLimit(plan.max_groups)}
                      </span>
                      <span className="rounded-xl bg-surface-container px-2.5 py-1 font-semibold">
                        {t('subscription.studentsLimit')} {formatLimit(plan.max_students)}
                      </span>
                    </div>

                    <button
                      onClick={() => handleSelectPlan(plan)}
                      disabled={createOrderMutation.isPending}
                      className="m3-btn-filled w-full py-3 text-xs font-bold"
                    >
                      {isCurrent
                        ? t('subscription.extend30')
                        : t('subscription.chooseAndPay')}
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* Recent Billing Transactions */}
        {visibleTransactions.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-on-surface-variant">
              {t('subscription.history')}
            </h2>
            <div className="space-y-2">
              {visibleTransactions.map((tx) => {
                const meta = statusMeta(tx.status)
                const StatusIcon = meta.icon
                const canResume = canManage && ['pending', 'preparing'].includes(tx.status)
                return (
                  <div key={tx.id} className="rounded-2xl border border-outline-variant/40 bg-surface-container-low p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">
                          {tx.plan ? (lang === 'ru' ? tx.plan.name_ru : tx.plan.name_uz) : t('subscription.title')} · {formatUZS(tx.amount, false, lang)}
                        </p>
                        <p className="text-[11px] text-on-surface-variant font-mono">
                          {tx.reference_code || tx.id.slice(0, 8)} · {formatZonedDate(tx.created_at, lang)}
                        </p>
                      </div>
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold shrink-0 ${meta.cls}`}>
                        <StatusIcon size={11} /> {meta.label}
                      </span>
                    </div>

                    {canResume && (
                      <div className="flex gap-2 pt-1">
                        <button
                          onClick={() => {
                            setNote(tx.receipt_note || '')
                            setActiveOrder({
                              orderId: tx.id,
                              referenceCode: tx.reference_code || tx.id.slice(0, 8),
                              amount: tx.amount,
                              plan: tx.plan,
                              cardNumber,
                              cardHolder,
                              botUsername: data.botUsername,
                            })
                          }}
                          className="m3-btn-sm-filled flex-1 text-xs"
                        >
                          {t('subscription.sendReceipt')}
                        </button>
                        <button
                          onClick={() => handleCancelOrder(tx.id)}
                          className="m3-btn-sm-tonal text-xs text-rose-500"
                        >
                          {t('subscription.cancel')}
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )}
      </div>

      {/* Manual Payment Modal */}
      <Modal
        isOpen={Boolean(activeOrder)}
        onClose={() => setActiveOrder(null)}
        title={t('subscription.manualPayTitle')}
      >
        {activeOrder && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-surface-container p-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-on-surface-variant">{t('subscription.planLabel')}</span>
                <span className="font-bold">{activeOrder.plan ? (lang === 'ru' ? activeOrder.plan.name_ru : activeOrder.plan.name_uz) : '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">{t('subscription.amountLabel')}</span>
                <span className="font-extrabold text-brand">{formatUZS(activeOrder.amount, false, lang)}</span>
              </div>
              {(hasCardDetails || activeOrder.cardNumber || activeOrder.cardHolder) && (
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-outline-variant/30">
                <div>
                  <p className="text-[11px] text-on-surface-variant">{t('subscription.cardNumber')}</p>
                  {(activeOrder.cardNumber || cardNumber) && (
                    <p className="font-mono font-bold text-sm">{activeOrder.cardNumber || cardNumber}</p>
                  )}
                  {(activeOrder.cardHolder || cardHolder) && (
                    <p className="text-[11px] text-on-surface-variant">{activeOrder.cardHolder || cardHolder}</p>
                  )}
                </div>
                {(activeOrder.cardNumber || cardNumber) && (
                <button
                  onClick={() => handleCopy(activeOrder.cardNumber || cardNumber, 'card')}
                  className="rounded-xl bg-brand/15 px-3 py-2 text-xs font-bold text-brand flex items-center gap-1"
                >
                  {copiedField === 'card' ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedField === 'card' ? t('subscription.copiedOk') : t('subscription.copyShort')}</span>
                </button>
                )}
              </div>
              )}
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-outline-variant/30">
                <div>
                  <p className="text-[11px] text-on-surface-variant">{t('subscription.paymentCode')}</p>
                  <p className="font-mono font-bold">{activeOrder.referenceCode}</p>
                </div>
                <button
                  onClick={() => handleCopy(activeOrder.referenceCode, 'ref')}
                  className="rounded-xl bg-surface-high px-3 py-2 text-xs font-bold flex items-center gap-1"
                >
                  {copiedField === 'ref' ? <Check size={14} /> : <Copy size={14} />}
                  <span>{t('subscription.code')}</span>
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">
                {t('subscription.noteLabel')}
              </label>
              <input
                className="m3-input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('subscription.notePlaceholder')}
              />
            </div>

            <button
              onClick={handleConfirmPaid}
              disabled={submitPaymentMutation.isPending}
              className="m3-btn-filled w-full py-3.5 flex items-center justify-center gap-2 text-xs font-bold"
            >
              <Send size={15} />
              <span>
                {submitPaymentMutation.isPending
                  ? t('subscription.sending')
                  : t('subscription.confirmTransfer')}
              </span>
            </button>

            <p className="text-[11px] text-center text-on-surface-variant">
              {t('subscription.afterPayHint')}
            </p>
          </div>
        )}
      </Modal>

      <BottomNav role={isAdmin ? 'admin' : 'teacher'} />
    </div>
  )
}
