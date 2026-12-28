import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Building2,
  GraduationCap,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Users,
  CalendarCheck2,
  Wallet,
  Sparkles,
} from 'lucide-react'
import { useTelegram } from '../hooks/useTelegram'
import { useI18n } from '../i18n/index.jsx'
import { saveUserRole } from '../hooks/api/auth'
import { LS_ROLE_KEY, LS_TG_ID_KEY } from '../lib/constants'

export default function RoleSelection() {
  const navigate = useNavigate()
  const { user, haptic, showAlert } = useTelegram()
  const { t, lang } = useI18n()
  const [step, setStep] = useState('welcome')
  const [selectedRole, setSelectedRole] = useState('admin')
  const [centerName, setCenterName] = useState('')
  const [saving, setSaving] = useState(false)

  const displayName = user?.first_name || t('role.userFallback')

  const roles = [
    {
      id: 'admin',
      title: t('role.adminTitle'),
      desc: t('role.adminDesc'),
      icon: Building2,
      targetPath: '/admin/home',
    },
    {
      id: 'teacher',
      title: t('role.teacherTitle'),
      desc: t('role.teacherDesc'),
      icon: GraduationCap,
      targetPath: '/teacher/home',
    },
  ]

  const featurePills = [
    {
      icon: Users,
      label: lang === 'ru' ? 'Группы' : 'Guruhlar',
    },
    {
      icon: CalendarCheck2,
      label: lang === 'ru' ? 'Посещаемость' : 'Davomat',
    },
    {
      icon: Wallet,
      label: lang === 'ru' ? 'Оплаты' : "To'lovlar",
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
        const message = error?.message || t('role.loginError')
        await showAlert(message)
        setSaving(false)
        return
      }

      localStorage.setItem(LS_ROLE_KEY, finalRole)
      localStorage.setItem(LS_TG_ID_KEY, String(user.id))
    }

    setSaving(false)
    const target = roles.find((r) => r.id === finalRole)?.targetPath || '/teacher/home'
    navigate(target, { replace: true })
  }

  if (step === 'welcome') {
    return (
      <div
        className="min-h-screen bg-surface-lowest text-on-surface relative overflow-hidden flex flex-col justify-between px-5 pt-4"
        style={{
          paddingBottom: 'max(28px, calc(var(--tg-safe-area-bottom) + 20px))',
          backgroundImage:
            'radial-gradient(ellipse 80% 50% at 50% 24%, color-mix(in srgb, var(--primary) 16%, transparent) 0%, transparent 72%)',
        }}
      >
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          {/* Animated emblem */}
          <div className="relative mb-8 flex items-center justify-center">
            <div
              className="ts-welcome-ring absolute h-28 w-28 rounded-[34px] pointer-events-none"
              style={{
                border: '1.5px solid color-mix(in srgb, var(--primary) 55%, transparent)',
              }}
              aria-hidden="true"
            />
            <div
              className="ts-welcome-emblem relative flex h-24 w-24 items-center justify-center rounded-[30px] text-on-primary"
              style={{
                background:
                  'linear-gradient(145deg, var(--primary) 0%, color-mix(in srgb, var(--primary) 72%, var(--tertiary)) 100%)',
                boxShadow: '0 16px 38px color-mix(in srgb, var(--primary) 28%, transparent)',
              }}
            >
              <GraduationCap size={44} strokeWidth={2.1} />
            </div>
          </div>

          {/* Eyebrow */}
          <div
            className="ts-welcome-rise ts-welcome-delay-1 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-m3-label-sm mb-4"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--primary) 14%, transparent)',
              color: 'var(--primary)',
            }}
          >
            <Sparkles size={13} aria-hidden="true" />
            <span>{t('role.hello', { name: displayName })}</span>
          </div>

          {/* Headline */}
          <h1 className="ts-welcome-rise ts-welcome-delay-2 text-[30px] leading-[36px] font-extrabold tracking-tight text-on-surface max-w-[320px] text-balance-safe">
            {t('role.welcomeTitle')}
          </h1>

          {/* Subtitle */}
          <p className="ts-welcome-rise ts-welcome-delay-3 mt-3 text-m3-body-md text-on-surface-variant leading-relaxed max-w-[310px]">
            {t('role.welcomeSubtitle')}
          </p>

          {/* Compact tonal feature pills */}
          <div className="ts-welcome-rise ts-welcome-delay-4 mt-7 flex flex-wrap items-center justify-center gap-2">
            {featurePills.map(({ icon: Icon, label }) => (
              <span
                key={label}
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-m3-label-md text-on-surface-variant"
                style={{
                  backgroundColor: 'var(--surface-container)',
                  border: '1px solid color-mix(in srgb, var(--outline-variant) 45%, transparent)',
                }}
              >
                <Icon size={14} style={{ color: 'var(--primary)' }} aria-hidden="true" />
                <span>{label}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Bottom CTA */}
        <div className="ts-welcome-rise ts-welcome-delay-4 pt-6">
          <button
            type="button"
            onClick={() => {
              haptic?.medium?.()
              setStep('role')
            }}
            className="m3-btn-filled w-full py-4 rounded-full flex items-center justify-center gap-2 text-m3-label-lg"
            style={{
              boxShadow: '0 8px 24px color-mix(in srgb, var(--primary) 26%, transparent)',
            }}
          >
            <span>{t('role.getStarted')}</span>
            <ArrowRight size={18} />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      className="min-h-screen bg-surface-lowest text-on-surface flex flex-col justify-between px-5 pt-3"
      style={{
        paddingBottom: 'max(28px, calc(var(--tg-safe-area-bottom) + 20px))',
        backgroundImage:
          'radial-gradient(ellipse 75% 36% at 50% 0%, color-mix(in srgb, var(--primary) 10%, transparent) 0%, transparent 72%)',
      }}
    >
      <div>
        {/* Header with back button */}
        <div className="flex items-center justify-between mb-6 stagger-item">
          <button
            type="button"
            onClick={() => {
              haptic?.selection?.()
              setStep('welcome')
            }}
            aria-label={t('common.back') || 'Back'}
            className="m3-press flex h-10 w-10 items-center justify-center rounded-full text-on-surface"
            style={{
              backgroundColor: 'var(--surface-container)',
              border: '1px solid color-mix(in srgb, var(--outline-variant) 45%, transparent)',
            }}
          >
            <ArrowLeft size={18} />
          </button>

          <span className="inline-flex items-center gap-1.5 text-m3-label-sm uppercase tracking-wider text-primary">
            {t('role.hello', { name: displayName })}
          </span>
        </div>

        {/* Title */}
        <div className="stagger-item">
          <h1 className="m3-display-md text-on-surface">
            {t('role.chooseRole')}
          </h1>
          <p className="mt-1.5 text-m3-body-md text-on-surface-variant">
            {t('role.chooseHint')}
          </p>
        </div>

        {/* 2-Role selector (Center Owner / Teacher only) */}
        <div className="mt-6 space-y-3 stagger-item">
          {roles.map((r) => {
            const Icon = r.icon
            const isSelected = selectedRole === r.id

            return (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  haptic?.selection?.()
                  setSelectedRole(r.id)
                }}
                aria-pressed={isSelected}
                className="m3-press w-full text-left flex items-start gap-3.5 p-4 transition-colors"
                style={{
                  borderRadius: 'var(--shape-card)',
                  backgroundColor: isSelected
                    ? 'color-mix(in srgb, var(--primary) 13%, var(--surface-container))'
                    : 'var(--surface-container)',
                  border: isSelected
                    ? '1.5px solid color-mix(in srgb, var(--primary) 72%, transparent)'
                    : '1px solid color-mix(in srgb, var(--outline-variant) 45%, transparent)',
                  boxShadow: isSelected ? 'var(--elev-2)' : 'var(--elev-1)',
                }}
              >
                <div
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition-colors"
                  style={{
                    backgroundColor: isSelected ? 'var(--primary)' : 'var(--surface-high)',
                    color: isSelected ? 'var(--on-primary)' : 'var(--on-surface-variant)',
                  }}
                >
                  <Icon size={22} />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-m3-title-sm text-on-surface">{r.title}</h3>
                    <CheckCircle2
                      size={18}
                      className="shrink-0 mt-0.5 transition-opacity"
                      style={{
                        color: 'var(--primary)',
                        opacity: isSelected ? 1 : 0.16,
                      }}
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1 text-m3-body-sm text-on-surface-variant leading-relaxed">
                    {r.desc}
                  </p>
                </div>
              </button>
            )
          })}
        </div>

        {/* Center / Workspace Name Card */}
        <div
          className="mt-4 p-4 space-y-2 stagger-item"
          style={{
            borderRadius: 'var(--shape-card)',
            backgroundColor: 'var(--surface-container)',
            border: '1px solid color-mix(in srgb, var(--outline-variant) 45%, transparent)',
          }}
        >
          <label className="block text-m3-label-md text-on-surface-variant">
            {selectedRole === 'admin'
              ? t('role.centerName')
              : t('role.workspaceName')}
          </label>
          <input
            className="m3-input"
            value={centerName}
            onChange={(e) => setCenterName(e.target.value)}
            placeholder={
              selectedRole === 'admin'
                ? t('role.centerPlaceholder')
                : t('role.workspacePlaceholder', { name: displayName })
            }
          />
          <p className="text-m3-body-sm text-on-surface-variant leading-relaxed">
            {t('role.trialHint')}
          </p>
        </div>

        {/* Calm note for students & parents */}
        <p className="mt-4 px-1 text-center text-m3-body-sm text-on-surface-variant leading-relaxed stagger-item">
          {t('role.studentInviteHint')}
        </p>
      </div>

      {/* Continue button */}
      <div className="pt-6 stagger-item">
        <button
          type="button"
          onClick={handleContinue}
          disabled={saving}
          className="m3-btn-filled w-full py-4 rounded-full flex items-center justify-center gap-2 text-m3-label-lg"
          style={{
            boxShadow: '0 8px 24px color-mix(in srgb, var(--primary) 24%, transparent)',
          }}
        >
          <span>{saving ? t('role.loading') : t('role.continue')}</span>
          {!saving && <ArrowRight size={18} />}
        </button>
      </div>
    </div>
  )
}
