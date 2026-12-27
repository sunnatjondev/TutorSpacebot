import { createClient } from '@supabase/supabase-js'
import ws from 'ws'
import { config, hasSupabase } from './config.js'
import { buildTelegramUserPayload } from './helpers.js'

export const supabase = hasSupabase
  ? createClient(config.SUPABASE_URL, config.SUPABASE_KEY, {
      realtime: { transport: ws },
    })
  : null

export function requireServiceSupabase() {
  if (!supabase || !config.SUPABASE_SERVICE_KEY) {
    const err = new Error('Backend Supabase service key is not configured')
    err.status = 503
    throw err
  }
}

export function isSuperAdmin(telegramUserOrId) {
  const id = typeof telegramUserOrId === 'object' ? telegramUserOrId?.id : telegramUserOrId
  return Boolean(config.ADMIN_TELEGRAM_ID && Number(id) === config.ADMIN_TELEGRAM_ID)
}

export async function getUserRowByTelegramId(telegramId, options = {}, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const { includeDeactivated = false } = options
  requireService()
  if (!telegramId) return null

  let query = db
    .from('users')
    .select('id, role, center_id, first_name, last_name, username, photo_url, telegram_id, language, lesson_reminders_enabled, payment_alerts_enabled, post_lesson_enabled, salary_type, salary_rate, awaiting_receipt_tx_id, deactivated_at')
    .eq('telegram_id', telegramId)

  if (!includeDeactivated) {
    query = query.is('deactivated_at', null)
  }

  const { data, error } = await query.maybeSingle()
  if (error) throw error
  return data
}

/** Student must belong to at least one group in the actor's center (admin) or under the teacher. */
export async function requireStudentManagedByUser(user, studentId, deps = {}) {
  const db = deps.supabase || supabase
  if (!studentId) {
    const err = new Error('studentId is required')
    err.status = 400
    throw err
  }

  const { data: memberships, error } = await db
    .from('group_members')
    .select('group:groups(id, center_id, teacher_id)')
    .eq('student_id', studentId)

  if (error) throw error

  const allowed = (memberships || []).some((row) => {
    const group = row.group
    if (!group) return false
    if (user.role === 'admin' && user.center_id && group.center_id === user.center_id) return true
    if (user.role === 'teacher' && user.center_id && group.teacher_id === user.id && group.center_id === user.center_id) return true
    return false
  })

  if (!allowed) {
    const err = new Error('Forbidden: student is not in your center or groups')
    err.status = 403
    throw err
  }
}

export async function upsertTrustedTelegramUser(telegramUser, overrides = {}, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()

  const { data: existing, error: existingErr } = await db
    .from('users')
    .select('id, role, center_id, deactivated_at')
    .eq('telegram_id', telegramUser.id)
    .maybeSingle()

  if (existingErr) throw existingErr
  if (existing?.deactivated_at) {
    const err = new Error('Account has been deactivated')
    err.status = 403
    err.code = 'ACCOUNT_DEACTIVATED'
    throw err
  }

  const targetRole = overrides.role !== undefined ? overrides.role : (existing?.role || null)

  const payload = {
    ...buildTelegramUserPayload(telegramUser),
    ...overrides,
    role: targetRole,
  }

  const { data, error } = await db
    .from('users')
    .upsert(payload, { onConflict: 'telegram_id', ignoreDuplicates: false })
    .select('id, telegram_id, role, center_id, first_name, last_name, username, photo_url, language, lesson_reminders_enabled, payment_alerts_enabled, post_lesson_enabled, salary_type, salary_rate, awaiting_receipt_tx_id, deactivated_at')
    .single()

  if (error) throw error
  if (data?.deactivated_at) {
    const err = new Error('Account has been deactivated')
    err.status = 403
    err.code = 'ACCOUNT_DEACTIVATED'
    throw err
  }
  return data
}

export async function requireUserRow(telegramUser, deps = {}) {
  const userRow = await upsertTrustedTelegramUser(telegramUser, {}, deps)
  if (!userRow) {
    const err = new Error('User not found')
    err.status = 404
    throw err
  }
  return userRow
}

export function requireCenterId(user) {
  if (!user?.center_id) {
    const error = new Error('Center workspace is not configured. Please complete onboarding.')
    error.status = 400
    throw error
  }
  return user.center_id
}

export function requireStaff(user) {
  if (!user || (user.role !== 'teacher' && user.role !== 'admin')) {
    const error = new Error('Forbidden: Teacher or admin access required')
    error.status = 403
    throw error
  }
  return true
}

export function requireAdmin(user) {
  if (!user || user.role !== 'admin') {
    const error = new Error('Forbidden: Admin access required')
    error.status = 403
    throw error
  }
  requireCenterId(user)
  return true
}

export async function requireCenterBillingAccess(user, deps = {}) {
  const db = deps.supabase || supabase
  const centerId = requireCenterId(user)
  const { data: center, error } = await db
    .from('centers')
    .select('id, name, owner_id, created_at')
    .eq('id', centerId)
    .maybeSingle()

  if (error) throw error
  if (!center) {
    const err = new Error('Center not found')
    err.status = 404
    throw err
  }

  const canManage = user.role === 'admin' || center.owner_id === user.id
  return { center, canManage }
}

export async function requireGroupOwner(userId, groupId, userRole = null, userCenterId = null, deps = {}) {
  const db = deps.supabase || supabase
  if (!groupId) {
    const err = new Error('groupId is required')
    err.status = 400
    throw err
  }

  const { data: group, error } = await db
    .from('groups')
    .select('id, teacher_id, center_id')
    .eq('id', groupId)
    .maybeSingle()

  if (error) throw error
  if (!group) {
    const err = new Error('Group not found')
    err.status = 404
    throw err
  }

  if (userRole === 'admin' && userCenterId && group.center_id === userCenterId) {
    return group
  }

  if (userRole === 'teacher' && userCenterId && group.teacher_id === userId && group.center_id === userCenterId) {
    return group
  }

  const err = new Error('Unauthorized: you do not own this group')
  err.status = 403
  throw err
}

export async function requireSessionOwner(userId, sessionId, userRole = null, userCenterId = null, deps = {}) {
  const db = deps.supabase || supabase
  if (!sessionId) {
    const err = new Error('sessionId is required')
    err.status = 400
    throw err
  }

  const { data: session, error } = await db
    .from('sessions')
    .select('id, group_id, groups(teacher_id, center_id)')
    .eq('id', sessionId)
    .maybeSingle()

  if (error) throw error
  if (!session) {
    const err = new Error('Session not found')
    err.status = 404
    throw err
  }

  if (userRole === 'admin' && userCenterId && session.groups?.center_id === userCenterId) {
    return session
  }

  if (userRole === 'teacher' && userCenterId && session.groups?.teacher_id === userId && session.groups?.center_id === userCenterId) {
    return session
  }

  const err = new Error('Unauthorized: you do not own this session')
  err.status = 403
  throw err
}

export async function requireGroupMember(studentId, groupId, deps = {}) {
  const db = deps.supabase || supabase
  if (!studentId) {
    const err = new Error('studentId is required')
    err.status = 400
    throw err
  }
  if (!groupId) {
    const err = new Error('groupId is required')
    err.status = 400
    throw err
  }

  const { data: membership, error } = await db
    .from('group_members')
    .select('id')
    .eq('student_id', studentId)
    .eq('group_id', groupId)
    .maybeSingle()

  if (error) throw error
  if (!membership) {
    const err = new Error('Student is not a member of this group')
    err.status = 400
    throw err
  }
  return membership
}
