import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { upsertTelegramUser } from '../hooks/api/auth'
import { useTelegram } from '../hooks/useTelegram'
import { isBackendConfigured } from '../lib/backend'
import { LS_ROLE_KEY, LS_TG_ID_KEY } from '../lib/constants'

function RouteLoading() {
  return (
    <div className="min-h-screen bg-surface-lowest flex items-center justify-center">
      <div className="flex flex-col items-center gap-5">
        <div className="h-10 w-10 rounded-full border-[3px] border-surface-container-highest border-t-brand animate-spin" />
        <p className="m3-label text-on-surface-variant font-medium animate-pulse">Yuklanmoqda...</p>
      </div>
    </div>
  )
}

export default function RouteGuard({ role, children }) {
  const { user, ready } = useTelegram()
  const [status, setStatus] = useState('checking')

  const roleKey = Array.isArray(role) ? role.join(',') : role

  useEffect(() => {
    if (!ready) return

    let cancelled = false

    async function checkAccess() {
      if (!user?.id) {
        setStatus('denied')
        return
      }

      const allowedRoles = roleKey ? roleKey.split(',') : []

      // Fast path to avoid API calls on every page transition
      const savedRole = localStorage.getItem(LS_ROLE_KEY)
      const savedTgId = localStorage.getItem(LS_TG_ID_KEY)
      if (allowedRoles.includes(savedRole) && savedTgId === String(user.id)) {
        setStatus('allowed')
        return
      }

      try {
        const dbUser = await upsertTelegramUser(user)
        if (cancelled) return

        if (allowedRoles.includes(dbUser?.role)) {
          localStorage.setItem(LS_ROLE_KEY, dbUser.role)
          localStorage.setItem(LS_TG_ID_KEY, String(user.id))
          setStatus('allowed')
          return
        }

        setStatus('denied')
      } catch (error) {
        console.warn('[RouteGuard] role check failed:', error)

        if (error?.status === 401 || error?.name === 'AuthError') {
          localStorage.removeItem(LS_ROLE_KEY)
          localStorage.removeItem(LS_TG_ID_KEY)
          return
        }

        // Fallback to localStorage if backend is not available
        if (!isBackendConfigured) {
          const cachedRole = localStorage.getItem(LS_ROLE_KEY)
          const cachedTgId = localStorage.getItem(LS_TG_ID_KEY)
          setStatus(allowedRoles.includes(cachedRole) && cachedTgId === String(user.id) ? 'allowed' : 'denied')
          return
        }

        if (!cancelled) setStatus('denied')
      }
    }

    checkAccess()

    return () => {
      cancelled = true
    }
  }, [ready, roleKey, user])

  if (status === 'checking') return <RouteLoading />

  if (status !== 'allowed') {
    return <Navigate to="/" replace />
  }

  return children
}
