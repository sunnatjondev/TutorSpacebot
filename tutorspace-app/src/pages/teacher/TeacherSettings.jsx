import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useLocation } from 'react-router-dom'
import { Bell, Globe, Trash2, Moon, Sun, CreditCard, ChevronRight } from 'lucide-react'
import { useTheme } from '../../hooks/useTheme.jsx'
import { BottomNav } from '../../components/layout/BottomNav'
import { Avatar } from '../../components/ui/Avatar'
import { Modal } from '../../components/ui/Modal'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useTelegram } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { upsertTelegramUser, updateNotificationPreferences } from '../../hooks/api/auth'
import { deleteUserAccount, fetchTeacherExport } from '../../lib/backend'
import { clearAccountStorage } from '../../utils/storage'
import { TestLabPanel } from '../../components/dev/TestLabPanel.jsx'

function NotificationToggle({ value, onChange }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      className={`toggle ${value ? 'bg-primary' : 'bg-surface-highest'}`}
    >
      <span className={`toggle-knob ${value ? 'translate-x-5 bg-on-primary' : 'translate-x-0 bg-outline'}`} />
    </button>
  )
}

export default function TeacherSettings() {
  const { user, haptic, showConfirm, showAlert } = useTelegram()
  const { theme, toggleTheme } = useTheme()
  const { t, lang, setLanguage, languages } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const isAdmin = location.pathname.startsWith('/admin')
  const queryClient = useQueryClient()

  const { data: dbUser, isError: settingsError, error: settingsErr, refetch: refetchSettings, isFetching: fetchingSettings } = useQuery({
    queryKey: ['user-settings', user?.id],
    queryFn: () => upsertTelegramUser(),
    enabled: !!user?.id,
  })

  const [notificationOverrides, setNotificationOverrides] = useState({})
  const [ownerDeleteModalOpen, setOwnerDeleteModalOpen] = useState(false)
  const [ownerDeleteText, setOwnerDeleteText] = useState('')
  const [deletingOwner, setDeletingOwner] = useState(false)
  const lessonReminders = notificationOverrides.lesson_reminders_enabled ?? dbUser?.lesson_reminders_enabled ?? true
  const paymentAlerts = notificationOverrides.payment_alerts_enabled ?? dbUser?.payment_alerts_enabled ?? true
  const postLesson = notificationOverrides.post_lesson_enabled ?? dbUser?.post_lesson_enabled ?? false
  const [exportingType, setExportingType] = useState(null)

  const mutation = useMutation({
    mutationFn: (payload) => updateNotificationPreferences(user.id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['user-settings', user?.id] })
    }
  })

  const handleToggleLessonReminders = (value) => {
    haptic?.selection()
    setNotificationOverrides((current) => ({ ...current, lesson_reminders_enabled: value }))
    mutation.mutate({ lesson_reminders_enabled: value })
  }

  const handleTogglePaymentAlerts = (value) => {
    haptic?.selection()
    setNotificationOverrides((current) => ({ ...current, payment_alerts_enabled: value }))
    mutation.mutate({ payment_alerts_enabled: value })
  }

  const handleTogglePostLesson = (value) => {
    haptic?.selection()
    setNotificationOverrides((current) => ({ ...current, post_lesson_enabled: value }))
    mutation.mutate({ post_lesson_enabled: value })
  }

  const handleExport = async (type) => {
    haptic?.heavy?.()
    setExportingType(type)
    try {
      const res = await fetchTeacherExport(type)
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
      }
    } catch (err) {
      haptic?.error?.()
      await showAlert(err?.message || t('teacherFinance.exportError'))
    } finally {
      setExportingType(null)
    }
  }

  const ownerDeleteKeyword = t('settings.ownerDeleteKeyword')
  const ownerDeleteMatched = ownerDeleteText.trim().toUpperCase() === ownerDeleteKeyword.toUpperCase()

  const handleDeleteAccount = async () => {
    haptic?.heavy?.()
    const confirmed = await showConfirm(t('settings.deleteTeacherConfirm'))
    if (!confirmed) return

    if (isAdmin) {
      setOwnerDeleteText('')
      setOwnerDeleteModalOpen(true)
      return
    }

    try {
      await deleteUserAccount()
      clearAccountStorage()
      navigate('/', { replace: true })
      haptic?.success?.()
    } catch (err) {
      haptic?.error?.()
      const msg = err?.message || ''
      if (msg === 'center_owner_delete_requires_transfer_or_confirm') {
        setOwnerDeleteText('')
        setOwnerDeleteModalOpen(true)
      } else {
        await showAlert(`${t('errors.generic')}: ${msg}`)
      }
    }
  }

  const handleConfirmOwnerDelete = async () => {
    if (!ownerDeleteMatched || deletingOwner) return
    setDeletingOwner(true)
    haptic?.heavy?.()
    try {
      await deleteUserAccount({ confirmDeleteCenter: true })
      clearAccountStorage()
      setOwnerDeleteModalOpen(false)
      navigate('/', { replace: true })
      haptic?.success?.()
    } catch (err) {
      haptic?.error?.()
      await showAlert(`${t('errors.generic')}: ${err?.message || ''}`)
    } finally {
      setDeletingOwner(false)
    }
  }

  const fullName = [user?.first_name, user?.last_name].filter(Boolean).join(' ') || 'O\'qituvchi'
  const langLabels = { uz: 'UZ', ru: 'RU' }


  return (
    <div className="flex flex-col min-h-screen bg-surface-lowest">
      <div className="page-wrapper px-4 pt-6 space-y-4">
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <h1 className="m3-display-md">{t('teacherSettings.title')}</h1>
        </div>

        {/* Profile — Real Telegram data */}
        <div className="flex flex-col items-center gap-3 pb-2">
          <div className="relative">
            <Avatar name={fullName} size="xl" />
            <div className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full flex items-center justify-center"
              style={{ background: '#0088cc' }}>
              <span className="text-white text-[10px] font-bold">TG</span>
            </div>
          </div>
          <div className="text-center">
            <p className="m3-title-lg">{fullName}</p>
            {user?.username && <p className="text-on-surface-variant text-sm">@{user.username}</p>}
            <p className="text-on-surface-variant text-xs mt-0.5">{t('teacherSettings.syncedTelegram')}</p>
          </div>
        </div>

        {settingsError && (
          <QueryErrorState compact error={settingsErr} onRetry={refetchSettings} retrying={fetchingSettings} />
        )}

        {/* Subscription */}
        <div
          className="m3-card space-y-2 active:scale-95 transition-transform cursor-pointer"
          onClick={() => {
            haptic?.selection()
            navigate(isAdmin ? '/admin/subscription' : '/teacher/subscription')
          }}
        >
          <div className="flex justify-between items-center">
            <p className="font-bold text-on-surface flex items-center gap-2">
              <CreditCard size={18} className="text-primary" /> {t('settings.subscription')}
            </p>
            <span className="text-primary font-bold text-sm flex items-center gap-0.5">
              {t('settings.manage')} <ChevronRight size={16} />
            </span>
          </div>
          <p className="text-sm text-on-surface-variant">
            {t('settings.subscriptionHint')}
          </p>
        </div>

        {/* Notifications */}
        <div className="m3-card space-y-4">
          <p className="font-bold text-on-surface flex items-center gap-2">
            <Bell size={16} className="text-primary" /> {t('teacherSettings.notifications')}
          </p>
          <div className="flex items-center justify-between">
            <p className="text-on-surface text-sm">{t('teacherSettings.lessonReminders')}</p>
            <NotificationToggle value={lessonReminders} onChange={handleToggleLessonReminders} />
          </div>
          <div className="flex items-center justify-between">
            <p className="text-on-surface text-sm">{t('teacherSettings.paymentAlerts')}</p>
            <NotificationToggle value={paymentAlerts} onChange={handleTogglePaymentAlerts} />
          </div>
          <div className="flex items-center justify-between">
            <p className="text-on-surface text-sm">{t('teacherSettings.postLesson')}</p>
            <NotificationToggle value={postLesson} onChange={handleTogglePostLesson} />
          </div>
        </div>

        <div className="m3-card space-y-3">
          <p className="font-bold text-on-surface">{t('settings.exportTitle')}</p>
          <p className="text-xs text-on-surface-variant">{t('settings.exportHint')}</p>
          <div className="grid grid-cols-1 gap-2">
            {[
              { type: 'payments', label: t('teacherFinance.exportPayments') },
              { type: 'students', label: t('teacherFinance.exportStudents') },
              { type: 'attendance', label: t('teacherFinance.exportAttendance') },
            ].map((item) => (
              <button
                key={item.type}
                type="button"
                disabled={Boolean(exportingType)}
                onClick={() => handleExport(item.type)}
                className="m3-btn-tonal w-full text-xs"
              >
                {exportingType === item.type ? t('common.loading') : item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Appearance (Theme) */}
        <div className="m3-card">
          <p className="font-bold text-on-surface mb-3 flex items-center gap-2">
            {theme === 'dark' ? <Moon size={16} className="text-primary" /> : <Sun size={16} className="text-primary" />} 
            {t('settings.theme')}
          </p>
          <div className="flex gap-2">
            <button onClick={() => { if (theme !== 'light') { toggleTheme(); haptic?.selection() } }}
              className={`chip flex-1 flex justify-center items-center gap-2 transition-colors duration-200 ${
                theme === 'light'
                  ? 'bg-brand text-on-primary font-bold shadow-glow-sm scale-105'
                  : 'bg-surface-high text-on-surface-variant'
              }`}>
              <Sun size={14} /> {t('settings.light')}
            </button>
            <button onClick={() => { if (theme !== 'dark') { toggleTheme(); haptic?.selection() } }}
              className={`chip flex-1 flex justify-center items-center gap-2 transition-colors duration-200 ${
                theme === 'dark'
                  ? 'bg-brand text-on-primary font-bold shadow-glow-sm scale-105'
                  : 'bg-surface-high text-on-surface-variant'
              }`}>
              <Moon size={14} /> {t('settings.dark')}
            </button>
          </div>
        </div>

        {/* Language */}
        <div className="m3-card">
          <p className="font-bold text-on-surface mb-3 flex items-center gap-2">
            <Globe size={16} className="text-primary" /> {t('teacherSettings.language')}
          </p>
          <div className="flex gap-2">
            {languages.map(l => (
              <button key={l} onClick={() => { setLanguage(l); haptic?.selection() }}
                className={`chip whitespace-nowrap transition-colors duration-200 ${
                  lang === l
                    ? 'bg-brand text-on-primary font-bold shadow-glow-sm scale-105'
                    : 'bg-surface-high text-on-surface-variant'
                }`}>
                {langLabels[l] || l.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-2">
          <button 
            className="w-full h-14 rounded-2xl border border-red-500/30 bg-red-500/5 flex items-center justify-center gap-2 text-red-400 font-semibold text-base active:scale-95 transition-transform"
            onClick={handleDeleteAccount}
          >
            <Trash2 size={18} /> {t('settings.deleteAccount')}
          </button>
        </div>
        <TestLabPanel />
      </div>
      
      <Modal
        isOpen={ownerDeleteModalOpen}
        onClose={() => {
          if (!deletingOwner) setOwnerDeleteModalOpen(false)
        }}
        title={t('settings.ownerDeleteStep2Title')}
      >
        <div className="space-y-4">
          <p className="text-m3-body-md text-on-surface-variant leading-relaxed">
            {t('settings.ownerDeleteStep2Desc', { word: ownerDeleteKeyword })}
          </p>
          <input
            type="text"
            value={ownerDeleteText}
            onChange={(e) => setOwnerDeleteText(e.target.value)}
            placeholder={ownerDeleteKeyword}
            autoComplete="off"
            autoCapitalize="characters"
            className="m3-input"
          />
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={deletingOwner}
              onClick={() => setOwnerDeleteModalOpen(false)}
              className="m3-btn-tonal flex-1"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              disabled={!ownerDeleteMatched || deletingOwner}
              onClick={handleConfirmOwnerDelete}
              className="flex-1 h-12 rounded-full font-bold text-sm transition-opacity disabled:opacity-40"
              style={{
                backgroundColor: 'var(--error)',
                color: 'var(--on-error)',
              }}
            >
              {deletingOwner ? t('common.loading') : t('settings.ownerDeleteConfirmBtn')}
            </button>
          </div>
        </div>
      </Modal>

      <BottomNav role={isAdmin ? 'admin' : 'teacher'} />
    </div>
  )
}
