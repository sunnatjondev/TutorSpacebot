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
    throw new Error('Backend Supabase service key is not configured')
  }
}

export function isSuperAdmin(telegramUserOrId) {
  const id = typeof telegramUserOrId === 'object' ? telegramUserOrId?.id : telegramUserOrId
  return Boolean(config.ADMIN_TELEGRAM_ID && Number(id) === config.ADMIN_TELEGRAM_ID)
}

export async function getUserRowByTelegramId(telegramId) {
  requireServiceSupabase()
  if (!telegramId) return null

  const { data, error } = await supabase
    .from('users')
    .select('id, role, center_id, first_name, last_name, username, photo_url, telegram_id, language, lesson_reminders_enabled, payment_alerts_enabled, salary_type, salary_rate, awaiting_receipt_tx_id, deactivated_at')
    .eq('telegram_id', telegramId)
    .is('deactivated_at', null)
    .maybeSingle()

  if (error) throw error
  return data
}

/** Student must belong to at least one group in the actor's center (admin) or under the teacher. */
export async function requireStudentManagedByUser(user, studentId) {
  if (!studentId) {
    const err = new Error('studentId is required')
    err.status = 400
    throw err
  }

  const { data: memberships, error } = await supabase
    .from('group_members')
    .select('group:groups(id, center_id, teacher_id)')
    .eq('student_id', studentId)

  if (error) throw error

  const allowed = (memberships || []).some((row) => {
    const group = row.group
    if (!group) return false
    if (user.role === 'admin' && user.center_id && group.center_id === user.center_id) return true
    if (user.role === 'teacher' && group.teacher_id === user.id) return true
    return false
  })

  if (!allowed) {
    const err = new Error('Forbidden: student is not in your center or groups')
    err.status = 403
    throw err
  }
}

export async function getUserRowByUsername(username) {
  const normalizedUsername = typeof username === 'string' ? username.trim().replace(/^@/, '') : null
  if (!normalizedUsername) return null

  const { data, error } = await supabase
    .from('users')
    .select('id, role, first_name, last_name, username, photo_url, telegram_id, salary_type, salary_rate')
    .eq('username', normalizedUsername)
    .maybeSingle()

  if (error) throw error
  return data
}

export async function upsertTrustedTelegramUser(telegramUser, overrides = {}) {
  requireServiceSupabase()

  const { data: existing } = await supabase
    .from('users')
    .select('role, center_id')
    .eq('telegram_id', telegramUser.id)
    .maybeSingle()

  const targetRole = overrides.role !== undefined ? overrides.role : (existing?.role || null)

  const payload = {
    ...buildTelegramUserPayload(telegramUser),
    ...overrides,
    role: targetRole,
  }

  const { data, error } = await supabase
    .from('users')
    .upsert(payload, { onConflict: 'telegram_id', ignoreDuplicates: false })
    .select('id, telegram_id, role, center_id, first_name, last_name, username, photo_url, language, lesson_reminders_enabled, payment_alerts_enabled, salary_type, salary_rate, awaiting_receipt_tx_id')
    .single()

  if (error) throw error
  return data
}

export async function requireUserRow(telegramUser) {
  const userRow = await upsertTrustedTelegramUser(telegramUser)
  if (!userRow) throw new Error('User not found')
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

export function requireAdmin(user) {
  if (!user || user.role !== 'admin') {
    const error = new Error('Forbidden: Admin access required')
    error.status = 403
    throw error
  }
  requireCenterId(user)
  return true
}

export async function requireCenterBillingAccess(user) {
  const centerId = requireCenterId(user)
  const { data: center, error } = await supabase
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

export async function requireGroupAccess(user, groupId) {
  if (!groupId) {
    const err = new Error('groupId is required')
    err.status = 400
    throw err
  }

  const { data: group } = await supabase
    .from('groups')
    .select('id, teacher_id, center_id, name, subject, room_id, price_per_month, billing_day, color, schedule_template')
    .eq('id', groupId)
    .maybeSingle()

  if (!group) {
    const err = new Error('Group not found')
    err.status = 404
    throw err
  }

  if (user.role === 'admin' && user.center_id && group.center_id === user.center_id) {
    return group
  }

  if (user.role === 'teacher' && group.teacher_id === user.id) {
    return group
  }

  const err = new Error('Forbidden: You do not have access to this group')
  err.status = 403
  throw err
}

export async function requireGroupOwner(userId, groupId, userRole = null, userCenterId = null) {
  if (!groupId) {
    const err = new Error('groupId is required')
    err.status = 400
    throw err
  }

  const { data: group } = await supabase
    .from('groups')
    .select('id, teacher_id, center_id')
    .eq('id', groupId)
    .maybeSingle()

  if (!group) {
    const err = new Error('Group not found')
    err.status = 404
    throw err
  }

  if (userRole === 'admin' && userCenterId && group.center_id === userCenterId) {
    return group
  }

  if (group.teacher_id === userId) {
    return group
  }

  const err = new Error('Unauthorized: you do not own this group')
  err.status = 403
  throw err
}

export async function requireSessionAccess(user, sessionId) {
  if (!sessionId) {
    const err = new Error('sessionId is required')
    err.status = 400
    throw err
  }

  const { data: session } = await supabase
    .from('sessions')
    .select('id, group_id, groups(id, teacher_id, center_id, name)')
    .eq('id', sessionId)
    .maybeSingle()

  if (!session) {
    const err = new Error('Session not found')
    err.status = 404
    throw err
  }

  if (user.role === 'admin' && user.center_id && session.groups?.center_id === user.center_id) {
    return session
  }

  if (user.role === 'teacher' && session.groups?.teacher_id === user.id) {
    return session
  }

  const err = new Error('Forbidden: You do not have access to this session')
  err.status = 403
  throw err
}

export async function requireSessionOwner(userId, sessionId, userRole = null, userCenterId = null) {
  if (!sessionId) {
    const err = new Error('sessionId is required')
    err.status = 400
    throw err
  }

  const { data: session } = await supabase
    .from('sessions')
    .select('id, group_id, groups(teacher_id, center_id)')
    .eq('id', sessionId)
    .maybeSingle()

  if (!session) {
    const err = new Error('Session not found')
    err.status = 404
    throw err
  }

  if (userRole === 'admin' && userCenterId && session.groups?.center_id === userCenterId) {
    return session
  }

  if (session.groups?.teacher_id === userId) {
    return session
  }

  const err = new Error('Unauthorized: you do not own this session')
  err.status = 403
  throw err
}

export async function requireGroupMember(studentId, groupId) {
  if (!studentId) throw new Error('studentId is required')
  if (!groupId) throw new Error('groupId is required')

  const { data: membership, error } = await supabase
    .from('group_members')
    .select('id')
    .eq('student_id', studentId)
    .eq('group_id', groupId)
    .maybeSingle()

  if (error) throw error
  if (!membership) throw new Error('Student is not a member of this group')
  return membership
}
