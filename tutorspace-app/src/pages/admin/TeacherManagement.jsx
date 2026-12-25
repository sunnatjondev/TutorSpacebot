import { useState } from 'react'
import {
  GraduationCap,
  Plus,
  Coins,
  Copy,
  Check,
  CheckCircle2,
  Calendar,
  Layers,
  Users,
  Settings2,
  Share2,
} from 'lucide-react'
import { BottomNav } from '../../components/layout/BottomNav'
import { Modal } from '../../components/ui/Modal'
import { Avatar } from '../../components/ui/Avatar'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useTelegram } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { formatUZS } from '../../utils/currency'
import {
  useAdminTeachers,
  useAdminUpdateTeacher,
  useAdminTeacherInvite,
  useAdminPayroll,
  useAdminMarkSalaryPaid,
} from '../../hooks/api/useAdmin'

export default function TeacherManagement() {
  const { user, haptic, tg } = useTelegram()
  const { lang } = useI18n()

  const [activeTab, setActiveTab] = useState('teachers') // 'teachers' | 'payroll'
  const now = new Date()
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1)
  const [selectedYear, setSelectedYear] = useState(now.getFullYear())

  // Queries
  const { data: teachersData, isLoading: loadingTeachers, isError: teachersError, error: teachersErr, refetch: refetchTeachers, isFetching: fetchingTeachers } = useAdminTeachers(user?.id)
  const { data: payrollData, isLoading: loadingPayroll, isError: payrollError, error: payrollErr, refetch: refetchPayroll, isFetching: fetchingPayroll } = useAdminPayroll(user?.id, selectedMonth, selectedYear)

  // Mutations
  const updateTeacherMutation = useAdminUpdateTeacher()
  const inviteMutation = useAdminTeacherInvite()
  const markPaidMutation = useAdminMarkSalaryPaid()

  // Modals state
  const [editingTeacher, setEditingTeacher] = useState(null)
  const [inviteModalOpen, setInviteModalOpen] = useState(false)
  const [createdInviteLink, setCreatedInviteLink] = useState(null)
  const [copied, setCopied] = useState(false)

  // Form states
  const [salaryType, setSalaryType] = useState('fixed')
  const [salaryRate, setSalaryRate] = useState('50000')

  const teachers = teachersData?.teachers || []
  const payroll = payrollData?.payroll || []

  const handleCreateInvite = async () => {
    haptic?.medium()
    try {
      const res = await inviteMutation.mutateAsync({
        salary_type: salaryType,
        salary_rate: Number(salaryRate),
      })
      setCreatedInviteLink(res.inviteLink)
      haptic?.success?.()
    } catch (err) {
      haptic?.error?.()
      if (err?.message === 'subscription_expired') {
        alert(lang === 'ru' ? 'Срок подписки истёк! Продлите подписку в разделе Настройки → Подписка.' : "Obuna muddati tugagan! Sozlamalar → Obuna bo'limida yangilang.")
      } else if (err?.message === 'plan_limit_reached') {
        alert(lang === 'ru' ? 'Достигнут лимит учителей вашего тарифа! Обновите подписку.' : "Tarifingizdagi o'qituvchilar limitiga yetdingiz! Obunani yangilang.")
      } else {
        alert(err?.message || (lang === 'ru' ? 'Ошибка при создании приглашения' : 'Taklif yaratishda xatolik yuz berdi'))
      }
    }
  }

  const handleCopyLink = () => {
    if (!createdInviteLink) return
    navigator.clipboard.writeText(createdInviteLink)
    setCopied(true)
    haptic?.success?.()
    setTimeout(() => setCopied(false), 2000)
  }

  const handleSaveTeacherRate = async () => {
    if (!editingTeacher) return
    haptic?.medium()
    try {
      await updateTeacherMutation.mutateAsync({
        teacherId: editingTeacher.id,
        salary_type: salaryType,
        salary_rate: Number(salaryRate),
      })
      haptic?.success?.()
      setEditingTeacher(null)
    } catch {
      haptic?.error?.()
      alert(lang === 'ru' ? 'Ошибка сохранения' : 'Saqlashda xatolik yuz berdi')
    }
  }

  const handleMarkPaid = async (item) => {
    haptic?.medium()
    try {
      await markPaidMutation.mutateAsync({
        teacherId: item.teacherId,
        month: selectedMonth,
        year: selectedYear,
        amount: item.calculatedAmount,
      })
      haptic?.success?.()
    } catch {
      haptic?.error?.()
      alert(lang === 'ru' ? 'Ошибка при проведении выплаты' : 'To\'lovni tasdiqlashda xatolik yuz berdi')
    }
  }

  return (
    <div className="min-h-screen bg-surface-lowest pb-28 text-on-surface">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-outline-variant/30 bg-surface/80 px-5 py-4 backdrop-blur-md">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-secondary/10 text-secondary shadow-glow-sm">
              <GraduationCap size={24} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-on-surface">
                {lang === 'ru' ? 'Преподаватели и Зарплаты' : 'O\'qituvchilar va Maoshlar'}
              </h1>
              <p className="text-xs text-on-surface-variant">
                {lang === 'ru' ? 'Штат центра и расчет выплат' : 'Markaz jamoasi va oylik hisob-kitob'}
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              haptic?.medium()
              setCreatedInviteLink(null)
              setSalaryType('fixed')
              setSalaryRate('50000')
              setInviteModalOpen(true)
            }}
            className="flex items-center gap-1.5 rounded-full bg-brand px-3.5 py-2 text-xs font-bold text-on-brand shadow-sm active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
          >
            <Plus size={16} />
            <span>{lang === 'ru' ? 'Пригласить' : 'Taklif qilish'}</span>
          </button>
        </div>

        {/* Tab switcher */}
        <div className="mt-4 flex rounded-2xl bg-surface-container p-1">
          <button
            onClick={() => {
              haptic?.selection()
              setActiveTab('teachers')
            }}
            className={`flex-1 rounded-xl py-2 text-xs font-bold transition-colors ${
              activeTab === 'teachers'
                ? 'bg-surface text-brand shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {lang === 'ru' ? 'Преподаватели' : 'O\'qituvchilar'} ({teachers.length})
          </button>
          <button
            onClick={() => {
              haptic?.selection()
              setActiveTab('payroll')
            }}
            className={`flex-1 rounded-xl py-2 text-xs font-bold transition-colors ${
              activeTab === 'payroll'
                ? 'bg-surface text-brand shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {lang === 'ru' ? 'Ведомость зарплат' : 'Oylik hisob-kitob'}
          </button>
        </div>
      </header>

      <main className="space-y-4 px-5 pt-4">
        {activeTab === 'teachers' ? (
          /* TAB 1: TEACHERS LIST */
          teachersError && !teachersData ? (
            <QueryErrorState error={teachersErr} onRetry={refetchTeachers} retrying={fetchingTeachers} />
          ) : loadingTeachers ? (
            <div className="py-12 text-center text-on-surface-variant text-sm animate-pulse">
              {lang === 'ru' ? 'Загрузка списка учителей...' : 'O\'qituvchilar ro\'yxati yuklanmoqda...'}
            </div>
          ) : teachers.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-outline-variant/60 p-8 text-center text-on-surface-variant">
              <GraduationCap size={36} className="mx-auto mb-3 opacity-40 text-brand" />
              <p className="text-sm font-bold text-on-surface">
                {lang === 'ru' ? 'В центре пока нет учителей' : 'Markazda hali o\'qituvchilar yo\'q'}
              </p>
              <p className="mt-1 text-xs text-on-surface-variant">
                {lang === 'ru'
                  ? 'Нажмите «Пригласить», чтобы сгенерировать ссылку для нового преподавателя.'
                  : 'Yangi o\'qituvchini jamoaga qo\'shish uchun "Taklif qilish" tugmasini bosing.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {teachers.map((teacher) => (
                <div
                  key={teacher.id}
                  className="rounded-3xl border border-outline-variant/40 bg-surface-container-low p-4 shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Avatar name={teacher.name} photoUrl={teacher.photo_url} size="md" />
                      <div>
                        <h2 className="text-sm font-bold text-on-surface">{teacher.name}</h2>
                        {teacher.username && (
                          <p className="text-xs text-on-surface-variant">@{teacher.username}</p>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        haptic?.selection()
                        setEditingTeacher(teacher)
                        setSalaryType(teacher.salary_type || 'fixed')
                        setSalaryRate(String(teacher.salary_rate || '50000'))
                      }}
                      className="rounded-xl border border-outline-variant/60 p-2 text-on-surface-variant hover:bg-surface-container active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
                    >
                      <Settings2 size={16} />
                    </button>
                  </div>

                  {/* Teacher stats */}
                  <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-2xl bg-surface-container-lowest p-2.5 text-center text-xs">
                    <div>
                      <p className="text-[10px] text-on-surface-variant">{lang === 'ru' ? 'Группы' : 'Guruhlar'}</p>
                      <p className="mt-0.5 font-bold text-on-surface">{teacher.groupsCount}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-on-surface-variant">{lang === 'ru' ? 'Ученики' : 'O\'quvchilar'}</p>
                      <p className="mt-0.5 font-bold text-on-surface">{teacher.studentsCount}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-on-surface-variant">{lang === 'ru' ? 'Ставка' : 'Stavka'}</p>
                      <p className="mt-0.5 font-bold text-brand">
                        {teacher.salary_type === 'percent'
                          ? `${teacher.salary_rate}%`
                          : formatUZS(teacher.salary_rate)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          /* TAB 2: PAYROLL CALCULATION */
          <div className="space-y-4">
            {/* Period Selector */}
            <div className="flex items-center justify-between rounded-2xl border border-outline-variant/30 bg-surface-container-low px-4 py-3">
              <span className="text-xs font-semibold text-on-surface-variant">
                {lang === 'ru' ? 'Расчетный месяц:' : 'Hisob-kitob oyi:'}
              </span>
              <div className="flex gap-2">
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="rounded-lg border border-outline-variant/60 bg-surface px-2.5 py-1 text-xs font-bold text-on-surface"
                >
                  {[...Array(12)].map((_, i) => (
                    <option key={i + 1} value={i + 1}>
                      {new Date(2026, i, 1).toLocaleString(lang === 'ru' ? 'ru' : 'uz', { month: 'long' })}
                    </option>
                  ))}
                </select>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="rounded-lg border border-outline-variant/60 bg-surface px-2.5 py-1 text-xs font-bold text-on-surface"
                >
                  <option value={2026}>2026</option>
                  <option value={2027}>2027</option>
                </select>
              </div>
            </div>

            {payrollError && !payrollData ? (
              <QueryErrorState error={payrollErr} onRetry={refetchPayroll} retrying={fetchingPayroll} />
            ) : loadingPayroll ? (
              <div className="py-12 text-center text-on-surface-variant text-sm animate-pulse">
                {lang === 'ru' ? 'Расчет зарплат...' : 'Maoshlar hisoblanmoqda...'}
              </div>
            ) : payroll.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-outline-variant/60 p-8 text-center text-on-surface-variant">
                <Coins size={36} className="mx-auto mb-3 opacity-40 text-brand" />
                <p className="text-xs">
                  {lang === 'ru' ? 'Нет данных для начисления за выбранный период' : 'Tanlangan oy uchun hisob-kitob ma\'lumoti yo\'q'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {payroll.map((item) => {
                  const isPaid = item.status === 'paid'

                  return (
                    <div
                      key={item.teacherId}
                      className="rounded-3xl border border-outline-variant/40 bg-surface-container-low p-4 shadow-sm"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <h2 className="text-sm font-bold text-on-surface">{item.name}</h2>
                          <p className="text-xs text-on-surface-variant">
                            {item.salary_type === 'percent'
                              ? `${item.salary_rate}% tushumdan (Jami: ${formatUZS(item.totalRevenue)})`
                              : `${formatUZS(item.salary_rate)} / dars (${item.lessonsCount} ta o'tilgan dars)`}
                          </p>
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                            isPaid
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                          }`}
                        >
                          {isPaid
                            ? (lang === 'ru' ? 'Выплачено' : 'To\'langan')
                            : (lang === 'ru' ? 'К выплате' : 'To\'lanishi kerak')}
                        </span>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-outline-variant/30 pt-3">
                        <div>
                          <p className="text-[11px] text-on-surface-variant">
                            {lang === 'ru' ? 'Сумма к начислению:' : 'Hisoblangan maosh:'}
                          </p>
                          <p className="text-base font-extrabold text-on-surface">
                            {formatUZS(item.calculatedAmount)}
                          </p>
                        </div>

                        {!isPaid && (
                          <button
                            onClick={() => handleMarkPaid(item)}
                            className="flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
                          >
                            <CheckCircle2 size={16} />
                            <span>{lang === 'ru' ? 'Отметить выплату' : 'To\'landi deb belgilash'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Invite Teacher Modal */}
      <Modal
        isOpen={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        title={lang === 'ru' ? 'Пригласить преподавателя' : 'O\'qituvchini jamoaga taklif qilish'}
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">
              {lang === 'ru' ? 'Тип оплаты труда' : 'Haq to\'lash turi'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSalaryType('fixed')}
                className={`rounded-xl border p-2.5 text-xs font-bold transition-colors ${
                  salaryType === 'fixed'
                    ? 'border-brand bg-brand/10 text-brand'
                    : 'border-outline-variant/60 text-on-surface-variant'
                }`}
              >
                {lang === 'ru' ? 'Фикс за урок' : 'Darsbay (soatiga)'}
              </button>
              <button
                type="button"
                onClick={() => setSalaryType('percent')}
                className={`rounded-xl border p-2.5 text-xs font-bold transition-colors ${
                  salaryType === 'percent'
                    ? 'border-brand bg-brand/10 text-brand'
                    : 'border-outline-variant/60 text-on-surface-variant'
                }`}
              >
                {lang === 'ru' ? '% от оплат группы' : '% tushumdan'}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">
              {salaryType === 'fixed'
                ? (lang === 'ru' ? 'Ставка за один проведенный урок (в сумах)' : 'Bitta dars uchun stavka (so\'mda)')
                : (lang === 'ru' ? 'Процент от собранных платежей (1 - 100%)' : 'Yig\'ilgan to\'lovlardan foiz (1 - 100%)')}
            </label>
            <input
              type="number"
              className="m3-input"
              value={salaryRate}
              onChange={(e) => setSalaryRate(e.target.value)}
              placeholder={salaryType === 'fixed' ? 'Masalan: 50000' : 'Masalan: 40'}
            />
          </div>

          {createdInviteLink ? (
            <div className="rounded-2xl border border-brand/30 bg-brand/5 p-4 text-center space-y-3">
              <p className="text-xs font-bold text-brand">
                {lang === 'ru' ? '✅ Ссылка-приглашение создана!' : '✅ Taklif havolasi tayyor!'}
              </p>
              <div className="break-all rounded-xl bg-surface p-2 text-xs font-mono text-on-surface-variant border border-outline-variant/40">
                {createdInviteLink}
              </div>
              <button
                onClick={handleCopyLink}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-brand py-3 text-xs font-bold text-on-brand shadow-sm active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
                <span>{copied ? (lang === 'ru' ? 'Скопировано!' : 'Nusxalandi!') : (lang === 'ru' ? 'Скопировать ссылку' : 'Havolani nusxalash')}</span>
              </button>
            </div>
          ) : (
            <button
              onClick={handleCreateInvite}
              className="w-full rounded-2xl bg-brand py-3.5 text-xs font-bold text-on-brand shadow-sm active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
            >
              {lang === 'ru' ? 'Сгенерировать ссылку' : 'Taklif havolasini yaratish'}
            </button>
          )}
        </div>
      </Modal>

      {/* Edit Teacher Rate Modal */}
      <Modal
        isOpen={!!editingTeacher}
        onClose={() => setEditingTeacher(null)}
        title={`${lang === 'ru' ? 'Настройки ставки:' : 'Stavka sozlamalari:'} ${editingTeacher?.name || ''}`}
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">
              {lang === 'ru' ? 'Тип начисления' : 'Hisoblash turi'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSalaryType('fixed')}
                className={`rounded-xl border p-2.5 text-xs font-bold transition-colors ${
                  salaryType === 'fixed'
                    ? 'border-brand bg-brand/10 text-brand'
                    : 'border-outline-variant/60 text-on-surface-variant'
                }`}
              >
                {lang === 'ru' ? 'Фикс за урок' : 'Darsbay (soatiga)'}
              </button>
              <button
                type="button"
                onClick={() => setSalaryType('percent')}
                className={`rounded-xl border p-2.5 text-xs font-bold transition-colors ${
                  salaryType === 'percent'
                    ? 'border-brand bg-brand/10 text-brand'
                    : 'border-outline-variant/60 text-on-surface-variant'
                }`}
              >
                {lang === 'ru' ? '% от оплат' : '% tushumdan'}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">
              {salaryType === 'fixed'
                ? (lang === 'ru' ? 'Ставка за урок (UZS)' : 'Bitta dars uchun stavka (so\'mda)')
                : (lang === 'ru' ? 'Процент от группы (%)' : 'Guruhdan foiz (%)')}
            </label>
            <input
              type="number"
              className="m3-input"
              value={salaryRate}
              onChange={(e) => setSalaryRate(e.target.value)}
            />
          </div>

          <button
            onClick={handleSaveTeacherRate}
            className="w-full rounded-2xl bg-brand py-3.5 text-xs font-bold text-on-brand shadow-sm active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
          >
            {lang === 'ru' ? 'Сохранить изменения' : 'O\'zgarishlarni saqlash'}
          </button>
        </div>
      </Modal>

      <BottomNav role="admin" />
    </div>
  )
}
