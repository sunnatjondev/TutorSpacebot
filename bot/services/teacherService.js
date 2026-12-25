import { supabase, requireServiceSupabase, requireUserRow, requireCenterId } from '../db.js'
import { checkTeacherSubscription } from './authService.js'
import { getCurrentPeriod } from '../helpers.js'
import { getBot } from '../bot.js'
import { autoCompleteExpiredSessions } from './sessionService.js'
import { calculateTeacherMonthlySalary } from '../lib/salary.js'

export async function handleTeacherDashboard(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const autoComplete = deps.autoCompleteExpiredSessions || autoCompleteExpiredSessions
  const getSubscription = deps.checkTeacherSubscription || checkTeacherSubscription

  requireService()
  await autoComplete(supabaseClient)
  const user = await getUser(telegramUser)

  const subscription = user.center_id ? await getSubscription(user.center_id) : null

  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const todayEnd = new Date(todayStart)
  todayEnd.setDate(todayEnd.getDate() + 1)

  const [groupsRes, unpaidRes] = await Promise.all([
    supabaseClient
      .from('groups')
      .select('id, group_members(count)')
      .eq('teacher_id', user.id),
    supabaseClient
      .from('payments')
      .select('amount, status, student:users!payments_student_id_fkey(first_name, last_name, username)')
      .eq('teacher_id', user.id)
      .in('status', ['unpaid', 'partial']),
  ])

  if (groupsRes.error) throw groupsRes.error
  if (unpaidRes.error) throw unpaidRes.error

  const groups = groupsRes.data || []
  const groupIds = groups.map((g) => g.id)
  const totalStudents = groups.reduce((sum, g) => sum + (g.group_members?.[0]?.count || 0), 0)

  const sessionsRes = groupIds.length
    ? await supabaseClient
        .from('sessions')
        .select('id, scheduled_at, status, group:groups(id, name, subject)')
        .in('group_id', groupIds)
        .gte('scheduled_at', todayStart.toISOString())
        .lt('scheduled_at', todayEnd.toISOString())
        .order('scheduled_at')
    : { data: [], error: null }

  if (sessionsRes.error) throw sessionsRes.error

  const todaySessions = sessionsRes.data || []
  const unpaidAmount = unpaidRes.data.reduce((sum, p) => sum + (p.amount || 0), 0)

  // Monthly stats with target month and year filters
  const targetYear = Number(body.year) || todayStart.getFullYear()
  const targetMonth = Number(body.month) || (todayStart.getMonth() + 1) // 1-indexed

  const monthStart = new Date(targetYear, targetMonth - 1, 1)
  const monthEnd = new Date(targetYear, targetMonth, 0, 23, 59, 59)
  const now = new Date()
  const attendanceEnd = now < monthEnd ? now : monthEnd

  const attendanceRes = groupIds.length
    ? await supabaseClient
        .from('sessions')
        .select(`
          group_id, 
          id, 
          attendance(
            present, 
            student_id, 
            student:users(first_name, last_name, username)
          )
        `)
        .in('group_id', groupIds)
        .gte('scheduled_at', monthStart.toISOString())
        .lte('scheduled_at', attendanceEnd.toISOString())
        .neq('status', 'cancelled')
    : { data: [], error: null }

  const overdueRes = groupIds.length
    ? await supabaseClient
        .from('sessions')
        .select('id, scheduled_at, status, group_id, groups(name)')
        .in('group_id', groupIds)
        .eq('status', 'upcoming')
        .lt('scheduled_at', todayStart.toISOString())
        .order('scheduled_at', { ascending: false })
    : { data: [], error: null }

  const homeworkRes = groupIds.length
    ? await supabaseClient
        .from('homework')
        .select('id, title, description, due_at, group_id, group:groups(name)')
        .in('group_id', groupIds)
        .gte('due_at', now.toISOString())
        .order('due_at', { ascending: true })
        .limit(3)
    : { data: [], error: null }

  let totalAttendanceRecords = 0
  let totalPresent = 0
  const groupStats = {}

  if (attendanceRes.data) {
    attendanceRes.data.forEach(session => {
      const records = session.attendance || []
      const gid = session.group_id
      if (!groupStats[gid]) {
        groupStats[gid] = { 
          total: 0, 
          present: 0,
          studentMap: {}
        }
      }
      
      const sessionTotal = records.length
      const sessionPresent = records.filter(a => a.present).length
      
      groupStats[gid].total += sessionTotal
      groupStats[gid].present += sessionPresent

      records.forEach(r => {
        if (!r.student) return
        const sid = r.student_id
        if (!groupStats[gid].studentMap[sid]) {
          const sname = `${r.student.first_name || ''} ${r.student.last_name || ''}`.trim() || r.student.username || 'Ism yo\'q'
          groupStats[gid].studentMap[sid] = {
            name: sname,
            presentCount: 0,
            totalCount: 0
          }
        }
        groupStats[gid].studentMap[sid].totalCount++
        if (r.present) {
          groupStats[gid].studentMap[sid].presentCount++
        }
      })
      
      totalAttendanceRecords += sessionTotal
      totalPresent += sessionPresent
    })
  }

  const attendancePercent = totalAttendanceRecords > 0 ? Math.round((totalPresent / totalAttendanceRecords) * 100) : 0
  const groupAttendance = Object.keys(groupStats).map(gid => {
    const studentsArr = Object.keys(groupStats[gid].studentMap).map(sid => {
      const s = groupStats[gid].studentMap[sid]
      return {
        studentId: sid,
        name: s.name,
        presentCount: s.presentCount,
        totalCount: s.totalCount,
        percent: s.totalCount > 0 ? Math.round((s.presentCount / s.totalCount) * 100) : 0
      }
    }).sort((a, b) => a.percent - b.percent)

    return {
      groupId: gid,
      percent: groupStats[gid].total > 0 ? Math.round((groupStats[gid].present / groupStats[gid].total) * 100) : 0,
      present: groupStats[gid].present,
      total: groupStats[gid].total,
      students: studentsArr
    }
  })

  return {
    ok: true,
    totalGroups: groups.length,
    totalStudents,
    unpaidCount: unpaidRes.data.length,
    unpaidAmount,
    todaySessions,
    unpaidStudents: unpaidRes.data,
    subscription,
    attendancePercent,
    attendancePresent: totalPresent,
    attendanceTotalRecords: totalAttendanceRecords,
    groupAttendance,
    overdueSessions: overdueRes.data || [],
    upcomingHomeworks: homeworkRes.data || []
  }
}

