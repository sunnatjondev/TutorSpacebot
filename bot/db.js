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

export async function getUserRowByTelegramId(telegramId) {
  requireServiceSupabase()
  if (!telegramId) return null

  const { data, error } = await supabase
    .from('users')
    .select('id, role, first_name, last_name, username, photo_url, telegram_id, lesson_reminders_enabled, payment_alerts_enabled, salary_type, salary_rate')
    .eq('telegram_id', telegramId)
    .maybeSingle()

  if (error) throw error
  return data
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
    .select('role')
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
    .select('id, telegram_id, role, first_name, last_name, username, photo_url, lesson_reminders_enabled, payment_alerts_enabled, salary_type, salary_rate')
    .single()

  if (error) throw error
  return data
}

export async function requireUserRow(telegramUser) {
  const userRow = await upsertTrustedTelegramUser(telegramUser)
  if (!userRow) throw new Error('User not found')
  return userRow
}

export function requireAdmin(user) {
  if (!user || user.role !== 'admin') {
    const error = new Error('Forbidden: Admin access required')
    error.status = 403
    throw error
  }
  return true
}

export async function requireGroupAccess(user, groupId) {
  if (!groupId) {
    const err = new Error('groupId is required')
    err.status = 400
    throw err
  }

  const { data: group } = await supabase
    .from('groups')
    .select('id, teacher_id, name, subject, room_id, price_per_month, billing_day, color, schedule_template')
    .eq('id', groupId)
    .maybeSingle()

  if (!group) {
    const err = new Error('Group not found')
    err.status = 404
    throw err
  }

  if (user.role === 'admin') {
    return group
  }

  if (user.role === 'teacher' && group.teacher_id === user.id) {
    return group
  }

  const err = new Error('Forbidden: You do not have access to this group')
  err.status = 403
  throw err
}

export async function requireGroupOwner(userId, groupId, userRole = null) {
  if (!groupId) {
    const err = new Error('groupId is required')
    err.status = 400
    throw err
  }

  const { data: group } = await supabase
    .from('groups')
    .select('id, teacher_id')
    .eq('id', groupId)
    .maybeSingle()

  if (!group) {
    const err = new Error('Group not found')
    err.status = 404
    throw err
  }

  if (userRole === 'admin' || group.teacher_id === userId) {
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
    .select('id, group_id, groups(id, teacher_id, name)')
    .eq('id', sessionId)
    .maybeSingle()

  if (!session) {
    const err = new Error('Session not found')
    err.status = 404
    throw err
  }

  if (user.role === 'admin') {
    return session
  }

  if (user.role === 'teacher' && session.groups?.teacher_id === user.id) {
    return session
  }

  const err = new Error('Forbidden: You do not have access to this session')
  err.status = 403
  throw err
}

export async function requireSessionOwner(userId, sessionId, userRole = null) {
  if (!sessionId) {
    const err = new Error('sessionId is required')
    err.status = 400
    throw err
  }

  const { data: session } = await supabase
    .from('sessions')
    .select('id, group_id, groups(teacher_id)')
    .eq('id', sessionId)
    .maybeSingle()

  if (!session) {
    const err = new Error('Session not found')
    err.status = 404
    throw err
  }

  if (userRole === 'admin' || session.groups?.teacher_id === userId) {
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
