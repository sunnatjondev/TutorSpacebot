import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  FlaskConical,
  Shield,
  GraduationCap,
  BookOpen,
  Users,
  Link2,
  RotateCcw,
  Sparkles,
} from 'lucide-react'
import { useTelegram } from '../../hooks/useTelegram'
import {
  LS_IS_SUPERADMIN_KEY,
  LS_ROLE_KEY,
  LS_TEST_ACT_AS_KEY,
} from '../../lib/constants'
import {
  fetchTestLabStatus,
  testLabConsumeLink,
  testLabReset,
} from '../../lib/backend'

const SWITCH_OPTIONS = [
  { key: 'admin', label: 'Real Admin', Icon: Shield, home: '/admin/home' },
  { key: 'teacher', label: 'Test Teacher', Icon: GraduationCap, home: '/teacher/home' },
  { key: 'student', label: 'Test Student', Icon: BookOpen, home: '/student/home' },
  { key: 'parent', label: 'Test Parent', Icon: Users, home: '/parent/home' },
  { key: 'referral', label: 'Test Referral', Icon: Sparkles, home: '/teacher/home' },
]

function isSuperAdminFlagSet() {
  try {
    return localStorage.getItem(LS_IS_SUPERADMIN_KEY) === 'true'
  } catch {
    return false
  }
}

function getActiveTestActAs() {
  try {
    const val = localStorage.getItem(LS_TEST_ACT_AS_KEY)
    return val && ['teacher', 'student', 'parent', 'referral'].includes(val) ? val : 'admin'
  } catch {
    return 'admin'
  }
}

export function TestLabFloatingPill() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const isSuper = isSuperAdminFlagSet()
  const actAs = getActiveTestActAs()

  if (!isSuper || actAs === 'admin') return null

  const handleBackToAdmin = () => {
    try {
      localStorage.removeItem(LS_TEST_ACT_AS_KEY)
      localStorage.setItem(LS_ROLE_KEY, 'admin')
    } catch {
      // ignore
    }
    queryClient.clear()
    navigate('/', { replace: true })
  }

  return (
    <button
      type="button"
      onClick={handleBackToAdmin}
      className="fixed bottom-24 left-3 z-[90] m3-press inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold shadow-m3-elevation-2 backdrop-blur-md"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--primary) 90%, transparent)',
        color: 'var(--on-primary)',
      }}
    >
      <FlaskConical size={13} />
      <span>TEST: {actAs} · Exit</span>
    </button>
  )
}