export async function handleTeacherGroups(telegramUser) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const isAdmin = user.role === 'admin'
  const centerId = isAdmin ? requireCenterId(user) : null

  let groupsQuery = supabase
    .from('groups')
    .select('id, center_id, name, subject, color, price_per_month, created_at, group_members(count), sessions(id, scheduled_at, status, attendance(present))')
    .order('created_at', { ascending: false })

  if (isAdmin) {
    groupsQuery = groupsQuery.eq('center_id', centerId)
  } else {
    groupsQuery = groupsQuery.eq('teacher_id', user.id)
  }

  const { data: groups, error: groupsError } = await groupsQuery
  if (groupsError) throw groupsError
  if (!groups?.length) return { ok: true, groups: [] }

  const groupIdList = groups.map((g) => g.id)
  const { data: paymentsData, error: paymentsError } = await supabase
    .from('payments')
    .select('group_id, student_id, status, period_month, period_year')
    .in('group_id', groupIdList)

  if (paymentsError) throw paymentsError

  const { month, year } = getCurrentPeriod()
  const payments = paymentsData || []

  const enriched = groups.map((group) => {
    const totalStudents = group.group_members?.[0]?.count || 0
    
    // Calculate attendance percent
    let totalAttendance = 0
    let presentAttendance = 0
    group.sessions?.forEach((session) => {
      if (session.status === 'cancelled') return
      const records = session.attendance || []
      totalAttendance += records.length
      presentAttendance += records.filter((r) => r.present).length
    })
    const attendancePercent = totalAttendance > 0 ? Math.round((presentAttendance / totalAttendance) * 100) : 0

    if (!totalStudents) return { ...group, paidPercent: 0, attendancePercent: 0 }

    const paidStudents = new Set(
      payments.filter((p) =>
        p.group_id === group.id &&
        p.status === 'paid' &&
        p.period_month === month &&
        p.period_year === year
      ).map((p) => p.student_id)
    )

    return { 
      ...group, 
      paidPercent: Math.round((paidStudents.size / totalStudents) * 100),
      attendancePercent 
    }
  })

  return { ok: true, groups: enriched }
}

