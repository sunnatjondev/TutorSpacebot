import { supabase, requireServiceSupabase, requireUserRow, requireAdmin } from '../db.js'
import { randomBytes } from 'node:crypto'
import { autoCompleteExpiredSessions } from './sessionService.js'
import { calculateTeacherMonthlySalary } from '../lib/salary.js'
import { getZonedDayBounds, getZonedPeriod } from '../lib/time.js'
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

  const period = getZonedPeriod()
  const targetYear = Number(body.year) || period.year
  const targetMonth = Number(body.month) || period.month

  const { startIso: todayStartIso, endExclusiveIso: todayEndIso } = getZonedDayBounds()

  const [
    centerRes,
    groupsRes,
    teachersRes,
    roomsRes,
    subscriptionState,
  ] = await Promise.all([
    supabaseClient.from('centers').select('id, name, owner_id').eq('id', centerId).maybeSingle(),
    supabaseClient.from('groups').select('id, name, subject, teacher_id, room_id, group_members(count)').eq('center_id', centerId),
    supabaseClient.from('users').select('id, first_name, last_name, username, photo_url, salary_type, salary_rate').eq('center_id', centerId).eq('role', 'teacher').is('deactivated_at', null),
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
          .select('amount, paid_amount, status, period_month, period_year, teacher_id, group_id')
          .in('group_id', groupIds)
          .eq('period_month', targetMonth)
          .eq('period_year', targetYear),
        supabaseClient
          .from('sessions')
          .select('id, scheduled_at, duration_min, status, group:groups(id, name, subject, room_id, teacher:users!groups_teacher_id_fkey(first_name, last_name))')
          .in('group_id', groupIds)
          .gte('scheduled_at', todayStartIso)
          .lt('scheduled_at', todayEndIso)
          .neq('status', 'cancelled')
          .order('scheduled_at'),
      ])
    : [{ data: [], error: null }, { data: [], error: null }]

  if (paymentsRes.error) throw paymentsRes.error
  if (todaySessionsRes.error) throw todaySessionsRes.error

  const periodPayments = paymentsRes.data || []
  const todaySessions = todaySessionsRes.data || []

  const totalStudents = subscriptionState?.usage?.studentsCount
    ?? groups.reduce((sum, g) => sum + (g.group_members?.[0]?.count || 0), 0)

  const earnedRevenue = periodPayments.reduce((sum, p) => {
    if (p.status === 'paid') return sum + (Number(p.amount) || 0)
    if (p.status === 'partial') return sum + Math.min(Math.max(Number(p.paid_amount) || 0, 0), Number(p.amount) || 0)
    return sum
  }, 0)
  const unpaidDebt = periodPayments.reduce((sum, p) => {
    if (p.status === 'unpaid') return sum + (Number(p.amount) || 0)
    if (p.status === 'partial') {
      const amount = Number(p.amount) || 0
      const paid = Math.min(Math.max(Number(p.paid_amount) || 0, 0), amount)
      return sum + Math.max(amount - paid, 0)
    }
    return sum
  }, 0)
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
    .is('deactivated_at', null)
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

export async function handleAdminUpdateTeacher(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow

  requireService()
  const user = await getUser(telegramUser)
  requireAdmin(user)
  const centerId = user.center_id

  const { teacherId, salary_type, salary_rate } = body
  if (!teacherId) {
    const err = new Error('teacherId is required')
    err.status = 400
    throw err
  }

  const { data: existingTeacher, error: existingError } = await supabaseClient
    .from('users')
    .select('id, salary_type, salary_rate')
    .eq('id', teacherId)
    .eq('center_id', centerId)
    .eq('role', 'teacher')
    .is('deactivated_at', null)
    .maybeSingle()

  if (existingError) throw existingError
  if (!existingTeacher) {
    const err = new Error('Teacher not found in your center')
    err.status = 404
    throw err
  }

  const nextType = salary_type !== undefined ? salary_type : (existingTeacher.salary_type || 'fixed')
  if (!['fixed', 'percent'].includes(nextType)) {
    const err = new Error('salary_type must be fixed or percent')
    err.status = 400
    throw err
  }

  const nextRate = salary_rate !== undefined ? Number(salary_rate) : (Number(existingTeacher.salary_rate) || 0)
  if (!Number.isFinite(nextRate) || nextRate < 0) {
    const err = new Error('salary_rate must be a non-negative finite number')
    err.status = 400
    throw err
  }
  if (nextType === 'percent' && nextRate > 100) {
    const err = new Error('salary_rate must be <= 100 when salary_type is percent')
    err.status = 400
    throw err
  }

  const updatePayload = {}
  if (salary_type !== undefined) updatePayload.salary_type = nextType
  if (salary_rate !== undefined) updatePayload.salary_rate = nextRate
  if (Object.keys(updatePayload).length === 0) {
    return { ok: true, teacher: existingTeacher }
  }

  const { data, error } = await supabaseClient
    .from('users')
    .update(updatePayload)
    .eq('id', teacherId)
    .eq('center_id', centerId)
    .eq('role', 'teacher')
    .select('id, salary_type, salary_rate')
    .single()

  if (error) throw error
  return { ok: true, teacher: data }
}

