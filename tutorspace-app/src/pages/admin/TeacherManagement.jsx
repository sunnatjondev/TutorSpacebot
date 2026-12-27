import { useState } from 'react'
import {
  GraduationCap,
  Plus,
  Coins,
  Copy,
  Check,
  CheckCircle2,
  Settings2,
} from 'lucide-react'
import { BottomNav } from '../../components/layout/BottomNav'
import { Modal } from '../../components/ui/Modal'
import { Avatar } from '../../components/ui/Avatar'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useTelegram } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { formatUZS } from '../../utils/currency'
import { getZonedMonthLabel, getZonedNowParts } from '../../utils/timezone'
import { subscriptionErrorMessage } from '../../utils/subscriptionErrors'
import {
  useAdminTeachers,
  useAdminUpdateTeacher,
  useAdminTeacherInvite,
  useAdminPayroll,
  useAdminMarkSalaryPaid,
} from '../../hooks/api/useAdmin'

function parseSalaryRate(salaryType, raw) {
  const value = Number(raw)
  if (!Number.isFinite(value)) return null
  if (salaryType === 'percent') {
    if (value < 1 || value > 100) return null
    return value
  }
  if (value <= 0) return null
  return value
}

export default function TeacherManagement() {
  const { user, haptic, showAlert } = useTelegram()
  const { t, lang } = useI18n()

  const [activeTab, setActiveTab] = useState('teachers')
  const now = getZonedNowParts()
  const currentYear = now.year
  const yearOptions = [currentYear - 1, currentYear, currentYear + 1]
  const [selectedMonth, setSelectedMonth] = useState(now.month)
  const [selectedYear, setSelectedYear] = useState(currentYear)

  const { data: teachersData, isLoading: loadingTeachers, isError: teachersError, error: teachersErr, refetch: refetchTeachers, isFetching: fetchingTeachers } = useAdminTeachers(user?.id)
  const { data: payrollData, isLoading: loadingPayroll, isError: payrollError, error: payrollErr, refetch: refetchPayroll, isFetching: fetchingPayroll } = useAdminPayroll(user?.id, selectedMonth, selectedYear)

  const updateTeacherMutation = useAdminUpdateTeacher()
  const inviteMutation = useAdminTeacherInvite()
  const markPaidMutation = useAdminMarkSalaryPaid()

  const [editingTeacher, setEditingTeacher] = useState(null)
  const [inviteModalOpen, setInviteModalOpen] = useState(false)
  const [createdInviteLink, setCreatedInviteLink] = useState(null)
  const [copied, setCopied] = useState(false)

  const [salaryType, setSalaryType] = useState('fixed')
  const [salaryRate, setSalaryRate] = useState('50000')

  const teachers = teachersData?.teachers || []
  const payroll = payrollData?.payroll || []

  const handleCreateInvite = async () => {
    const parsedRate = parseSalaryRate(salaryType, salaryRate)
    if (parsedRate == null) {
      await showAlert(t('admin.invalidRate'))
      return
    }
    haptic?.medium()
    try {
      const res = await inviteMutation.mutateAsync({
        salary_type: salaryType,
        salary_rate: parsedRate,
      })
      setCreatedInviteLink(res.inviteLink)
      haptic?.success?.()
    } catch (err) {
      haptic?.error?.()
      if (err?.message === 'plan_limit_reached') {
        await showAlert(t('admin.planLimit'))
      } else if (err?.status === 402 || err?.code) {
        await showAlert(subscriptionErrorMessage(err, t))
      } else {
        await showAlert(err?.message || t('admin.inviteError'))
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
    const parsedRate = parseSalaryRate(salaryType, salaryRate)
    if (parsedRate == null) {
      await showAlert(t('admin.invalidRate'))
      return
    }
    haptic?.medium()
    try {
      await updateTeacherMutation.mutateAsync({
        teacherId: editingTeacher.id,
        salary_type: salaryType,
        salary_rate: parsedRate,
      })
      haptic?.success?.()
      setEditingTeacher(null)
    } catch {
      haptic?.error?.()
      await showAlert(t('admin.saveError'))
    }
  }

  const handleMarkPaid = async (item) => {
    haptic?.medium()
    try {
      await markPaidMutation.mutateAsync({
        teacherId: item.teacherId,
        month: selectedMonth,
        year: selectedYear,
      })
      haptic?.success?.()
    } catch {
      haptic?.error?.()
      await showAlert(t('admin.payoutError'))
    }
  }

  return (
    <div className="min-h-screen bg-surface-lowest pb-28 text-on-surface">
      <header className="sticky top-0 z-20 border-b border-outline-variant/30 bg-surface/80 px-5 py-4 backdrop-blur-md">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-secondary/10 text-secondary shadow-glow-sm">
              <GraduationCap size={24} />
            </div>
            <div>
              <h1 className="text-lg font-bold text-on-surface">{t('admin.teachersTitle')}</h1>
              <p className="text-xs text-on-surface-variant">{t('admin.teachersSubtitle')}</p>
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
            <span>{t('admin.invite')}</span>
          </button>
        </div>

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
            {t('admin.teachersTab')} ({teachers.length})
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
            {t('admin.payrollTab')}
          </button>
        </div>
      </header>

      <main className="space-y-4 px-5 pt-4">
        {activeTab === 'teachers' ? (
          teachersError && !teachersData ? (
            <QueryErrorState error={teachersErr} onRetry={refetchTeachers} retrying={fetchingTeachers} />
          ) : loadingTeachers ? (
            <div className="py-12 text-center text-on-surface-variant text-sm animate-pulse">
              {t('admin.loadingTeachers')}
            </div>
          ) : teachers.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-outline-variant/60 p-8 text-center text-on-surface-variant">
              <GraduationCap size={36} className="mx-auto mb-3 opacity-40 text-brand" />
              <p className="text-sm font-bold text-on-surface">{t('admin.noTeachers')}</p>
              <p className="mt-1 text-xs text-on-surface-variant">{t('admin.noTeachersHint')}</p>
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

                  <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-2xl bg-surface-container-lowest p-2.5 text-center text-xs">
                    <div>
                      <p className="text-[10px] text-on-surface-variant">{t('admin.groups')}</p>
                      <p className="mt-0.5 font-bold text-on-surface">{teacher.groupsCount}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-on-surface-variant">{t('admin.students')}</p>
                      <p className="mt-0.5 font-bold text-on-surface">{teacher.studentsCount}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-on-surface-variant">{t('admin.rate')}</p>
                      <p className="mt-0.5 font-bold text-brand">
                        {teacher.salary_type === 'percent'
                          ? `${teacher.salary_rate}%`
                          : formatUZS(teacher.salary_rate, false, lang)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-2xl border border-outline-variant/30 bg-surface-container-low px-4 py-3">
              <span className="text-xs font-semibold text-on-surface-variant">{t('admin.payrollMonth')}</span>
              <div className="flex gap-2">
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="rounded-lg border border-outline-variant/60 bg-surface px-2.5 py-1 text-xs font-bold text-on-surface"
                >
                  {[...Array(12)].map((_, i) => (
                    <option key={i + 1} value={i + 1}>
                      {getZonedMonthLabel(i + 1, lang, 'long')}
                    </option>
                  ))}
                </select>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="rounded-lg border border-outline-variant/60 bg-surface px-2.5 py-1 text-xs font-bold text-on-surface"
                >
                  {yearOptions.map((year) => (
                    <option key={year} value={year}>{year}</option>
                  ))}
                </select>
              </div>
            </div>

            {payrollError && !payrollData ? (
              <QueryErrorState error={payrollErr} onRetry={refetchPayroll} retrying={fetchingPayroll} />
            ) : loadingPayroll ? (
              <div className="py-12 text-center text-on-surface-variant text-sm animate-pulse">
                {t('admin.loadingPayroll')}
              </div>
            ) : payroll.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-outline-variant/60 p-8 text-center text-on-surface-variant">
                <Coins size={36} className="mx-auto mb-3 opacity-40 text-brand" />
                <p className="text-xs">{t('admin.noPayroll')}</p>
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
                              ? t('admin.percentRate', { rate: item.salary_rate, total: formatUZS(item.totalRevenue, false, lang) })
                              : t('admin.fixedRate', { rate: formatUZS(item.salary_rate, false, lang), count: item.lessonsCount })}
                          </p>
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                            isPaid
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                          }`}
                        >
                          {isPaid ? t('admin.paid') : t('admin.due')}
                        </span>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-outline-variant/30 pt-3">
                        <div>
                          <p className="text-[11px] text-on-surface-variant">{t('admin.calculated')}</p>
                          <p className="text-base font-extrabold text-on-surface">
                            {formatUZS(item.calculatedAmount, false, lang)}
                          </p>
                        </div>

                        {!isPaid && (
                          <button
                            onClick={() => handleMarkPaid(item)}
                            className="flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
                          >
                            <CheckCircle2 size={16} />
                            <span>{t('admin.markPaid')}</span>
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

      <Modal
        isOpen={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        title={t('admin.inviteTitle')}
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">{t('admin.payType')}</label>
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
                {t('admin.fixedPerLesson')}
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
                {t('admin.percentOfPayments')}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">
              {salaryType === 'fixed' ? t('admin.fixedRateLabel') : t('admin.percentRateLabel')}
            </label>
            <input
              type="number"
              className="m3-input"
              value={salaryRate}
              onChange={(e) => setSalaryRate(e.target.value)}
              placeholder={salaryType === 'fixed' ? '50000' : '40'}
            />
          </div>

          {createdInviteLink ? (
            <div className="rounded-2xl border border-brand/30 bg-brand/5 p-4 text-center space-y-3">
              <p className="text-xs font-bold text-brand">{t('admin.inviteReady')}</p>
              <div className="break-all rounded-xl bg-surface p-2 text-xs font-mono text-on-surface-variant border border-outline-variant/40">
                {createdInviteLink}
              </div>
              <button
                onClick={handleCopyLink}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-brand py-3 text-xs font-bold text-on-brand shadow-sm active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
                <span>{copied ? t('common.copied') : t('admin.copyLink')}</span>
              </button>
            </div>
          ) : (
            <button
              onClick={handleCreateInvite}
              className="w-full rounded-2xl bg-brand py-3.5 text-xs font-bold text-on-brand shadow-sm active:scale-95 transition-[transform,background-color,color,border-color,opacity]"
            >
              {t('admin.generateLink')}
            </button>
          )}
        </div>
      </Modal>

      <Modal
        isOpen={!!editingTeacher}
        onClose={() => setEditingTeacher(null)}
        title={t('admin.editRateTitle', { name: editingTeacher?.name || '' })}
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">{t('admin.calcType')}</label>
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
                {t('admin.fixedPerLesson')}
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
                {t('admin.percentOfGroup')}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">
              {salaryType === 'fixed' ? t('admin.fixedRateLabel') : t('admin.percentRateLabel')}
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
            {t('admin.saveChanges')}
          </button>
        </div>
      </Modal>

      <BottomNav role="admin" />
    </div>
  )
}