export async function ensureTeacherMonthlyPayments(teacherId = null, centerId = null, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const { month, year } = getCurrentPeriod()
  let query = supabaseClient
    .from('groups')
    .select(`
      id, teacher_id, center_id, price_per_month,
      group_members (
        student_id
      )
    `)
    .not('price_per_month', 'is', null)

  if (teacherId) {
    query = query.eq('teacher_id', teacherId)
  } else if (centerId) {
    query = query.eq('center_id', centerId)
  } else {
    return 0
  }

  const { data: groups, error } = await query
  if (error) throw error
  if (!groups || groups.length === 0) return 0

  let createdCount = 0
  for (const group of groups) {
    const amount = group.price_per_month || 0
    if (amount <= 0) continue

    for (const member of group.group_members || []) {
      const studentId = member.student_id
      if (!studentId) continue

      const { data: existing, error: existingErr } = await supabaseClient
        .from('payments')
        .select('id')
        .eq('student_id', studentId)
        .eq('group_id', group.id)
        .eq('period_month', month)
        .eq('period_year', year)
        .maybeSingle()

      if (existingErr) throw existingErr
      if (!existing) {
        const { error: insertErr } = await supabaseClient.from('payments').insert({
          student_id: studentId,
          group_id: group.id,
          teacher_id: group.teacher_id,
          amount,
          period_month: month,
          period_year: year,
          status: 'unpaid',
        })
        if (insertErr && insertErr.code !== '23505') throw insertErr
        if (!insertErr) createdCount++
      }
    }
  }
  return createdCount
}

export async function handleTeacherGenerateMonthlyPayments(telegramUser, _body = {}, deps = {}) {
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  requireService()
  const user = await getUser(telegramUser)

  if (user.role !== 'teacher' && user.role !== 'admin') {
    const err = new Error('Forbidden: Teacher or admin access required')
    err.status = 403
    throw err
  }

  const isAdmin = user.role === 'admin'
  const centerId = isAdmin ? requireCenterId(user) : null
  const createdCount = await ensureTeacherMonthlyPayments(isAdmin ? null : user.id, centerId, deps)
  return { ok: true, createdCount }
}

export async function handleTeacherPayments(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow

  requireService()
  const user = await getUser(telegramUser)
  const isAdmin = user.role === 'admin'
  const centerId = isAdmin ? requireCenterId(user) : null
  const filter = body.filter || 'all'

  let query = supabaseClient
    .from('payments')
    .select(`
      id, student_id, teacher_id, group_id, amount, status, method,
      period_year, period_month, note, paid_at, created_at,
      student:users!payments_student_id_fkey(first_name, last_name, username),
      group:groups(name, subject)
    `)
    .order('created_at', { ascending: false })

  if (isAdmin) {
    const { data: centerGroups, error: groupsError } = await supabaseClient
      .from('groups')
      .select('id')
      .eq('center_id', centerId)
    if (groupsError) throw groupsError
    const groupIds = (centerGroups || []).map((g) => g.id)
    if (!groupIds.length) return { ok: true, payments: [] }
    query = query.in('group_id', groupIds)
  } else {
    query = query.eq('teacher_id', user.id)
  }
  if (filter === 'paid') query = query.eq('status', 'paid')
  if (filter === 'unpaid') query = query.eq('status', 'unpaid')

  const { data, error } = await query
  if (error) throw error
  return { ok: true, payments: data || [] }
}

export async function handleTeacherSchedule(telegramUser, body) {
  requireServiceSupabase()
  await autoCompleteExpiredSessions(supabase)
  const user = await requireUserRow(telegramUser)

  const { data: groups, error: groupsError } = await supabase
    .from('groups')
    .select('id')
    .eq('teacher_id', user.id)

  if (groupsError) throw groupsError

  const groupIds = (groups || []).map((g) => g.id)
  if (!groupIds.length) return { ok: true, sessions: [] }

  let query = supabase
    .from('sessions')
    .select('id, group_id, scheduled_at, duration_min, status, group:groups(name, subject, color, group_members(count))')
    .in('group_id', groupIds)
    .neq('status', 'cancelled')
    .order('scheduled_at')

  if (body.weekStart && !body.all) {
    const start = new Date(body.weekStart)
    start.setHours(0, 0, 0, 0)
    const end = new Date(start)
    end.setDate(end.getDate() + 7)
    end.setHours(23, 59, 59, 999)
    query = query.gte('scheduled_at', start.toISOString()).lte('scheduled_at', end.toISOString())
  }

  const { data, error } = await query

  if (error) throw error
  return { ok: true, sessions: data || [] }
}

