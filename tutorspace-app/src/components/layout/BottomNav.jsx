import { useState, useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  Users,
  CalendarDays,
  Wallet,
  Settings,
  GraduationCap,
  Building2,
} from 'lucide-react'
import { useI18n } from '../../i18n/index.jsx'
import { useTelegram } from '../../hooks/useTelegram'
import { getTelegramViewportHeights, onTelegramViewportChanged } from '../../lib/telegram/bridge.js'

const adminPaths = [
  { icon: LayoutDashboard, path: '/admin/home', key: 'nav.home' },
  { icon: GraduationCap, path: '/admin/teachers', key: 'nav.teachers' },
  { icon: Building2, path: '/admin/rooms', key: 'nav.rooms' },
  { icon: Wallet, path: '/admin/finance', key: 'nav.finance' },
  { icon: Settings, path: '/admin/settings', key: 'nav.settings' },
]

const teacherPaths = [
  { icon: LayoutDashboard, path: '/teacher/home', key: 'nav.home' },
  { icon: Users, path: '/teacher/groups', key: 'nav.groups' },
  { icon: CalendarDays, path: '/teacher/schedule', key: 'nav.schedule' },
  { icon: Wallet, path: '/teacher/finance', key: 'nav.finance' },
  { icon: Settings, path: '/teacher/settings', key: 'nav.settings' },
]

const studentPaths = [
  { icon: LayoutDashboard, path: '/student/home', key: 'nav.home' },
  { icon: Users, path: '/student/groups', key: 'nav.groups' },
  { icon: CalendarDays, path: '/student/schedule', key: 'nav.schedule' },
  { icon: Wallet, path: '/student/finance', key: 'nav.finance' },
  { icon: Settings, path: '/student/settings', key: 'nav.settings' },
]

const parentPaths = [
  { icon: LayoutDashboard, path: '/parent/home', key: 'nav.home' },
  { icon: Settings, path: '/parent/settings', key: 'nav.settings' },
]

export function BottomNav({ role = 'teacher' }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { t } = useI18n()
  const { haptic } = useTelegram()

  let tabs = teacherPaths
  if (role === 'admin') tabs = adminPaths
  else if (role === 'parent') tabs = parentPaths
  else if (role === 'student') tabs = studentPaths

  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false)

  useEffect(() => {
    const handleResize = () => {
      const vp = getTelegramViewportHeights()
      if (vp) {
        setIsKeyboardOpen(vp.stableHeight - vp.height > 80)
        return
      }

      const isMobileViewport = window.matchMedia('(max-width: 768px)').matches
        || window.matchMedia('(pointer: coarse)').matches
      if (!isMobileViewport) {
        setIsKeyboardOpen(false)
        return
      }

      const visualHeight = window.visualViewport?.height ?? window.innerHeight
      setIsKeyboardOpen(window.innerHeight - visualHeight > 120)
    }
    const offViewport = onTelegramViewportChanged(handleResize)
    window.visualViewport?.addEventListener('resize', handleResize)
    window.addEventListener('resize', handleResize)
    handleResize()

    return () => {
      offViewport()
      window.visualViewport?.removeEventListener('resize', handleResize)
      window.removeEventListener('resize', handleResize)
    }
  }, [])

  if (isKeyboardOpen) return null

  return (
    <nav className="m3-bottom-nav" aria-label="Main navigation">
      {tabs.map((tab) => {
        const Icon = tab.icon
        const isActive = location.pathname.startsWith(tab.path)
          || (tab.path === '/admin/finance' && location.pathname.startsWith('/admin/analytics'))
          || (tab.path === '/teacher/finance' && (
            location.pathname.startsWith('/teacher/analytics')
            || location.pathname.startsWith('/teacher/salary')
          ))

        return (
          <button
            key={tab.path}
            type="button"
            aria-current={isActive ? 'page' : undefined}
            className={`m3-nav-item ${isActive ? 'active' : ''}`}
            onClick={() => {
              if (!isActive) {
                haptic?.selection()
                navigate(tab.path)
              }
            }}
          >
            <div className="m3-nav-indicator" aria-hidden="true" />
            <Icon
              size={22}
              strokeWidth={isActive ? 2.4 : 1.9}
              className="relative z-10"
              aria-hidden="true"
            />
            <span className="relative z-10 text-[10px] leading-tight font-semibold truncate max-w-full px-0.5">
              {t(tab.key)}
            </span>
          </button>
        )
      })}
    </nav>
  )
}
