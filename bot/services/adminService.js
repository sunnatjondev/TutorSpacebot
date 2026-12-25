import { supabase, requireServiceSupabase, requireUserRow, requireAdmin } from '../db.js'
import { randomBytes } from 'node:crypto'
import { config } from '../config.js'
import { autoCompleteExpiredSessions } from './sessionService.js'
import { calculateTeacherMonthlySalary } from '../lib/salary.js'
import {
  assertCanAddTeacher,
  assertSubscriptionActive,
  getCenterSubscriptionState,
  sanitizeSubscriptionState,
} from './subscriptionService.js'

export async function handleAdminDashboard(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const autoComplete = deps.autoCompleteExpiredSessions || autoCompleteExpiredSessions
  const getSubState = deps.getCenterSubscriptionState || getCenterSubscriptionState

  requireService()
  await autoComplete(supabaseClient)
  const user = await getUser(telegramUser)
  requireAdmin(user)
  const centerId = user.center_id

  const now = new Date()
  const targetYear = Number(body.year) || now.getFullYear()
  const targetMonth = Number(body.month) || (now.getMonth() + 1)

  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const todayEnd = new Date(todayStart)
  todayEnd.setDate(todayEnd.getDate() + 1)

  const [
    centerRes,
    groupsRes,
    teachersRes,
    roomsRes,
    subscriptionState,
  ] = await Promise.all([
    supabaseClient.from('centers').select('id, name, owner_id').eq('id', centerId).maybeSingle(),
    supabaseClient.from('groups').select('id, name, subject, teacher_id, room_id, group_members(count)').eq('center_id', centerId),
    supabaseClient.from('users').select('id, first_name, last_name, username, photo_url, salary_type, salary_rate').eq('center_id', centerId).eq('role', 'teacher'),
    supabaseClient.from('rooms').select('id, name, capacity, color').eq('center_id', centerId),
    getSubState(centerId, { includeUsage: true }, deps),
  ])

  if (centerRes.error) throw centerRes.error
  if (groupsRes.error) throw groupsRes.error
  if (teachersRes.error) throw teachersRes.error
  if (roomsRes.error) throw roomsRes.error

  const groups = groupsRes.data || []
  const groupIds = groups.map((g) => g.id)
  const teachers = teachersRes.data || []
  const rooms = roomsRes.data || []

  const [paymentsRes, todaySessionsRes] = groupIds.length > 0
    ? await Promise.all([
        supabaseClient
          .from('payments')
          .select('amount, status, period_month, period_year, teacher_id, group_id')
          .in('group_id', groupIds),
        supabaseClient
          .from('sessions')
          .select('id, scheduled_at, duration_min, status, group:groups(id, name, subject, room_id, teacher:users!groups_teacher_id_fkey(first_name, last_name))')
          .in('group_id', groupIds)
          .gte('scheduled_at', todayStart.toISOString())
          .lt('scheduled_at', todayEnd.toISOString())
          .neq('status', 'cancelled')
          .order('scheduled_at'),
      ])
    : [{ data: [], error: null }, { data: [], error: null }]

  if (paymentsRes.error) throw paymentsRes.error
  if (todaySessionsRes.error) throw todaySessionsRes.error

  const payments = paymentsRes.data || []
  const todaySessions = todaySessionsRes.data || []

  const totalStudents = subscriptionState?.usage?.studentsCount
    ?? groups.reduce((sum, g) => sum + (g.group_members?.[0]?.count || 0), 0)

  const periodPayments = payments.filter((p) => p.period_month === targetMonth && p.period_year === targetYear)
  const earnedRevenue = periodPayments.filter((p) => p.status === 'paid').reduce((sum, p) => sum + (p.amount || 0), 0)
  const unpaidDebt = periodPayments.filter((p) => p.status === 'unpaid' || p.status === 'partial').reduce((sum, p) => sum + (p.amount || 0), 0)
  const totalExpected = earnedRevenue + unpaidDebt

  return {
    ok: true,
    center: centerRes.data || null,
    subscription: sanitizeSubscriptionState(subscriptionState),
    totalGroups: groups.length,
    totalTeachers: teachers.length,
    totalRooms: rooms.length,
    totalStudents,
    earnedRevenue,
    unpaidDebt,
    totalExpected,
    todaySessions,
    rooms,
  }
}

