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
  const { lang } = useI18n()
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

  const isRu = lang === 'ru'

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
      await showAlert(err.message || (isRu ? 'Не удалось создать заявку' : "Buyurtma yaratib bo'lmadi"))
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
      await showAlert(
        isRu
          ? 'Отлично! Перейдите в чат с ботом и отправьте скриншот чека (или нажмите «Отправить без фото»).'
          : "Ajoyib! Bot chatiga o'tib to'lov chekini (skrinshot) yuboring yoki «Rasmsiz yuborish» tugmasini bosing."
      )
      openTelegramLink(`https://t.me/${botUsername}`)
    } catch (err) {
      haptic?.error?.()
      await showAlert(err.message || (isRu ? 'Ошибка отправки заявки' : "So'rov yuborishda xatolik"))
    }
  }

  const handleCancelOrder = async (orderId) => {
    const ok = await showConfirm(isRu ? 'Отменить эту заявку на оплату?' : "Ushbu to'lov so'rovini bekor qilasizmi?")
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
    if (status === 'paid') return { label: isRu ? 'Подтверждено' : 'Tasdiqlandi', cls: 'bg-emerald-500/15 text-emerald-500', icon: CheckCircle2 }
    if (status === 'pending_review') return { label: isRu ? 'На проверке' : 'Tekshirilmoqda', cls: 'bg-amber-500/15 text-amber-500', icon: Clock }
    if (status === 'preparing') return { label: isRu ? 'Ждёт чек' : 'Chek kutilmoqda', cls: 'bg-sky-500/15 text-sky-500', icon: Clock }
    if (status === 'cancelled') return { label: isRu ? 'Отменено' : 'Bekor qilindi', cls: 'bg-rose-500/15 text-rose-500', icon: XCircle }
    return { label: isRu ? 'Ожидает оплаты' : "To'lov kutilmoqda", cls: 'bg-surface-high text-on-surface-variant', icon: Clock }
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
        <p className="text-sm text-on-surface-variant">{error?.message || (isRu ? 'Ошибка загрузки подписки' : "Obuna ma'lumotlarini yuklab bo'lmadi")}</p>
        <button className="m3-btn-filled px-6" onClick={() => refetch()}>
          {isRu ? 'Повторить' : 'Qayta urinish'}
        </button>
        <BottomNav role={isAdmin ? 'admin' : 'teacher'} />
      </div>
    )
  }

  const { center, canManage, subscription, plans = [], transactions = [], cardNumber, cardHolder } = data
  const usage = subscription?.usage || { teachersCount: 0, pendingInvitesCount: 0, groupsCount: 0, studentsCount: 0 }
  const limits = subscription?.limits || {}
  const activePlan = subscription?.plan
  const isExpired = subscription?.status === 'expired'
  const isTrial = subscription?.status === 'trial'
  const expiresLabel = subscription?.expiresAt
    ? new Date(subscription.expiresAt).toLocaleDateString(isRu ? 'ru-RU' : 'uz-UZ', { day: 'numeric', month: 'long', year: 'numeric' })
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
              {isRu ? 'Подписка' : 'Obuna'}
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
            : isTrial
            ? 'border-amber-500/40 bg-amber-500/10'
            : 'border-brand/30 bg-brand/10'
        }`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                {isRu ? 'Текущий тариф' : 'Joriy tarif'}
              </p>
              <h2 className="text-2xl font-extrabold mt-0.5">
                {activePlan ? (isRu ? activePlan.name_ru : activePlan.name_uz) : '—'}
              </h2>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${
              isExpired
                ? 'bg-rose-500 text-white'
                : isTrial
                ? 'bg-amber-500 text-white'
                : 'bg-emerald-600 text-white'
            }`}>
              {isExpired
                ? (isRu ? 'Истёк' : 'Tugagan')
                : isTrial
                ? (isRu ? `Триал · ${subscription?.daysLeft || 0} дн.` : `Sinov · ${subscription?.daysLeft || 0} kun`)
                : (isRu ? `Активен · ${subscription?.daysLeft || 0} дн.` : `Faol · ${subscription?.daysLeft || 0} kun`)}
            </span>
          </div>

          <p className="text-xs text-on-surface-variant">
            {isExpired
              ? (isRu ? 'Срок действия закончился. Оплатите тариф ниже, чтобы продолжить создавать группы, уроки и учеников.' : "Obuna muddati tugagan. Yangi guruh, dars va o'quvchi qo'shish uchun tarifni yangilang.")
              : (isRu ? `Действует до: ${expiresLabel}` : `Amal qilish muddati: ${expiresLabel}`)}
          </p>

          {/* Usage grid */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="rounded-2xl bg-surface/70 p-3 text-center">
              <p className="text-[10px] font-semibold text-on-surface-variant">{isRu ? 'Учителя' : "O'qituvchilar"}</p>
              <p className="text-sm font-extrabold mt-1">
                {usage.teachersCount + usage.pendingInvitesCount} / {formatLimit(limits.maxTeachers)}
              </p>
            </div>
            <div className="rounded-2xl bg-surface/70 p-3 text-center">
              <p className="text-[10px] font-semibold text-on-surface-variant">{isRu ? 'Группы' : 'Guruhlar'}</p>
              <p className="text-sm font-extrabold mt-1">
                {usage.groupsCount} / {formatLimit(limits.maxGroups)}
              </p>
            </div>
            <div className="rounded-2xl bg-surface/70 p-3 text-center">
              <p className="text-[10px] font-semibold text-on-surface-variant">{isRu ? 'Ученики' : "O'quvchilar"}</p>
              <p className="text-sm font-extrabold mt-1">
                {usage.studentsCount} / {formatLimit(limits.maxStudents)}
              </p>
            </div>
          </div>
        </section>

        {!canManage && (
          <div className="m3-card text-xs text-on-surface-variant">
            {isRu
              ? 'Управлять подпиской и оплачивать тариф может только владелец / администратор вашего учебного центра.'
              : "Obunani boshqarish va to'lov qilish faqat o'quv markazingiz egasi / administratori uchun mavjud."}
          </div>
        )}

        {/* Plans List */}
        {canManage && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-on-surface-variant">
              {isRu ? 'Тарифные планы (30 дней)' : 'Tarif rejalari (30 kun)'}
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
                        <h3 className="text-base font-extrabold">{isRu ? plan.name_ru : plan.name_uz}</h3>
                        <p className="text-xs text-on-surface-variant mt-0.5">
                          {isRu ? 'Оплата переводом · ручное подтверждение' : "Karta orqali o'tkazma · qo'lda tasdiqlash"}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-lg font-extrabold text-brand">{formatUZS(plan.price_uzs)}</p>
                        <p className="text-[10px] text-on-surface-variant">/ {isRu ? 'мес' : 'oy'}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="rounded-xl bg-surface-container px-2.5 py-1 font-semibold">
                        {isRu ? 'Учителей:' : "O'qituvchi:"} {formatLimit(plan.max_teachers)}
                      </span>
                      <span className="rounded-xl bg-surface-container px-2.5 py-1 font-semibold">
                        {isRu ? 'Групп:' : 'Guruh:'} {formatLimit(plan.max_groups)}
                      </span>
                      <span className="rounded-xl bg-surface-container px-2.5 py-1 font-semibold">
                        {isRu ? 'Учеников:' : "O'quvchi:"} {formatLimit(plan.max_students)}
                      </span>
                    </div>

                    <button
                      onClick={() => handleSelectPlan(plan)}
                      disabled={createOrderMutation.isPending}
                      className="m3-btn-filled w-full py-3 text-xs font-bold"
                    >
                      {isCurrent
                        ? (isRu ? 'Продлить ещё на 30 дней' : 'Yana 30 kunga uzaytirish')
                        : (isRu ? 'Выбрать и оплатить' : "Tanlash va to'lash")}
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* Recent Billing Transactions */}
        {transactions.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-on-surface-variant">
              {isRu ? 'История заявок' : "To'lov so'rovlari tarixi"}
            </h2>
            <div className="space-y-2">
              {transactions.map((tx) => {
                const meta = statusMeta(tx.status)
                const StatusIcon = meta.icon
                const canResume = canManage && ['pending', 'preparing'].includes(tx.status)
                return (
                  <div key={tx.id} className="rounded-2xl border border-outline-variant/40 bg-surface-container-low p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">
                          {tx.plan ? (isRu ? tx.plan.name_ru : tx.plan.name_uz) : 'Plan'} · {formatUZS(tx.amount)}
                        </p>
                        <p className="text-[11px] text-on-surface-variant font-mono">
                          {tx.reference_code || tx.id.slice(0, 8)} · {new Date(tx.created_at).toLocaleDateString(isRu ? 'ru-RU' : 'uz-UZ')}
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
                          {isRu ? 'Отправить чек' : 'Chek yuborish'}
                        </button>
                        <button
                          onClick={() => handleCancelOrder(tx.id)}
                          className="m3-btn-sm-tonal text-xs text-rose-500"
                        >
                          {isRu ? 'Отмена' : 'Bekor qilish'}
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
        title={isRu ? 'Ручная оплата переводом' : "Karta orqali qo'lda to'lash"}
      >
        {activeOrder && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-surface-container p-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-on-surface-variant">{isRu ? 'Тариф:' : 'Tarif:'}</span>
                <span className="font-bold">{activeOrder.plan ? (isRu ? activeOrder.plan.name_ru : activeOrder.plan.name_uz) : '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">{isRu ? 'Сумма:' : 'Summa:'}</span>
                <span className="font-extrabold text-brand">{formatUZS(activeOrder.amount)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-outline-variant/30">
                <div>
                  <p className="text-[11px] text-on-surface-variant">{isRu ? 'Номер карты' : 'Karta raqami'}</p>
                  <p className="font-mono font-bold text-sm">{activeOrder.cardNumber || cardNumber}</p>
                  {(activeOrder.cardHolder || cardHolder) && (
                    <p className="text-[11px] text-on-surface-variant">{activeOrder.cardHolder || cardHolder}</p>
                  )}
                </div>
                <button
                  onClick={() => handleCopy(activeOrder.cardNumber || cardNumber, 'card')}
                  className="rounded-xl bg-brand/15 px-3 py-2 text-xs font-bold text-brand flex items-center gap-1"
                >
                  {copiedField === 'card' ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedField === 'card' ? (isRu ? 'ОК' : 'OK') : (isRu ? 'Копир.' : 'Nusxa')}</span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-outline-variant/30">
                <div>
                  <p className="text-[11px] text-on-surface-variant">{isRu ? 'Код платежа' : "To'lov kodi"}</p>
                  <p className="font-mono font-bold">{activeOrder.referenceCode}</p>
                </div>
                <button
                  onClick={() => handleCopy(activeOrder.referenceCode, 'ref')}
                  className="rounded-xl bg-surface-high px-3 py-2 text-xs font-bold flex items-center gap-1"
                >
                  {copiedField === 'ref' ? <Check size={14} /> : <Copy size={14} />}
                  <span>{isRu ? 'Код' : 'Kod'}</span>
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">
                {isRu ? 'Комментарий (последние 4 цифры карты, имя и т.д.)' : "Izoh (karta oxirgi 4 raqami, ism va h.k.)"}
              </label>
              <input
                className="m3-input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={isRu ? 'Например: оплатил с карты *1234' : 'Masalan: *1234 kartadan yubordim'}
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
                  ? (isRu ? 'Отправка...' : 'Yuborilmoqda...')
                  : (isRu ? 'Я перевёл — отправить чек в бот' : "O'tkazdim — botda chek yuborish")}
              </span>
            </button>

            <p className="text-[11px] text-center text-on-surface-variant">
              {isRu
                ? 'После нажатия откроется бот — отправьте туда скриншот перевода. Администратор проверит платёж и активирует подписку.'
                : "Tugmani bosgach bot ochiladi — o'tkazma skrinshotini yuboring. Administrator tekshirib obunani faollashtiradi."}
            </p>
          </div>
        )}
      </Modal>

      <BottomNav role={isAdmin ? 'admin' : 'teacher'} />
    </div>
  )
}
