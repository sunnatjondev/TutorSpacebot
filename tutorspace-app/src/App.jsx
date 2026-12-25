import { Suspense, lazy, useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { useTelegram } from './hooks/useTelegram'
import { useI18n } from './i18n/index.jsx'
import { upsertTelegramUser } from './hooks/api/auth'
import { joinGroupByToken } from './hooks/api/useStudent'
import { joinStudentClaim, isBackendConfigured, onAuthError } from './lib/backend'
import { LS_ROLE_KEY, LS_TG_ID_KEY } from './lib/constants'
import RouteGuard from './components/RouteGuard'

const RoleSelection = lazy(() => import('./pages/RoleSelection'))
const TeacherDashboard = lazy(() => import('./pages/teacher/TeacherDashboard'))
const TeacherGroups = lazy(() => import('./pages/teacher/TeacherGroups'))
const GroupDetail = lazy(() => import('./pages/teacher/GroupDetail'))
const TeacherSchedule = lazy(() => import('./pages/teacher/TeacherSchedule'))
const TeacherFinance = lazy(() => import('./pages/teacher/TeacherFinance'))
const TeacherSettings = lazy(() => import('./pages/teacher/TeacherSettings'))
const TeacherAnalytics = lazy(() => import('./pages/teacher/TeacherAnalytics'))
const Subscription = lazy(() => import('./pages/teacher/Subscription'))
const AddStudent = lazy(() => import('./pages/teacher/AddStudent'))
const TeacherSalary = lazy(() => import('./pages/teacher/TeacherSalary'))
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'))
const TeacherManagement = lazy(() => import('./pages/admin/TeacherManagement'))
const RoomManagement = lazy(() => import('./pages/admin/RoomManagement'))
const StudentDashboard = lazy(() => import('./pages/student/StudentDashboard'))
const StudentGroups = lazy(() => import('./pages/student/StudentGroups'))
const StudentSchedule = lazy(() => import('./pages/student/StudentSchedule'))
const StudentFinance = lazy(() => import('./pages/student/StudentFinance'))
const StudentSettings = lazy(() => import('./pages/student/StudentSettings'))
const ParentDashboard = lazy(() => import('./pages/parent/ParentDashboard'))
const ParentSettings = lazy(() => import('./pages/parent/ParentSettings'))




function LoadingScreen() {
  return (
    <div className="min-h-screen bg-surface-lowest flex items-center justify-center">
      <div className="flex flex-col items-center gap-5">
        <div className="h-10 w-10 rounded-full border-[3px] border-surface-container-highest border-t-brand animate-spin" />
        <p className="m3-label text-on-surface-variant font-medium animate-pulse">Yuklanmoqda...</p>
      </div>
    </div>
  )
}

function SessionExpiredScreen({ error }) {
  const { lang } = useI18n()
  const isRu = lang === 'ru'
  const canClose = Boolean(window?.Telegram?.WebApp?.close)

  const title = isRu ? 'Сессия Telegram истекла' : 'Telegram sessiyasi tugadi'
  const description = error?.code === 'AUTH_MISSING'
    ? (isRu
      ? 'Не удалось подтвердить запуск из Telegram. Закройте и заново откройте Mini App.'
      : "Telegram orqali kirishni tasdiqlab bo'lmadi. Mini App'ni yopib, qaytadan oching.")
    : (isRu
      ? 'Срок действия авторизации истёк или подпись недействительна. Переоткройте Mini App, чтобы продолжить.'
      : "Avtorizatsiya muddati tugagan yoki imzo noto'g'ri. Davom etish uchun Mini App'ni qaytadan oching.")

  return (
    <div className="min-h-screen bg-surface-lowest text-on-surface flex items-center justify-center px-6">
      <div className="m3-card w-full max-w-sm text-center space-y-4">
        <h1 className="m3-title-lg text-on-surface">{title}</h1>
        <p className="text-m3-body-md text-on-surface-variant">{description}</p>
        <div className="flex flex-col gap-2 pt-2">
          <button
            type="button"
            className="m3-btn-filled w-full"
            onClick={() => window.location.reload()}
          >
            {isRu ? 'Обновить' : 'Qayta yuklash'}
          </button>
          {canClose && (
            <button
              type="button"
              className="m3-btn-outline w-full"
              onClick={() => window.Telegram.WebApp.close()}
            >
              {isRu ? 'Закрыть Mini App' : "Mini App'ni yopish"}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function AuthGate({ onSessionExpired }) {
  const { user, ready } = useTelegram()
  const navigate = useNavigate()
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    if (!ready) return

    async function checkUser() {
      const savedRole = localStorage.getItem(LS_ROLE_KEY)
      const savedTgId = localStorage.getItem(LS_TG_ID_KEY)
      const currentTgId = user ? String(user.id) : null

      const tg = window?.Telegram?.WebApp
      const startParam = tg?.initDataUnsafe?.start_param || new URLSearchParams(window.location.search).get('startapp')
      const isInvite = startParam && startParam.startsWith('invite_')
      const inviteToken = isInvite ? startParam.replace('invite_', '') : null
      const isClaim = startParam && startParam.startsWith('claim_')
      const claimToken = isClaim ? startParam.replace('claim_', '') : null

      if (isBackendConfigured && user) {
        try {
          let dbUser = await upsertTelegramUser(user)

          if (claimToken) {
            const claimRes = await joinStudentClaim(claimToken)
            if (claimRes.success || claimRes.user) {
              dbUser = { ...(claimRes.user || {}), role: 'student' }
              if (tg?.showAlert) {
                tg.showAlert("Telegram profilingiz talaba kartasiga ulandi! 🎉")
              }
            } else {
              const claimErr = claimRes.error || "Bog'lash havolasi yaroqsiz yoki muddati tugagan ❌"
              if (tg?.showAlert) tg.showAlert(claimErr)
              else alert(claimErr)
            }
          } else if (inviteToken) {
            const joinRes = await joinGroupByToken(inviteToken)
            if (joinRes.success) {
              dbUser = { ...dbUser, role: joinRes.role }
              if (tg?.showAlert) {
                tg.showAlert(`Tabriklaymiz! Siz "${joinRes.groupName}" guruhiga qo'shildingiz! 🎉`)
              } else {
                alert(`Tabriklaymiz! Siz "${joinRes.groupName}" guruhiga qo'shildingiz! 🎉`)
              }
            } else {
              const errMsg = joinRes.code === 'subscription_expired'
                ? "Ushbu o'quv markazining obunasi tugagan. O'qituvchi bilan bog'laning."
                : joinRes.code === 'plan_limit_reached'
                ? "Markaz tarifidagi o'quvchilar limitiga yetilgan. O'qituvchi bilan bog'laning."
                : 'Guruh topilmadi yoki taklif havolasi yaroqsiz ❌'
              if (tg?.showAlert) {
                tg.showAlert(errMsg)
              } else {
                alert(errMsg)
              }
            }
          }

          if (dbUser?.role) {
            localStorage.setItem(LS_ROLE_KEY, dbUser.role)
            localStorage.setItem(LS_TG_ID_KEY, currentTgId)
            
            let targetPath = '/student/home'
            if (dbUser.role === 'admin') targetPath = '/admin/home'
            else if (dbUser.role === 'teacher') targetPath = '/teacher/home'
            else if (dbUser.role === 'parent') targetPath = '/parent/home'

            navigate(targetPath, { replace: true })
            setChecking(false)
            return
          }
        } catch (error) {
          console.error('[Auth] Session check failed:', error)
          if (error?.status === 401 || error?.name === 'AuthError') {
            localStorage.removeItem(LS_ROLE_KEY)
            localStorage.removeItem(LS_TG_ID_KEY)
            onSessionExpired?.(error)
            setChecking(false)
            return
          }
        }
      }

      if (savedRole && savedTgId && currentTgId && savedTgId === currentTgId) {
        let targetPath = '/student/home'
        if (savedRole === 'admin') targetPath = '/admin/home'
        else if (savedRole === 'teacher') targetPath = '/teacher/home'
        else if (savedRole === 'parent') targetPath = '/parent/home'

        navigate(targetPath, { replace: true })
        setChecking(false)
        return
      }

      if (savedTgId && currentTgId && savedTgId !== currentTgId) {
        localStorage.removeItem(LS_ROLE_KEY)
        localStorage.removeItem(LS_TG_ID_KEY)
      }

      setChecking(false)
    }

    checkUser()
  }, [ready, user, navigate, onSessionExpired])

  if (checking) {
    return <LoadingScreen />
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-surface-lowest flex items-center justify-center px-6">
        <div className="max-w-sm text-center space-y-3">
          <h1 className="text-2xl font-extrabold text-on-surface">TutorSpace</h1>
          <p className="text-on-surface-variant text-sm">
            Ilovani ishga tushirish uchun TutorSpace mini app&apos;ni Telegram ichida oching.
          </p>
        </div>
      </div>
    )
  }

  return <RoleSelection />
}

function ScrollToTop() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo(0, 0)
    const timer = setTimeout(() => {
      window.scrollTo(0, 0)
      document.querySelectorAll('.page-wrapper').forEach((el) => {
        el.scrollTop = 0
      })
      document.querySelectorAll('.overflow-y-auto').forEach((el) => {
        el.scrollTop = 0
      })
    }, 100)
    return () => clearTimeout(timer)
  }, [pathname])

  return null
}