export async function handleAdminTeachers(telegramUser, _body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow

  requireService()
  const user = await getUser(telegramUser)
  requireAdmin(user)
  const centerId = user.center_id

  const { data: teachers, error } = await supabaseClient
    .from('users')
    .select(`
      id, telegram_id, first_name, last_name, username, photo_url,
      salary_type, salary_rate, created_at,
      groups:groups(id, name, subject, center_id, group_members(count))
    `)
    .eq('center_id', centerId)
    .eq('role', 'teacher')
    .order('created_at', { ascending: false })

  if (error) throw error

  const enriched = (teachers || []).map((t) => {
    const groupsList = (t.groups || []).filter((g) => g.center_id === centerId)
    const totalStudents = groupsList.reduce((sum, g) => sum + (g.group_members?.[0]?.count || 0), 0)
    return {
      id: t.id,
      telegram_id: t.telegram_id,
      name: `${t.first_name || ''} ${t.last_name || ''}`.trim() || t.username || "O'qituvchi",
      username: t.username,
      photo_url: t.photo_url,
      salary_type: t.salary_type || 'fixed',
      salary_rate: t.salary_rate || 0,
      groupsCount: groupsList.length,
      studentsCount: totalStudents,
      groups: groupsList,
    }
  })

  return { ok: true, teachers: enriched }
}

export async function handleAdminUpdateTeacher(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  requireAdmin(user)
  const centerId = user.center_id

  const { teacherId, salary_type, salary_rate } = body
  if (!teacherId) throw new Error('teacherId is required')

  const { data: existingTeacher, error: existingError } = await supabase
    .from('users')
    .select('id, salary_type, salary_rate')
    .eq('id', teacherId)
    .eq('center_id', centerId)
    .eq('role', 'teacher')
    .maybeSingle()

  if (existingError) throw existingError
  if (!existingTeacher) {
    const err = new Error('Teacher not found in your center')
    err.status = 404
    throw err
  }

  const effectiveType = salary_type !== undefined ? salary_type : (existingTeacher.salary_type || 'fixed')
  const effectiveRate = salary_rate !== undefined ? Number(salary_rate) : (Number(existingTeacher.salary_rate) || 0)
  if (effectiveType === 'percent' && effectiveRate > 100) {
    const err = new Error('salary_rate must be <= 100 when salary_type is percent')
    err.status = 400
    err.code = 'VALIDATION_ERROR'
    throw err
  }

  const payload = {}
  if (salary_type !== undefined) payload.salary_type = salary_type
  if (salary_rate !== undefined) payload.salary_rate = Number(salary_rate)

  const { data, error } = await supabase
    .from('users')
    .update(payload)
    .eq('id', teacherId)
    .eq('center_id', centerId)
    .eq('role', 'teacher')
    .select('id, first_name, last_name, salary_type, salary_rate')
    .single()

  if (error) throw error
  return { ok: true, teacher: data }
}

export async function handleAdminCreateTeacherInvite(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  requireAdmin(user)
  const centerId = user.center_id

  await assertCanAddTeacher(centerId)

  const token = randomBytes(24).toString('base64url')
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString()

  const { error } = await supabase
    .from('teacher_invites')
    .insert({
      center_id: centerId,
      token,
      salary_type: body.salary_type || 'fixed',
      salary_rate: Number(body.salary_rate) || 0,
      expires_at: expiresAt,
    })

  if (error) throw error

  const botUsername = (config.BOT_USERNAME || 'tutorspace_app_bot').replace(/^@/, '')
  const inviteLink = `https://t.me/${botUsername}?start=join_teacher_${token}`

  return { ok: true, token, inviteLink, expiresAt }
}

export async function handleAdminRooms(telegramUser) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  requireAdmin(user)
  const centerId = user.center_id

  const { data: rooms, error } = await supabase
    .from('rooms')
    .select('id, name, capacity, color, created_at, groups(id, name, subject, center_id)')
    .eq('center_id', centerId)
    .order('name')

  if (error) throw error

  const scopedRooms = (rooms || []).map((r) => ({
    ...r,
    groups: (r.groups || []).filter((g) => g.center_id === centerId),
  }))

  return { ok: true, rooms: scopedRooms }
}