export async function handleTeacherRemindDebtors(telegramUser, body = {}) {
  requireServiceSupabase()
  const teacher = await requireUserRow(telegramUser)

  let query = supabase
    .from('payments')
    .select(`
      id, amount, student:users!payments_student_id_fkey(id, telegram_id, first_name, last_name, username, language),
      group:groups(name)
    `)
    .eq('status', 'unpaid')

  if (teacher.role === 'admin') {
    const centerId = requireCenterId(teacher)
    const { data: centerGroups, error: groupsError } = await supabase
      .from('groups')
      .select('id')
      .eq('center_id', centerId)
    if (groupsError) throw groupsError
    const groupIds = (centerGroups || []).map((g) => g.id)
    if (!groupIds.length) return { ok: true, sentCount: 0, failedCount: 0, failedStudents: [] }
    query = query.in('group_id', groupIds)
  } else {
    query = query.eq('teacher_id', teacher.id)
  }

  if (body?.month && body?.year) {
    query = query.eq('period_month', Number(body.month)).eq('period_year', Number(body.year))
  }

  const { data: payments, error } = await query

  if (error) throw error
  if (!payments || !payments.length) return { ok: true, sentCount: 0, failedCount: 0, failedStudents: [] }

  const teacherName = `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim() || 'O\'qituvchi'
  let sentCount = 0
  const failedStudents = []

  const bot = getBot()

  for (const payment of payments) {
    const student = payment.student
    if (!student) continue

    const studentName = [student.first_name, student.last_name].filter(Boolean).join(' ') || 'Talaba'
    const groupName = payment.group?.name || 'Guruh'
    const amountStr = (payment.amount || 0).toLocaleString('ru-RU')

    const lang = student.language || 'uz'
    const text = lang === 'ru'
      ? `🔔 *Напоминание об оплате*\n\nЗдравствуйте, *${studentName}*.\nУ вас есть неоплаченный счет за обучение в группе *${groupName}* (Преподаватель: *${teacherName}*).\nСумма к оплате: *${amountStr} UZS*.\nПожалуйста, произведите оплату.`
      : `🔔 *To'lov eslatmasi*\n\nAssalomu alaykum, *${studentName}*.\nSizda *${groupName}* guruhi uchun to'lov kutilmoqda (O'qituvchi: *${teacherName}*).\nTo'lov summasi: *${amountStr} UZS*.\nIltimos, to'lovni vaqtida amalga oshiring.`

    let sent = false
    if (student.telegram_id && bot) {
      try {
        await bot.sendMessage(student.telegram_id, text, { parse_mode: 'Markdown' })
        sent = true
        sentCount++
      } catch (e) {
        console.error(`Failed to send bot message to ${student.telegram_id}:`, e)
      }
    }

    if (!sent) {
      failedStudents.push({
        id: payment.id,
        name: studentName,
        username: student.username || null,
        amount: payment.amount,
        text: text.replace(/\*/g, '')
      })
    }
  }

  return { ok: true, sentCount, failedCount: failedStudents.length, failedStudents }
}