export default function App() {
  const [authError, setAuthError] = useState(null)

  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual'
    }
    return onAuthError((error) => {
      localStorage.removeItem(LS_ROLE_KEY)
      localStorage.removeItem(LS_TG_ID_KEY)
      setAuthError(error)
    })
  }, [])

  if (authError) {
    return <SessionExpiredScreen error={authError} />
  }

  return (
    <BrowserRouter>
      <ScrollToTop />
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/" element={<AuthGate onSessionExpired={setAuthError} />} />

          {/* Admin Routes */}
          <Route path="/admin/home" element={<RouteGuard role="admin"><AdminDashboard /></RouteGuard>} />
          <Route path="/admin/teachers" element={<RouteGuard role="admin"><TeacherManagement /></RouteGuard>} />
          <Route path="/admin/rooms" element={<RouteGuard role="admin"><RoomManagement /></RouteGuard>} />
          <Route path="/admin/finance" element={<RouteGuard role="admin"><TeacherFinance /></RouteGuard>} />
          <Route path="/admin/analytics" element={<RouteGuard role="admin"><TeacherAnalytics /></RouteGuard>} />
          <Route path="/admin/groups" element={<RouteGuard role="admin"><TeacherGroups /></RouteGuard>} />
          <Route path="/admin/groups/:id" element={<RouteGuard role="admin"><GroupDetail /></RouteGuard>} />
          <Route path="/admin/settings" element={<RouteGuard role="admin"><TeacherSettings /></RouteGuard>} />
          <Route path="/admin/subscription" element={<RouteGuard role="admin"><Subscription /></RouteGuard>} />

          {/* Teacher Routes */}
          <Route path="/teacher/home" element={<RouteGuard role={['teacher', 'admin']}><TeacherDashboard /></RouteGuard>} />
          <Route path="/teacher/groups" element={<RouteGuard role={['teacher', 'admin']}><TeacherGroups /></RouteGuard>} />
          <Route path="/teacher/groups/:id" element={<RouteGuard role={['teacher', 'admin']}><GroupDetail /></RouteGuard>} />
          <Route path="/teacher/schedule" element={<RouteGuard role={['teacher', 'admin']}><TeacherSchedule /></RouteGuard>} />
          <Route path="/teacher/salary" element={<RouteGuard role={['teacher', 'admin']}><TeacherSalary /></RouteGuard>} />
          <Route path="/teacher/finance" element={<RouteGuard role={['teacher', 'admin']}><TeacherFinance /></RouteGuard>} />
          <Route path="/teacher/analytics" element={<RouteGuard role={['teacher', 'admin']}><TeacherAnalytics /></RouteGuard>} />
          <Route path="/teacher/settings" element={<RouteGuard role={['teacher', 'admin']}><TeacherSettings /></RouteGuard>} />
          <Route path="/teacher/add-student" element={<RouteGuard role={['teacher', 'admin']}><AddStudent /></RouteGuard>} />
          <Route path="/teacher/subscription" element={<RouteGuard role={['teacher', 'admin']}><Subscription /></RouteGuard>} />

          <Route path="/student/home" element={<RouteGuard role="student"><StudentDashboard /></RouteGuard>} />
          <Route path="/student/groups" element={<RouteGuard role="student"><StudentGroups /></RouteGuard>} />
          <Route path="/student/schedule" element={<RouteGuard role="student"><StudentSchedule /></RouteGuard>} />
          <Route path="/student/finance" element={<RouteGuard role="student"><StudentFinance /></RouteGuard>} />
          <Route path="/student/settings" element={<RouteGuard role="student"><StudentSettings /></RouteGuard>} />

          <Route path="/parent/home" element={<RouteGuard role="parent"><ParentDashboard /></RouteGuard>} />
          <Route path="/parent/settings" element={<RouteGuard role="parent"><ParentSettings /></RouteGuard>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
