import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Bell, Globe, Trash2, Moon, Sun, Users } from 'lucide-react'
import { useTheme } from '../../hooks/useTheme.jsx'
import { BottomNav } from '../../components/layout/BottomNav'
import { Avatar } from '../../components/ui/Avatar'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useTelegram } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { upsertTelegramUser, updateNotificationPreferences } from '../../hooks/api/auth'
import { createParentInvite, deleteUserAccount } from '../../lib/backend'

function NotificationToggle({ value, onChange }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      className={`toggle ${value ? 'bg-brand' : 'bg-surface-highest'}`}
    >
      <span className={`toggle-knob ${value ? 'translate-x-5 bg-on-primary' : 'translate-x-0 bg-outline'}`} />
    </button>
  )
}

export default function StudentSettings() {
  const { user, haptic, tg, showConfirm, showAlert } = useTelegram()
  const { t, lang, setLanguage, languages } = useI18n()
  const { theme, toggleTheme } = useTheme()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data: dbUser, isError: settingsError, error: settingsErr, refetch: refetchSettings, isFetching: fetchingSettings } = useQuery({
    queryKey: ['user-settings', user?.id],
    queryFn: () => upsertTelegramUser(),
    enabled: !!user?.id,
  })

  const [notificationOverrides, setNotificationOverrides] = useState({})
  const lessonReminders = notificationOverrides.lesson_reminders_enabled ?? dbUser?.lesson_reminders_enabled ?? true
  const paymentAlerts = notificationOverrides.payment_alerts_enabled ?? dbUser?.payment_alerts_enabled ?? true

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

  const handleDeleteAccount = async () => {
    haptic?.heavy?.()
    const confirmText = lang === 'ru'
      ? 'Вы уверены, что хотите НАВСЕГДА удалить свой аккаунт? Все ваши группы, студенты, уроки и платежи будут стерты безвозвратно.'
      : 'Hisobingizni BUTUNLAY o\'chirib tashlamoqchimisiz? Barcha guruhlaringiz, talabalaringiz, darslaringiz va to\'lovlaringiz qayta tiklanmaydigan qilib o\'chiriladi.'

    const confirmed = await showConfirm(confirmText)
    if (confirmed) {
      try {
        await deleteUserAccount()
        localStorage.clear()
        navigate('/', { replace: true })
        haptic?.success?.()
      } catch (err) {
        haptic?.error?.()
        await showAlert('Xatolik yuz berdi: ' + err.message)
      }
    }
  }


  const handleCopyParentInvite = async () => {
    try {
      const { token } = await createParentInvite()
      const botUsername = import.meta.env.VITE_BOT_USERNAME || 'tutorspace_app_bot'
      await navigator.clipboard.writeText(`https://t.me/${botUsername}?start=parent_${token}`)
      haptic?.success?.()
      const message = lang === 'ru'
        ? '\u0421\u0441\u044b\u043b\u043a\u0430 \u0434\u043b\u044f \u0440\u043e\u0434\u0438\u0442\u0435\u043b\u044f \u0441\u043a\u043e\u043f\u0438\u0440\u043e\u0432\u0430\u043d\u0430. \u041e\u043d\u0430 \u0434\u0435\u0439\u0441\u0442\u0432\u0443\u0435\u0442 24 \u0447\u0430\u0441\u0430.'
        : "Ota-ona uchun havola nusxalandi. U 24 soat amal qiladi."
      if (tg?.showAlert) tg.showAlert(message)
      else alert(message)
    } catch (error) {
      haptic?.error?.()
      const message = error?.message || (lang === 'ru'
        ? '\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0441\u043e\u0437\u0434\u0430\u0442\u044c \u0441\u0441\u044b\u043b\u043a\u0443 \u0434\u043b\u044f \u0440\u043e\u0434\u0438\u0442\u0435\u043b\u044f.'
        : "Ota-ona uchun havolani yaratib bolmadi.")
      if (tg?.showAlert) tg.showAlert(message)
      else alert(message)
    }
  }
  const fullName = [user?.first_name, user?.last_name].filter(Boolean).join(' ') || 'Talaba'
  const langLabels = { uz: 'UZ', ru: 'RU' }


  return (
    <div className="flex flex-col min-h-screen bg-surface-lowest">
      <div className="page-wrapper px-4 pt-6 space-y-4">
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
        </div>

        {/* Appearance (Theme) */}
        <div className="m3-card">
          <p className="font-bold text-on-surface mb-3 flex items-center gap-2">
            {theme === 'dark' ? <Moon size={16} className="text-primary" /> : <Sun size={16} className="text-primary" />} 
            {lang === 'ru' ? 'Тема (Внешний вид)' : 'Mavzu (Tashqi ko\'rinish)'}
          </p>
          <div className="flex gap-2">
            <button onClick={() => { if (theme !== 'light') { toggleTheme(); haptic?.selection() } }}
              className={`chip flex-1 flex justify-center items-center gap-2 transition-colors duration-200 ${
                theme === 'light'
                  ? 'bg-brand text-on-primary font-bold shadow-glow-sm scale-105'
                  : 'bg-surface-high text-on-surface-variant'
              }`}>
              <Sun size={14} /> {lang === 'ru' ? 'Светлая' : 'Yorug\''}
            </button>
            <button onClick={() => { if (theme !== 'dark') { toggleTheme(); haptic?.selection() } }}
              className={`chip flex-1 flex justify-center items-center gap-2 transition-colors duration-200 ${
                theme === 'dark'
                  ? 'bg-brand text-on-primary font-bold shadow-glow-sm scale-105'
                  : 'bg-surface-high text-on-surface-variant'
              }`}>
              <Moon size={14} /> {lang === 'ru' ? 'Тёмная' : 'Qorong\'u'}
            </button>
          </div>
        </div>

        {/* Parent Link Connection Card */}
        {dbUser?.id && (
          <div className="m3-card space-y-3 border border-[#8b5cf6]/25">
            <p className="font-bold text-on-surface flex items-center gap-2">
              <Users size={16} className="text-primary" />
              <span>{lang === 'ru' ? 'Связь с родителями' : 'Ota-onani ulash'}</span>
            </p>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              {lang === 'ru'
                ? 'Скопируйте эту ссылку и отправьте её родителям, чтобы они могли отслеживать ваши занятия, посещаемость и оплату.'
                : 'Ota-onangizga ushbu havolani yuboring. Ular darslaringiz, davomatingiz va to\'lovlaringizni kuzatib borishlari mumkin bo\'ladi.'}
            </p>
            <button
              onClick={handleCopyParentInvite}
              className="w-full h-11 rounded-2xl bg-primary/10 hover:bg-primary/15 active:scale-95 text-primary text-xs font-bold flex items-center justify-center gap-2 transition-[transform,background-color,color,border-color,opacity] border border-[#8b5cf6]/25 dark:border-[#a855f7]/25"
            >
              <span>{lang === 'ru' ? 'Скопировать ссылку для родителей' : 'Ota-ona uchun havolani nusxalash'}</span>
            </button>
          </div>
        )}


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
            <Trash2 size={18} /> {lang === 'ru' ? 'Удалить аккаунт' : 'Hisobni o\'chirish'}
          </button>
        </div>
      </div>
      <BottomNav role="student" />
    </div>
  )
}