export async function handleTeacherRemindStudent(telegramUser, body) {
  requireServiceSupabase()
  const teacher = await requireUserRow(telegramUser)
  const { paymentId } = body

  if (!paymentId) throw new Error('paymentId is required')

  let paymentQuery = supabase
    .from('payments')
    .select(`
      id, amount, group_id, student:users!payments_student_id_fkey(id, telegram_id, first_name, last_name, username, language),
      group:groups(name, center_id)
    `)
    .eq('id', paymentId)

  if (teacher.role !== 'admin') {
    paymentQuery = paymentQuery.eq('teacher_id', teacher.id)
  }

  const { data: payment, error } = await paymentQuery.single()
  if (error) throw error
  if (!payment) throw new Error('Payment not found')
  if (teacher.role === 'admin') {
    const centerId = requireCenterId(teacher)
    if (payment.group?.center_id !== centerId) {
      const err = new Error('Forbidden: payment belongs to another center')
      err.status = 403
      throw err
    }
  }

  const student = payment.student
  if (!student) throw new Error('Student not found')

  const teacherName = `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim() || 'O\'qituvchi'
  const studentName = [student.first_name, student.last_name].filter(Boolean).join(' ') || 'Talaba'
  const groupName = payment.group?.name || 'Guruh'
  const amountStr = (payment.amount || 0).toLocaleString('ru-RU')

  const lang = student.language || 'uz'
  const text = lang === 'ru'
    ? `🔔 *Напоминание об оплате*\n\nЗдравствуйте, *${studentName}*.\nУ вас есть неоплаченный счет за обучение в группе *${groupName}* (Преподаватель: *${teacherName}*).\nСумма к оплате: *${amountStr} UZS*.\nПожалуйста, произведите оплату.`
    : `🔔 *To'lov eslatmasi*\n\nAssalomu alaykum, *${studentName}*.\nSizda *${groupName}* guruhi uchun to'lov kutilmoqda (O'qituvchi: *${teacherName}*).\nTo'lov summasi: *${amountStr} UZS*.\nIltimos, to'lovni vaqtida amalga oshiring.`

  let sent = false
  const bot = getBot()

  if (student.telegram_id && bot) {
    try {
      await bot.sendMessage(student.telegram_id, text, { parse_mode: 'Markdown' })
      sent = true
    } catch (e) {
      console.error(`Failed to send single bot message to ${student.telegram_id}:`, e)
    }
  }

  return { ok: true, sent, text: text.replace(/\*/g, '') }
}

export async function handleTeacherAnalytics(telegramUser) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const isAdmin = user.role === 'admin'
  const centerId = isAdmin ? requireCenterId(user) : user.center_id
  const subscription = centerId ? await checkTeacherSubscription(centerId) : null
  const isCenter = Boolean(subscription?.plan && ['pro', 'center'].includes(subscription.plan.slug)) || isAdmin

  // Determine date range (last 6 months)
  const now = new Date()
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1)

  // 1. Groups strictly scoped to center (admin) or teacher
  let groupIds = []
  try {
    let groupsQuery = supabase.from('groups').select('id')
    if (isAdmin) groupsQuery = groupsQuery.eq('center_id', centerId)
    else groupsQuery = groupsQuery.eq('teacher_id', user.id)
    const { data, error } = await groupsQuery
    if (error) throw error
    groupIds = (data || []).map((g) => g.id)
  } catch (e) {
    console.error('[analytics] groups query error:', e.message)
  }

  // 2. Revenue dynamics & Debtors
  let payments = []
  if (groupIds.length || !isAdmin) {
    try {
      let paymentsQuery = supabase
        .from('payments')
        .select('amount, status, period_month, period_year, created_at, student_id, student:users!payments_student_id_fkey(first_name, last_name)')
      if (isAdmin) paymentsQuery = paymentsQuery.in('group_id', groupIds)
      else paymentsQuery = paymentsQuery.eq('teacher_id', user.id)
      const { data, error } = await paymentsQuery
      if (error) throw error
      payments = data || []
    } catch (e) {
      console.error('[analytics] payments query error:', e.message)
    }
  }

  let members = []
  if (groupIds.length) {
    try {
      const { data, error } = await supabase
        .from('group_members')
        .select('joined_at')
        .in('group_id', groupIds)
        .gte('joined_at', sixMonthsAgo.toISOString())
      if (error) throw error
      members = data || []
    } catch (e) {
      console.error('[analytics] group_members query error:', e.message)
    }
  }

  // 3. Attendance by day
  let sessions = []
  if (groupIds.length) {
    try {
      const { data, error } = await supabase
        .from('sessions')
        .select('scheduled_at, attendance(present)')
        .in('group_id', groupIds)
        .gte('scheduled_at', sixMonthsAgo.toISOString())
        .neq('status', 'cancelled')
      if (error) throw error
      sessions = data || []
    } catch (e) {
      console.error('[analytics] sessions query error:', e.message)
    }
  }

  // Aggregate Data

  // Revenue (group by year-month)
  const revenueData = {}
  for (let i = 0; i < 6; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    revenueData[key] = { month: String(d.getMonth() + 1).padStart(2, '0'), year: d.getFullYear(), earned: 0, expected: 0 }
  }

  const topDebtorsMap = {}

  payments.forEach(p => {
    const key = `${p.period_year}-${String(p.period_month).padStart(2, '0')}`
    if (revenueData[key]) {
      revenueData[key].expected += (p.amount || 0)
      if (p.status === 'paid') {
        revenueData[key].earned += (p.amount || 0)
      }
    }
    
    const pStatus = (p.status || '').toLowerCase()
    if (pStatus === 'unpaid' || pStatus === 'partial') {
      const sId = p.student_id || p.id
      if (!topDebtorsMap[sId]) {
        let name = ''
        if (p.student) {
          name = `${p.student.first_name || ''} ${p.student.last_name || ''}`.trim() || p.student.username
        }
        if (!name) name = p.student_name || 'Ученик'

        topDebtorsMap[sId] = {
          studentId: sId,
          name,
          debt: 0,
          months: 0
        }
      }
      topDebtorsMap[sId].debt += (p.amount || 0)
      if (pStatus === 'unpaid') {
        topDebtorsMap[sId].months += 1
      }
    }
  })

  const topDebtors = Object.values(topDebtorsMap)
    .filter(d => d.debt > 0)
    .sort((a, b) => b.debt - a.debt)
    .slice(0, 10)

  // Students (group by year-month)
  const studentData = {}
  for (let i = 0; i < 6; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    studentData[key] = { month: String(d.getMonth() + 1).padStart(2, '0'), year: d.getFullYear(), newStudents: 0 }
  }

  members.forEach(m => {
    const dateStr = m.joined_at || m.created_at
    if (!dateStr) return
    const d = new Date(dateStr)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    if (studentData[key]) {
      studentData[key].newStudents += 1
    }
  })

  // Attendance by day (0 = Sunday, 1 = Monday, etc.)
  const attendanceByDay = {
    1: { total: 0, present: 0 },
    2: { total: 0, present: 0 },
    3: { total: 0, present: 0 },
    4: { total: 0, present: 0 },
    5: { total: 0, present: 0 },
    6: { total: 0, present: 0 },
    0: { total: 0, present: 0 },
  }

  sessions.forEach(s => {
    if (!s.scheduled_at) return
    const d = new Date(s.scheduled_at)
    const day = d.getDay()
    const records = s.attendance || []
    attendanceByDay[day].total += records.length
    attendanceByDay[day].present += records.filter(r => r.present).length
  })

  const sortedRevenue = Object.values(revenueData).sort((a,b) => {
    if(a.year !== b.year) return a.year - b.year
    return Number(a.month) - Number(b.month)
  })
  
  const sortedStudents = Object.values(studentData).sort((a,b) => {
    if(a.year !== b.year) return a.year - b.year
    return Number(a.month) - Number(b.month)
  })

  // If not center, restrict data
  if (!isCenter) {
    return {
      ok: true,
      isCenter: false,
      revenueData: sortedRevenue,
      studentData: [],
      attendanceByDay: {},
      topDebtors
    }
  }

  return {
    ok: true,
    isCenter: true,
    revenueData: sortedRevenue,
    studentData: sortedStudents,
    attendanceByDay,
    topDebtors
  }
}