export async function handleAdminCreateRoom(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  requireAdmin(user)
  const centerId = user.center_id

  await assertSubscriptionActive(centerId)

  if (!body.name || !body.name.trim()) throw new Error('Room name is required')

  const { data, error } = await supabase
    .from('rooms')
    .insert({
      center_id: centerId,
      name: body.name.trim(),
      capacity: Number(body.capacity) || 15,
      color: body.color || 'blue',
    })
    .select()
    .single()

  if (error) throw error
  return { ok: true, room: data }
}

export async function handleAdminDeleteRoom(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  requireAdmin(user)
  const centerId = user.center_id

  if (!body.roomId) throw new Error('roomId is required')

  const { error } = await supabase
    .from('rooms')
    .delete()
    .eq('id', body.roomId)
    .eq('center_id', centerId)

  if (error) throw error
  return { ok: true }
}

export async function handleAdminPayroll(telegramUser, body = {}) {
  requireServiceSupabase()
  await autoCompleteExpiredSessions(supabase)
  const user = await requireUserRow(telegramUser)
  requireAdmin(user)
  const centerId = user.center_id

  const now = new Date()
  const targetYear = Number(body.year) || now.getFullYear()
  const targetMonth = Number(body.month) || (now.getMonth() + 1)

  const { data: teachers, error: teachersError } = await supabase
    .from('users')
    .select('id, first_name, last_name, username, photo_url, salary_type, salary_rate')
    .eq('center_id', centerId)
    .eq('role', 'teacher')

  if (teachersError) throw teachersError

  const { data: payouts } = await supabase
    .from('salary_payouts')
    .select('*')
    .eq('center_id', centerId)
    .eq('period_month', targetMonth)
    .eq('period_year', targetYear)

  const payoutMap = new Map((payouts || []).map((p) => [p.teacher_id, p]))
  const report = []

  for (const teacher of teachers || []) {
    const {
      salaryType,
      salaryRate,
      lessonsCount,
      totalRevenue,
      calculatedAmount,
    } = await calculateTeacherMonthlySalary(supabase, {
      teacher,
      year: targetYear,
      month: targetMonth,
      centerId,
    })

    const existingPayout = payoutMap.get(teacher.id)

    report.push({
      teacherId: teacher.id,
      name: `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim() || teacher.username || "O'qituvchi",
      username: teacher.username,
      salary_type: salaryType,
      salary_rate: salaryRate,
      lessonsCount,
      totalRevenue,
      calculatedAmount,
      status: existingPayout?.status || 'pending',
      paidAt: existingPayout?.paid_at || null,
      payoutId: existingPayout?.id || null,
    })
  }

  return { ok: true, month: targetMonth, year: targetYear, payroll: report }
}

export async function handleAdminMarkSalaryPaid(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const autoComplete = deps.autoCompleteExpiredSessions || autoCompleteExpiredSessions

  requireService()
  await autoComplete(supabaseClient)
  const user = await getUser(telegramUser)
  requireAdmin(user)
  const centerId = user.center_id

  const { teacherId, month, year, status = 'paid' } = body
  if (!teacherId || !month || !year) throw new Error('teacherId, month, and year are required')

  const { data: teacher, error: teacherError } = await supabaseClient
    .from('users')
    .select('id, salary_type, salary_rate')
    .eq('id', teacherId)
    .eq('center_id', centerId)
    .eq('role', 'teacher')
    .maybeSingle()

  if (teacherError) throw teacherError
  if (!teacher) {
    const err = new Error('Teacher not found in your center')
    err.status = 404
    throw err
  }

  const targetMonth = Number(month)
  const targetYear = Number(year)
  const { lessonsCount, totalRevenue, calculatedAmount } = await calculateTeacherMonthlySalary(supabaseClient, {
    teacher,
    year: targetYear,
    month: targetMonth,
    centerId,
  })

  const { data, error } = await supabaseClient
    .from('salary_payouts')
    .upsert(
      {
        center_id: centerId,
        teacher_id: teacherId,
        period_month: targetMonth,
        period_year: targetYear,
        lessons_count: lessonsCount,
        total_revenue: totalRevenue,
        amount: calculatedAmount,
        status,
        paid_at: status === 'paid' ? new Date().toISOString() : null,
      },
      { onConflict: 'teacher_id,period_month,period_year' }
    )
    .select()
    .single()

  if (error) throw error
  return { ok: true, payout: data, calculatedAmount, lessonsCount, totalRevenue }
}
