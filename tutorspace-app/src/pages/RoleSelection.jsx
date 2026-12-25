import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Building2, GraduationCap, User, Users, ArrowRight } from 'lucide-react'
import { useTelegram } from '../hooks/useTelegram'
import { useI18n } from '../i18n/index.jsx'
import { saveUserRole } from '../hooks/api/auth'
import { LS_ROLE_KEY, LS_TG_ID_KEY } from '../lib/constants'

export default function RoleSelection() {
  const navigate = useNavigate()
  const { user, haptic, tg } = useTelegram()
  const { lang } = useI18n()
  const [selectedRole, setSelectedRole] = useState('admin')
  const [centerName, setCenterName] = useState('')
  const [saving, setSaving] = useState(false)

  const displayName = user?.first_name || 'User'

  const roles = [
    {
      id: 'admin',
      title: lang === 'ru' ? 'Учебный центр (Владелец)' : "O'quv markazi (Egasi)",
      desc: lang === 'ru' ? 'Свой кабинет, учителя, кабинеты, касса и подписка' : "Alohida markaz, o'qituvchilar, xonalar, kassa va obuna",
      icon: Building2,
      targetPath: '/admin/home',
    },
    {
      id: 'teacher',
      title: lang === 'ru' ? 'Репетитор / Преподаватель' : "Repetitor / O'qituvchi",
      desc: lang === 'ru' ? 'Личные группы, расписание, посещаемость и оплаты' : "Shaxsiy guruhlar, jadval, davomat va to'lovlar",
      icon: GraduationCap,
      targetPath: '/teacher/home',
    },
    {
      id: 'student',
      title: lang === 'ru' ? 'Ученик' : "O'quvchi",
      desc: lang === 'ru' ? 'Мое расписание, домашние задания и баланс' : "Mening dars jadvalim, vazifalar va to'lovlarim",
      icon: User,
      targetPath: '/student/home',
    },
    {
      id: 'parent',
      title: lang === 'ru' ? 'Родитель' : 'Ota-ona',
      desc: lang === 'ru' ? 'Посещаемость, задания и оплаты ребенка' : "Farzandingiz davomati, vazifalari va to'lovlari",
      icon: Users,
      targetPath: '/parent/home',
    },
  ]

  const handleContinue = async () => {
    haptic?.medium()
    setSaving(true)

    let finalRole = selectedRole
    const needsCenter = selectedRole === 'admin' || selectedRole === 'teacher'

    if (user?.id) {
      try {
        const savedUser = await saveUserRole(user, selectedRole, needsCenter ? centerName.trim() : undefined)
        finalRole = savedUser?.role || selectedRole
      } catch (error) {
        console.warn('[Auth] Supabase role save:', error)
        haptic?.error()
        const message = error?.message || (lang === 'ru' ? 'Ошибка входа' : "Tizimga kirib bo'lmadi")
        if (tg?.showAlert) {
          tg.showAlert(message)
        } else {
          alert(message)
        }
        setSaving(false)
        return
      }

      localStorage.setItem(LS_ROLE_KEY, finalRole)
      localStorage.setItem(LS_TG_ID_KEY, String(user.id))
    }

    setSaving(false)
    const target = roles.find((r) => r.id === finalRole)?.targetPath || '/student/home'
    navigate(target, { replace: true })
  }

  return (
    <div className="min-h-screen bg-surface-lowest flex flex-col justify-between px-5 py-10 animate-fade-in text-on-surface">
      {/* Top Welcome */}
      <div className="pt-6">
        <p className="text-xs font-bold uppercase tracking-wider text-brand">
          {lang === 'ru' ? `Привет, ${displayName}!` : `Salom, ${displayName}!`}
        </p>
        <h1 className="mt-1 text-2xl font-extrabold text-on-surface tracking-tight">
          {lang === 'ru' ? 'Выберите вашу роль' : 'Tizimdagi rolingizni tanlang'}
        </h1>
        <p className="mt-1.5 text-xs text-on-surface-variant">
          {lang === 'ru'
            ? 'Выберите назначение для настройки рабочего пространства'
            : 'O\'quv markazida ishlash uchun mos bo\'limni tanlang'}
        </p>

        {/* Roles list */}
        <div className="mt-6 space-y-3">
          {roles.map((r) => {
            const Icon = r.icon
            const isSelected = selectedRole === r.id

            return (
              <div
                key={r.id}
                onClick={() => {
                  haptic?.selection()
                  setSelectedRole(r.id)
                }}
                className={`cursor-pointer rounded-3xl border p-4.5 transition-colors flex items-start gap-3.5 ${
                  isSelected
                    ? 'border-brand bg-brand/10 shadow-sm'
                    : 'border-outline-variant/40 bg-surface-container-low hover:border-outline-variant'
                }`}
              >
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                    isSelected ? 'bg-brand text-on-brand' : 'bg-surface-container text-on-surface-variant'
                  }`}
                >
                  <Icon size={22} />
                </div>
                <div className="flex-1">
                  <h3 className="text-sm font-bold text-on-surface">{r.title}</h3>
                  <p className="mt-0.5 text-xs text-on-surface-variant leading-relaxed">{r.desc}</p>
                </div>
              </div>
            )
          })}
        </div>

        {(selectedRole === 'admin' || selectedRole === 'teacher') && (
          <div className="mt-5">
            <label className="mb-1.5 block text-xs font-bold text-on-surface-variant">
              {selectedRole === 'admin'
                ? (lang === 'ru' ? 'Название учебного центра' : "O'quv markazingiz nomi")
                : (lang === 'ru' ? 'Название рабочего пространства (необязательно)' : 'Ish joyingiz nomi (ixtiyoriy)')}
            </label>
            <input
              className="m3-input"
              value={centerName}
              onChange={(e) => setCenterName(e.target.value)}
              placeholder={selectedRole === 'admin'
                ? (lang === 'ru' ? 'Например: Smart Academy' : 'Masalan: Smart Academy')
                : (lang === 'ru' ? `Например: ${displayName} Tutor` : `Masalan: ${displayName} Tutor`)}
            />
            <p className="mt-1.5 text-[11px] text-on-surface-variant">
              {lang === 'ru'
                ? '14 дней бесплатного пробного периода. Данные полностью изолированы от других центров.'
                : "14 kun bepul sinov davri. Ma'lumotlaringiz boshqa markazlardan to'liq ajratiladi."}
            </p>
          </div>
        )}
      </div>

      {/* Continue button */}
      <div className="pt-6">
        <button
          onClick={handleContinue}
          disabled={saving}
          className="m3-btn-filled w-full py-4 rounded-full flex items-center justify-center gap-2 active:scale-95 transition-transform shadow-md"
        >
          <span>{saving ? (lang === 'ru' ? 'Загрузка...' : 'Yuklanmoqda...') : (lang === 'ru' ? 'Продолжить' : 'Davom etish')}</span>
          {!saving && <ArrowRight size={18} />}
        </button>
      </div>
    </div>
  )
}