export async function handleTeacherSalary(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const autoComplete = deps.autoCompleteExpiredSessions || autoCompleteExpiredSessions

  requireService()
  await autoComplete(supabaseClient)
  const user = await getUser(telegramUser)

  if (user.role !== 'teacher' && user.role !== 'admin') {
    const err = new Error('Forbidden: Teacher access required')
    err.status = 403
    throw err
  }

  const now = new Date()
  const targetYear = Number(body.year) || now.getFullYear()
  const targetMonth = Number(body.month) || (now.getMonth() + 1)

  const {
    groups,
    salaryType,
    salaryRate,
    lessonsCount,
    totalRevenue,
    calculatedAmount,
  } = await calculateTeacherMonthlySalary(supabaseClient, {
    teacher: user,
    year: targetYear,
    month: targetMonth,
  })

  const { data: payout } = await supabaseClient
    .from('salary_payouts')
    .select('*')
    .eq('teacher_id', user.id)
    .eq('period_month', targetMonth)
    .eq('period_year', targetYear)
    .maybeSingle()

  return {
    ok: true,
    month: targetMonth,
    year: targetYear,
    salary_type: salaryType,
    salary_rate: salaryRate,
    lessonsCount,
    totalRevenue,
    calculatedAmount,
    status: payout?.status || 'pending',
    paid_at: payout?.paid_at || null,
    groups,
  }
}