export async function handleAdminCreateTeacherInvite(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow

  requireService()
  const user = await getUser(telegramUser)
  requireAdmin(user)
  const centerId = user.center_id

  await assertCanAddTeacher(centerId, deps)

  const salaryType = body.salary_type || 'fixed'
  if (!['fixed', 'percent'].includes(salaryType)) {
    const err = new Error('salary_type must be fixed or percent')
    err.status = 400
    throw err
  }
  const salaryRate = Number(body.salary_rate ?? 0)
  if (!Number.isFinite(salaryRate) || salaryRate < 0) {
    const err = new Error('salary_rate must be >= 0')
    err.status = 400
    throw err
  }
  if (salaryType === 'percent' && salaryRate > 100) {
    const err = new Error('salary_rate must be <= 100 when salary_type is percent')
    err.status = 400
    throw err
  }

  const token = randomBytes(24).toString('base64url')
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

  const { error } = await supabaseClient
    .from('teacher_invites')
    .insert({
      center_id: centerId,
      token,
      salary_type: salaryType,
      salary_rate: salaryRate,
      expires_at: expiresAt,
    })

  if (error) throw error

  const { config } = await import('../config.js')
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

  if (!body.name || !body.name.trim()) {
    const err = new Error('Room name is required')
    err.status = 400
    throw err
  }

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

  if (!body.roomId) {
    const err = new Error('roomId is required')
    err.status = 400
    throw err
  }

  const { error } = await supabase
    .from('rooms')
    .delete()
    .eq('id', body.roomId)
    .eq('center_id', centerId)

  if (error) throw error
  return { ok: true }
}

export async function handleAdminPayroll(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const autoComplete = deps.autoCompleteExpiredSessions || autoCompleteExpiredSessions

  requireService()
  await autoComplete(supabaseClient)
  const user = await getUser(telegramUser)
  requireAdmin(user)
  const centerId = user.center_id

  const period = getZonedPeriod()
  const targetYear = Number(body.year) || period.year
  const targetMonth = Number(body.month) || period.month

  const { data: teachers, error: teachersError } = await supabaseClient
    .from('users')
    .select('id, first_name, last_name, username, photo_url, salary_type, salary_rate')
    .eq('center_id', centerId)
    .eq('role', 'teacher')
    .is('deactivated_at', null)

  if (teachersError) throw teachersError

  const { data: payouts, error: payoutsError } = await supabaseClient
    .from('salary_payouts')
    .select('*')
    .eq('center_id', centerId)
    .eq('period_month', targetMonth)
    .eq('period_year', targetYear)

  if (payoutsError) throw payoutsError

  const payoutMap = new Map((payouts || []).map((p) => [p.teacher_id, p]))
  const report = []

  for (const teacher of teachers || []) {
    const existingPayout = payoutMap.get(teacher.id)
    if (existingPayout?.status === 'paid') {
      // Preserve immutable paid snapshot instead of recalculating from mutable current state.
      report.push({
        teacherId: teacher.id,
        name: `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim() || teacher.username || "O'qituvchi",
        username: teacher.username,
        salary_type: teacher.salary_type || 'fixed',
        salary_rate: Number(teacher.salary_rate) || 0,
        lessonsCount: Number(existingPayout.lessons_count) || 0,
        totalRevenue: Number(existingPayout.total_revenue) || 0,
        calculatedAmount: Number(existingPayout.amount) || 0,
        status: 'paid',
        paidAt: existingPayout.paid_at || null,
        payoutId: existingPayout.id || null,
      })
      continue
    }

    const {
      salaryType,
      salaryRate,
      lessonsCount,
      totalRevenue,
      calculatedAmount,
    } = await calculateTeacherMonthlySalary(supabaseClient, {
      teacher,
      year: targetYear,
      month: targetMonth,
      centerId,
    })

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
  if (!teacherId || !month || !year) {
    const err = new Error('teacherId, month, and year are required')
    err.status = 400
    throw err
  }
  if (!['pending', 'paid'].includes(status)) {
    const err = new Error('status must be pending or paid')
    err.status = 400
    throw err
  }

  const targetMonth = Number(month)
  const targetYear = Number(year)
  if (!Number.isInteger(targetMonth) || targetMonth < 1 || targetMonth > 12) {
    const err = new Error('month must be between 1 and 12')
    err.status = 400
    throw err
  }
  if (!Number.isInteger(targetYear) || targetYear < 2020 || targetYear > 2100) {
    const err = new Error('year must be between 2020 and 2100')
    err.status = 400
    throw err
  }

  const { data: teacher, error: teacherError } = await supabaseClient
    .from('users')
    .select('id, salary_type, salary_rate')
    .eq('id', teacherId)
    .eq('center_id', centerId)
    .eq('role', 'teacher')
    .is('deactivated_at', null)
    .maybeSingle()

  if (teacherError) throw teacherError
  if (!teacher) {
    const err = new Error('Teacher not found in your center')
    err.status = 404
    throw err
  }

  // Never overwrite an already-paid snapshot for this center/teacher/period.
  const { data: existingPayout, error: existingErr } = await supabaseClient
    .from('salary_payouts')
    .select('*')
    .eq('center_id', centerId)
    .eq('teacher_id', teacherId)
    .eq('period_month', targetMonth)
    .eq('period_year', targetYear)
    .maybeSingle()

  if (existingErr) throw existingErr
  if (existingPayout?.status === 'paid') {
    return {
      ok: true,
      alreadyPaid: true,
      payout: existingPayout,
      calculatedAmount: Number(existingPayout.amount) || 0,
      lessonsCount: Number(existingPayout.lessons_count) || 0,
      totalRevenue: Number(existingPayout.total_revenue) || 0,
    }
  }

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
      { onConflict: 'center_id,teacher_id,period_month,period_year' }
    )
    .select()
    .single()

  if (error) throw error
  return { ok: true, alreadyPaid: false, payout: data, calculatedAmount, lessonsCount, totalRevenue }
}