export function TestLabPanel() {
  const { user, haptic, showAlert } = useTelegram()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const isSuper = isSuperAdminFlagSet()

  const [activeKey, setActiveKey] = useState(() => getActiveTestActAs())
  const [linkInput, setLinkInput] = useState('')
  const [linkProfile, setLinkProfile] = useState('student')
  const [busy, setBusy] = useState(false)
  const [lastResult, setLastResult] = useState(null)

  if (!isSuper) return null

  const switchTo = (key) => {
    haptic?.selection?.()
    try {
      if (key === 'admin') {
        localStorage.removeItem(LS_TEST_ACT_AS_KEY)
        localStorage.setItem(LS_ROLE_KEY, 'admin')
      } else {
        localStorage.setItem(LS_TEST_ACT_AS_KEY, key)
        if (key === 'referral') localStorage.setItem(LS_ROLE_KEY, 'teacher')
        else localStorage.setItem(LS_ROLE_KEY, key)
      }
    } catch {
      // ignore
    }
    setActiveKey(key)
    queryClient.clear()
    navigate('/', { replace: true })
  }

  const handleRunLink = async (overrideProfile, overrideParam) => {
    const profile = overrideProfile || linkProfile
    const startParam = (overrideParam ?? linkInput).trim()
    if (!startParam) {
      await showAlert('Paste a link or start param (invite_, parent_, claim_, tinv_, ref_)')
      return
    }
    setBusy(true)
    setLastResult(null)
    haptic?.medium?.()
    try {
      const res = await testLabConsumeLink({ profile, startParam })
      setLastResult({ ok: true, res })
      haptic?.success?.()
      queryClient.clear()
    } catch (err) {
      setLastResult({ ok: false, error: err?.message || 'Failed' })
      haptic?.error?.()
    } finally {
      setBusy(false)
    }
  }

  const handleSelfReferral = async () => {
    const status = await fetchTestLabStatus().catch(() => null)
    const tgId = status?.adminTelegramId || user?.id
    if (!tgId) return
    const param = `ref_${tgId}`
    setLinkProfile('referral')
    setLinkInput(param)
    await handleRunLink('referral', param)
  }

  const handleReset = async () => {
    setBusy(true)
    haptic?.warning?.()
    try {
      const res = await testLabReset({ profile: 'all' })
      setLastResult({ ok: true, res })
      try {
        localStorage.removeItem(LS_TEST_ACT_AS_KEY)
      } catch {
        // ignore
      }
      setActiveKey('admin')
      queryClient.clear()
      haptic?.success?.()
      await showAlert(`Test profiles cleaned (${res.removedTelegramIds?.length || 0} removed).`)
    } catch (err) {
      haptic?.error?.()
      await showAlert(err?.message || 'Reset failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="m3-card space-y-4 border border-primary/35">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <FlaskConical size={16} />
          </div>
          <div className="min-w-0">
            <p className="m3-title-sm text-on-surface truncate">Test Lab (Superadmin)</p>
            <p className="text-[11px] text-on-surface-variant truncate">
              Single-account role &amp; link tester
            </p>
          </div>
        </div>
        <span className="badge-upcoming text-[10px]">
          {activeKey}
        </span>
      </div>

      {/* Role Switcher */}
      <div className="grid grid-cols-2 gap-2">
        {SWITCH_OPTIONS.map(({ key, label, Icon }) => {
          const active = activeKey === key
          return (
            <button
              key={key}
              type="button"
              onClick={() => switchTo(key)}
              className={`m3-press flex items-center gap-2 px-3 py-2.5 rounded-2xl text-xs font-bold transition-colors ${
                active
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-high text-on-surface border border-outline-variant/40'
              }`}
            >
              <Icon size={14} className="shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          )
        })}
      </div>

      {/* Real link tester */}
      <div className="space-y-2.5 pt-2 border-t border-outline-variant/40">
        <p className="text-xs font-bold text-on-surface-variant flex items-center gap-1.5">
          <Link2 size={13} className="text-primary" />
          Test invite / claim / parent / referral link
        </p>

        <div className="flex gap-1.5 flex-wrap">
          {['student', 'parent', 'teacher', 'referral'].map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setLinkProfile(p)}
              className={`m3-press px-2.5 py-1 rounded-full text-[11px] font-bold capitalize ${
                linkProfile === p
                  ? 'bg-secondary-container text-on-secondary-container'
                  : 'bg-surface-high text-on-surface-variant'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={linkInput}
          onChange={(e) => setLinkInput(e.target.value)}
          placeholder="https://t.me/...?start=invite_... or ref_..."
          className="m3-input text-xs"
        />

        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleRunLink()}
            className="m3-btn-sm-filled flex-1"
          >
            {busy ? 'Running...' : 'Run Link'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSelfReferral}
            className="m3-btn-sm-tonal flex-1"
          >
            Self-Referral
          </button>
        </div>

        {lastResult && (
          <pre
            className={`text-[10px] rounded-xl p-2.5 overflow-x-auto leading-relaxed ${
              lastResult.ok
                ? 'bg-success-container/50 text-on-success-container'
                : 'bg-error-container/60 text-on-error-container'
            }`}
          >
            {lastResult.ok ? JSON.stringify(lastResult.res, null, 2).slice(0, 500) : lastResult.error}
          </pre>
        )}
      </div>

      {/* Cleanup */}
      <button
        type="button"
        disabled={busy}
        onClick={handleReset}
        className="m3-press w-full h-10 rounded-2xl border border-error/30 text-error text-xs font-bold flex items-center justify-center gap-1.5"
      >
        <RotateCcw size={13} />
        <span>Reset Test Profiles</span>
      </button>
    </div>
  )
}
