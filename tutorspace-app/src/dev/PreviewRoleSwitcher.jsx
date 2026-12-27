import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Eye, RotateCcw, Sun, Moon, X, Shield, GraduationCap, BookOpen, Users } from 'lucide-react'
import { useI18n } from '../i18n/index.jsx'
import { useTheme } from '../hooks/useTheme.jsx'
import { getPreviewRole, setPreviewRole } from '../lib/telegram/bridge.js'
import { resetPreviewData } from '../lib/api/index.js'
import { LS_PREVIEW_SUBSCRIPTION_KEY, LS_ROLE_KEY, LS_TG_ID_KEY } from '../lib/constants.js'

const SUBSCRIPTION_STATES = ['active', 'grace', 'expired']

function readPreviewSubscription() {
  try {
    const value = localStorage.getItem(LS_PREVIEW_SUBSCRIPTION_KEY)
    if (SUBSCRIPTION_STATES.includes(value)) return value
  } catch {
    // Ignore storage failures.
  }
  return 'active'
}

const ROLES = [
  { id: 'admin', label: 'Admin', tgId: '900001', Icon: Shield },
  { id: 'teacher', label: 'Teacher', tgId: '900002', Icon: GraduationCap },
  { id: 'student', label: 'Student', tgId: '900003', Icon: BookOpen },
  { id: 'parent', label: 'Parent', tgId: '900004', Icon: Users },
]

export default function PreviewRoleSwitcher() {
  const [open, setOpen] = useState(false)
  const [role, setRole] = useState(() => getPreviewRole())
  const [subscription, setSubscription] = useState(() => readPreviewSubscription())
  const [resetting, setResetting] = useState(false)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { lang, setLanguage } = useI18n()
  const { theme, toggleTheme } = useTheme()

  const handleSelectRole = (nextRole) => {
    const entry = ROLES.find((r) => r.id === nextRole) || ROLES[1]
    setPreviewRole(entry.id)
    setRole(entry.id)
    try {
      localStorage.setItem(LS_ROLE_KEY, entry.id)
      localStorage.setItem(LS_TG_ID_KEY, entry.tgId)
    } catch {
      // Ignore storage failures in private browsing.
    }
    queryClient.clear()
    setOpen(false)
    navigate(`/${entry.id}/home`, { replace: true })
  }

  const handleSubscription = (next) => {
    try {
      localStorage.setItem(LS_PREVIEW_SUBSCRIPTION_KEY, next)
    } catch {
      // Ignore storage failures.
    }
    setSubscription(next)
    queryClient.clear()
  }

  const handleReset = async () => {
    setResetting(true)
    try {
      await resetPreviewData()
      queryClient.clear()
      await queryClient.invalidateQueries()
    } finally {
      setResetting(false)
      setOpen(false)
    }
  }

  const current = ROLES.find((r) => r.id === role) || ROLES[1]
  const CurrentIcon = current.Icon

  return (
    <div className="fixed bottom-24 left-3 z-[9999] flex flex-col-reverse items-start gap-2 pointer-events-none">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Toggle preview controls"
        className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-outline-variant/60 bg-surface-container-highest/90 px-2.5 py-1 text-[11px] font-bold tracking-wide text-on-surface shadow-lg backdrop-blur-md active:scale-95 transition-transform"
      >
        {open ? <X size={13} /> : <CurrentIcon size={13} className="text-brand" />}
        <span>{open ? 'Close' : `${current.label} · MOCK`}</span>
      </button>

      {open && (
        <div className="pointer-events-auto w-56 rounded-2xl border border-outline-variant/60 bg-surface-container-high/95 p-3 shadow-2xl backdrop-blur-md space-y-3 text-on-surface">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
              <Eye size={12} /> Preview Mode
            </span>
            <span className="rounded-full bg-brand/15 px-2 py-0.5 text-[10px] font-semibold text-brand">
              Mock API
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {ROLES.map(({ id, label, Icon }) => {
              const active = role === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectRole(id)}
                  className={`flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-brand text-white'
                      : 'bg-surface-container-highest/70 text-on-surface hover:bg-surface-container-highest'
                  }`}
                >
                  <Icon size={14} />
                  <span>{label}</span>
                </button>
              )
            })}
          </div>

          <div className="grid grid-cols-3 gap-1">
            {SUBSCRIPTION_STATES.map((state) => (
              <button
                key={state}
                type="button"
                onClick={() => handleSubscription(state)}
                className={`rounded-xl px-1.5 py-1.5 text-[10px] font-bold uppercase tracking-wide ${
                  subscription === state
                    ? 'bg-brand text-white'
                    : 'bg-surface-container-highest/70 text-on-surface'
                }`}
              >
                {state}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLanguage(lang === 'uz' ? 'ru' : 'uz')}
              className="flex-1 rounded-xl bg-surface-container-highest/70 px-2.5 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container-highest"
            >
              Lang: {lang.toUpperCase()}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="flex items-center justify-center gap-1 rounded-xl bg-surface-container-highest/70 px-2.5 py-1.5 text-xs font-semibold text-on-surface hover:bg-surface-container-highest"
              aria-label="Toggle theme"
            >
              {theme === 'light' ? <Moon size={13} /> : <Sun size={13} />}
              <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
            </button>
          </div>

          <button
            type="button"
            disabled={resetting}
            onClick={handleReset}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-outline-variant/60 bg-surface-container-lowest/70 px-2.5 py-1.5 text-xs font-semibold text-on-surface-variant hover:text-on-surface disabled:opacity-60"
          >
            <RotateCcw size={12} className={resetting ? 'animate-spin' : ''} />
            <span>Reset Mock Data</span>
          </button>
        </div>
      )}
    </div>
  )
}
