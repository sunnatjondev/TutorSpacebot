import { supabase, requireServiceSupabase, requireUserRow, requireAdmin } from '../db.js'
import { randomBytes } from 'node:crypto'
import { config } from '../config.js'
import { autoCompleteExpiredSessions } from './sessionService.js'

export async function handleAdminDashboard(telegramUser, body = {}) {
  requireServiceSupabase()
  await autoCompleteExpiredSessions(supabase)
  const user = await requireUserRow(telegramUser)
  requireAdmin(user)

  const now = new Date()
  const targetYear = Number(body.year) || now.getFullYear()
  const targetMonth = Number(body.month) || (now.getMonth() + 1)

  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const todayEnd = new Date(todayStart)
  todayEnd.setDate(todayEnd.getDate() + 1)

  const [
    groupsRes,
    teachersRes,
    roomsRes,
    paymentsRes,
    todaySessionsRes,
  ] = await Promise.all([
    supabase.from('groups').select('id, name, subject, teacher_id, room_id, group_members(count)'),
    supabase.from('users').select('id, first_name, last_name, username, photo_url, salary_type, salary_rate').eq('role', 'teacher'),
    supabase.from('rooms').select('id, name, capacity, color'),
    supabase.from('payments').select('amount, status, period_month, period_year, teacher_id, group_id'),
    supabase.from('sessions')
      .select('id, scheduled_at, duration_min, status, group:groups(id, name, subject, room_id, teacher:users!groups_teacher_id_fkey(first_name, last_name))')
      .gte('scheduled_at', todayStart.toISOString())
      .lt('scheduled_at', todayEnd.toISOString())
      .neq('status', 'cancelled')
      .order('scheduled_at'),
  ])

  if (groupsRes.error) throw groupsRes.error
  if (teachersRes.error) throw teachersRes.error
  if (roomsRes.error) throw roomsRes.error
  if (paymentsRes.error) throw paymentsRes.error
  if (todaySessionsRes.error) throw todaySessionsRes.error

  const groups = groupsRes.data || []
  const teachers = teachersRes.data || []
  const rooms = roomsRes.data || []
  const payments = paymentsRes.data || []
  const todaySessions = todaySessionsRes.data || []

  const totalStudents = groups.reduce((sum, g) => sum + (g.group_members?.[0]?.count || 0), 0)

  // Financial calculations for target period
  const periodPayments = payments.filter(p => p.period_month === targetMonth && p.period_year === targetYear)
  const earnedRevenue = periodPayments.filter(p => p.status === 'paid').reduce((sum, p) => sum + (p.amount || 0), 0)
  const unpaidDebt = periodPayments.filter(p => p.status === 'unpaid' || p.status === 'partial').reduce((sum, p) => sum + (p.amount || 0), 0)
  const totalExpected = earnedRevenue + unpaidDebt

  return {
    ok: true,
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

export async function handleAdminTeachers(telegramUser) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  requireAdmin(user)

  const { data: teachers, error } = await supabase
    .from('users')
    .select(`
      id, telegram_id, first_name, last_name, username, photo_url,
      salary_type, salary_rate, created_at,
      groups:groups(id, name, subject, group_members(count))
    `)
    .eq('role', 'teacher')
    .order('created_at', { ascending: false })

  if (error) throw error

  const enriched = (teachers || []).map((t) => {
    const groupsList = t.groups || []
    const totalStudents = groupsList.reduce((sum, g) => sum + (g.group_members?.[0]?.count || 0), 0)
    return {
      id: t.id,
      telegram_id: t.telegram_id,
      name: `${t.first_name || ''} ${t.last_name || ''}`.trim() || t.username || 'O\'qituvchi',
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

  const { teacherId, salary_type, salary_rate } = body
  if (!teacherId) throw new Error('teacherId is required')

  const payload = {}
  if (salary_type !== undefined) payload.salary_type = salary_type
  if (salary_rate !== undefined) payload.salary_rate = Number(salary_rate)

  const { data, error } = await supabase
    .from('users')
    .update(payload)
    .eq('id', teacherId)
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

  const token = randomBytes(24).toString('base64url')
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString() // 7 days

  const { data, error } = await supabase
    .from('teacher_invites')
    .insert({
      token,
      salary_type: body.salary_type || 'fixed',
      salary_rate: Number(body.salary_rate) || 0,
      expires_at: expiresAt,
    })
    .select()
    .single()

  if (error) throw error

  const botUsername = (config.BOT_USERNAME || 'tutorspace_app_bot').replace(/^@/, '')
  const inviteLink = `https://t.me/${botUsername}?start=join_teacher_${token}`

  return { ok: true, token, inviteLink, expiresAt }
}

export async function handleAdminRooms(telegramUser) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  requireAdmin(user)

  const { data: rooms, error } = await supabase
    .from('rooms')
    .select('id, name, capacity, color, created_at, groups(id, name, subject)')
    .order('name')

  if (error) throw error
  return { ok: true, rooms: rooms || [] }
}

export async function handleAdminCreateRoom(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  requireAdmin(user)

  if (!body.name || !body.name.trim()) throw new Error('Room name is required')

  const { data, error } = await supabase
    .from('rooms')
    .insert({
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

  if (!body.roomId) throw new Error('roomId is required')

  const { error } = await supabase
    .from('rooms')
    .delete()
    .eq('id', body.roomId)

  if (error) throw error
  return { ok: true }
}

export async function handleAdminPayroll(telegramUser, body = {}) {
  requireServiceSupabase()
  await autoCompleteExpiredSessions(supabase)
  const user = await requireUserRow(telegramUser)
  requireAdmin(user)

  const now = new Date()
  const targetYear = Number(body.year) || now.getFullYear()
  const targetMonth = Number(body.month) || (now.getMonth() + 1)

  const monthStart = new Date(targetYear, targetMonth - 1, 1).toISOString()
  const monthEnd = new Date(targetYear, targetMonth, 0, 23, 59, 59, 999).toISOString()

  // Fetch teachers
  const { data: teachers, error: teachersError } = await supabase
    .from('users')
    .select('id, first_name, last_name, username, photo_url, salary_type, salary_rate')
    .eq('role', 'teacher')

  if (teachersError) throw teachersError

  // Fetch payouts records for this period
  const { data: payouts } = await supabase
    .from('salary_payouts')
    .select('*')
    .eq('period_month', targetMonth)
    .eq('period_year', targetYear)

  const payoutMap = new Map((payouts || []).map(p => [p.teacher_id, p]))

  // Calculate salary for each teacher
  const report = []

  for (const teacher of teachers || []) {
    const { data: groups } = await supabase
      .from('groups')
      .select('id')
      .eq('teacher_id', teacher.id)

    const groupIds = (groups || []).map(g => g.id)

    let lessonsCount = 0
    let totalRevenue = 0

    if (groupIds.length > 0) {
      // Completed sessions
      const { count } = await supabase
        .from('sessions')
        .select('id', { count: 'exact', head: true })
        .in('group_id', groupIds)
        .eq('status', 'done')
        .gte('scheduled_at', monthStart)
        .lte('scheduled_at', monthEnd)

      lessonsCount = count || 0

      // Collected payments
      const { data: payments } = await supabase
        .from('payments')
        .select('amount')
        .in('group_id', groupIds)
        .eq('status', 'paid')
        .eq('period_month', targetMonth)
        .eq('period_year', targetYear)

      totalRevenue = (payments || []).reduce((sum, p) => sum + (p.amount || 0), 0)
    }

    const rate = teacher.salary_rate || 0
    const type = teacher.salary_type || 'fixed'
    let calculatedAmount = 0

    if (type === 'percent') {
      calculatedAmount = Math.round(totalRevenue * (rate / 100))
    } else {
      calculatedAmount = lessonsCount * rate
    }

    const existingPayout = payoutMap.get(teacher.id)

    report.push({
      teacherId: teacher.id,
      name: `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim() || teacher.username || 'O\'qituvchi',
      username: teacher.username,
      salary_type: type,
      salary_rate: rate,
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

export async function handleAdminMarkSalaryPaid(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  requireAdmin(user)

  const { teacherId, month, year, amount, status = 'paid' } = body
  if (!teacherId || !month || !year) throw new Error('teacherId, month, and year are required')

  const { data, error } = await supabase
    .from('salary_payouts')
    .upsert(
      {
        teacher_id: teacherId,
        period_month: Number(month),
        period_year: Number(year),
        amount: Number(amount) || 0,
        status,
        paid_at: status === 'paid' ? new Date().toISOString() : null,
      },
      { onConflict: 'teacher_id,period_month,period_year' }
    )
    .select()
    .single()

  if (error) throw error
  return { ok: true, payout: data }
}
