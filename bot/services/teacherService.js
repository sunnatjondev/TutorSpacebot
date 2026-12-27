import { supabase, requireServiceSupabase, requireUserRow, requireCenterId, requireStaff } from '../db.js'
import { checkTeacherSubscription } from './authService.js'
import { getCurrentPeriod, escapeMarkdown } from '../helpers.js'
import { sendBotMessage } from '../bot.js'
import { autoCompleteExpiredSessions } from './sessionService.js'
import { calculateTeacherMonthlySalary } from '../lib/salary.js'
import { getZonedDayBounds, getZonedMonthBounds, getZonedPeriod, getZonedParts, addCalendarDays, zonedDateTimeToUtc } from '../lib/time.js'

function getRemainingDue(payment) {
  const amount = Number(payment?.amount) || 0
  if (payment?.status === 'paid') return 0
  const paid = payment?.status === 'partial' ? (Number(payment?.paid_amount) || 0) : 0
  return Math.max(0, amount - paid)
}

export async function handleTeacherDashboard(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const autoComplete = deps.autoCompleteExpiredSessions || autoCompleteExpiredSessions
  const getSubscription = deps.checkTeacherSubscription || checkTeacherSubscription

  requireService()
  await autoComplete(supabaseClient)
  const user = await getUser(telegramUser)
  requireStaff(user)
  const centerId = requireCenterId(user)

  const subscription = await getSubscription(centerId)
  const todayBounds = getZonedDayBounds(new Date())

  let groupsQuery = supabaseClient
    .from('groups')
    .select('id, group_members(count)')
    .eq('center_id', centerId)
  if (user.role !== 'admin') {
    groupsQuery = groupsQuery.eq('teacher_id', user.id)
  }

  let unpaidQuery = supabaseClient
    .from('payments')
    .select('amount, paid_amount, status, group_id, student:users!payments_student_id_fkey(first_name, last_name, username)')
    .in('status', ['unpaid', 'partial'])
  if (user.role !== 'admin') {
    unpaidQuery = unpaidQuery.eq('teacher_id', user.id)
  }

  const [groupsRes, unpaidRes] = await Promise.all([groupsQuery, unpaidQuery])

  if (groupsRes.error) throw groupsRes.error
  if (unpaidRes.error) throw unpaidRes.error

  const groups = groupsRes.data || []
  const groupIds = groups.map((g) => g.id)
  const groupIdSet = new Set(groupIds)
  const totalStudents = groups.reduce((sum, g) => sum + (g.group_members?.[0]?.count || 0), 0)

  const unpaidPayments = (unpaidRes.data || []).filter((p) => !p.group_id || groupIdSet.has(p.group_id))
  const unpaidAmount = unpaidPayments.reduce((sum, p) => sum + getRemainingDue(p), 0)

  const sessionsRes = groupIds.length
    ? await supabaseClient
        .from('sessions')
        .select('id, scheduled_at, status, group:groups(id, name, subject)')
        .in('group_id', groupIds)
        .gte('scheduled_at', todayBounds.startIso)
        .lt('scheduled_at', todayBounds.endExclusiveIso)
        .order('scheduled_at')
    : { data: [], error: null }

  if (sessionsRes.error) throw sessionsRes.error

  const todaySessions = sessionsRes.data || []

  // Monthly stats with target month and year filters in Asia/Tashkent
  const targetYear = Number(body.year) || todayBounds.year
  const targetMonth = Number(body.month) || todayBounds.month
  const monthBounds = getZonedMonthBounds(targetYear, targetMonth)
  const now = new Date()
  const attendanceEnd = now < monthBounds.end ? now : monthBounds.end

  const [attendanceRes, overdueRes, homeworkRes] = groupIds.length
    ? await Promise.all([
        supabaseClient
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
          .gte('scheduled_at', monthBounds.startIso)
          .lte('scheduled_at', attendanceEnd.toISOString())
          .neq('status', 'cancelled'),
        supabaseClient
          .from('sessions')
          .select('id, scheduled_at, status, group_id, groups(name)')
          .in('group_id', groupIds)
          .eq('status', 'upcoming')
          .lt('scheduled_at', todayBounds.startIso)
          .order('scheduled_at', { ascending: false }),
        supabaseClient
          .from('homework')
          .select('id, title, description, due_at, group_id, group:groups(name)')
          .in('group_id', groupIds)
          .gte('due_at', now.toISOString())
          .order('due_at', { ascending: true })
          .limit(3),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
      ]

  if (attendanceRes.error) throw attendanceRes.error
  if (overdueRes.error) throw overdueRes.error
  if (homeworkRes.error) throw homeworkRes.error

  let totalAttendanceRecords = 0
  let totalPresent = 0
  const groupStats = {}

  if (attendanceRes.data) {
    attendanceRes.data.forEach((session) => {
      const records = session.attendance || []
      const gid = session.group_id
      if (!groupStats[gid]) {
        groupStats[gid] = {
          total: 0,
          present: 0,
          studentMap: {},
        }
      }

      const sessionTotal = records.length
      const sessionPresent = records.filter((a) => a.present).length

      groupStats[gid].total += sessionTotal
      groupStats[gid].present += sessionPresent

      records.forEach((r) => {
        if (!r.student) return
        const sid = r.student_id
        if (!groupStats[gid].studentMap[sid]) {
          const sname = `${r.student.first_name || ''} ${r.student.last_name || ''}`.trim() || r.student.username || "Ism yo'q"
          groupStats[gid].studentMap[sid] = {
            name: sname,
            presentCount: 0,
            totalCount: 0,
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
  const groupAttendance = Object.keys(groupStats).map((gid) => {
    const studentsArr = Object.keys(groupStats[gid].studentMap)
      .map((sid) => {
        const s = groupStats[gid].studentMap[sid]
        return {
          studentId: sid,
          name: s.name,
          presentCount: s.presentCount,
          totalCount: s.totalCount,
          percent: s.totalCount > 0 ? Math.round((s.presentCount / s.totalCount) * 100) : 0,
        }
      })
      .sort((a, b) => a.percent - b.percent)

    return {
      groupId: gid,
      percent: groupStats[gid].total > 0 ? Math.round((groupStats[gid].present / groupStats[gid].total) * 100) : 0,
      present: groupStats[gid].present,
      total: groupStats[gid].total,
      students: studentsArr,
    }
  })

  return {
    ok: true,
    totalGroups: groups.length,
    totalStudents,
    unpaidCount: unpaidPayments.length,
    unpaidAmount,
    todaySessions,
    unpaidStudents: unpaidPayments,
    subscription,
    attendancePercent,
    attendancePresent: totalPresent,
    attendanceTotalRecords: totalAttendanceRecords,
    groupAttendance,
    overdueSessions: overdueRes.data || [],
    upcomingHomeworks: homeworkRes.data || [],
  }
}

export async function handleTeacherGroups(telegramUser, _body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow

  requireService()
  const user = await getUser(telegramUser)
  requireStaff(user)
  const isAdmin = user.role === 'admin'
  const centerId = requireCenterId(user)

  let groupsQuery = supabaseClient
    .from('groups')
    .select('id, center_id, name, subject, color, price_per_month, created_at, group_members(count), sessions(id, scheduled_at, status, attendance(present))')
    .eq('center_id', centerId)
    .order('created_at', { ascending: false })

  if (!isAdmin) {
    groupsQuery = groupsQuery.eq('teacher_id', user.id)
  }

  const { data: groups, error: groupsError } = await groupsQuery
  if (groupsError) throw groupsError
  if (!groups?.length) return { ok: true, groups: [] }

  const groupIdList = groups.map((g) => g.id)
  const { data: paymentsData, error: paymentsError } = await supabaseClient
    .from('payments')
    .select('group_id, student_id, status, period_month, period_year')
    .in('group_id', groupIdList)

  if (paymentsError) throw paymentsError

  const { month, year } = getCurrentPeriod()
  const payments = paymentsData || []

  const enriched = groups.map((group) => {
    const totalStudents = group.group_members?.[0]?.count || 0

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
      payments
        .filter((p) =>
          p.group_id === group.id &&
          p.status === 'paid' &&
          p.period_month === month &&
          p.period_year === year
        )
        .map((p) => p.student_id)
    )

    return {
      ...group,
      paidPercent: Math.round((paidStudents.size / totalStudents) * 100),
      attendancePercent,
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

  if (centerId) {
    query = query.eq('center_id', centerId)
  }
  if (teacherId) {
    query = query.eq('teacher_id', teacherId)
  }
  if (!teacherId && !centerId) {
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
          paid_amount: 0,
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
  requireStaff(user)

  const isAdmin = user.role === 'admin'
  const centerId = requireCenterId(user)
  const createdCount = await ensureTeacherMonthlyPayments(isAdmin ? null : user.id, centerId, deps)
  return { ok: true, createdCount }
}

export async function handleTeacherPayments(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow

  requireService()
  const user = await getUser(telegramUser)
  requireStaff(user)
  const isAdmin = user.role === 'admin'
  const centerId = requireCenterId(user)
  const filter = body.filter || 'all'

  let groupsQuery = supabaseClient
    .from('groups')
    .select('id')
    .eq('center_id', centerId)
  if (!isAdmin) {
    groupsQuery = groupsQuery.eq('teacher_id', user.id)
  }

  const { data: scopedGroups, error: groupsError } = await groupsQuery
  if (groupsError) throw groupsError
  const groupIds = (scopedGroups || []).map((g) => g.id)
  if (!groupIds.length) return { ok: true, payments: [] }

  let query = supabaseClient
    .from('payments')
    .select(`
      id, student_id, teacher_id, group_id, amount, paid_amount, status, method,
      period_year, period_month, note, paid_at, created_at,
      student:users!payments_student_id_fkey(first_name, last_name, username),
      group:groups(name, subject)
    `)
    .in('group_id', groupIds)
    .order('created_at', { ascending: false })

  if (filter === 'paid') query = query.eq('status', 'paid')
  if (filter === 'unpaid') query = query.eq('status', 'unpaid')
  if (filter === 'partial') query = query.eq('status', 'partial')

  const { data, error } = await query
  if (error) throw error
  return { ok: true, payments: data || [] }
}

export async function handleTeacherSchedule(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const autoComplete = deps.autoCompleteExpiredSessions || autoCompleteExpiredSessions

  requireService()
  await autoComplete(supabaseClient)
  const user = await getUser(telegramUser)
  requireStaff(user)
  const centerId = requireCenterId(user)

  let groupsQuery = supabaseClient
    .from('groups')
    .select('id')
    .eq('center_id', centerId)
  if (user.role !== 'admin') {
    groupsQuery = groupsQuery.eq('teacher_id', user.id)
  }

  const { data: groups, error: groupsError } = await groupsQuery
  if (groupsError) throw groupsError

  const groupIds = (groups || []).map((g) => g.id)
  if (!groupIds.length) return { ok: true, sessions: [] }

  let query = supabaseClient
    .from('sessions')
    .select('id, group_id, scheduled_at, duration_min, status, group:groups(name, subject, color, group_members(count))')
    .in('group_id', groupIds)
    .neq('status', 'cancelled')
    .order('scheduled_at')

  if (body.weekStart && !body.all) {
    const startParts = getZonedParts(new Date(body.weekStart))
    const start = zonedDateTimeToUtc(startParts.year, startParts.month, startParts.day, 0, 0, 0, 0)
    const endDate = addCalendarDays(startParts.year, startParts.month, startParts.day, 7)
    const end = zonedDateTimeToUtc(endDate.year, endDate.month, endDate.day, 23, 59, 59, 999)
    query = query.gte('scheduled_at', start.toISOString()).lte('scheduled_at', end.toISOString())
  }

  const { data, error } = await query

  if (error) throw error
  return { ok: true, sessions: data || [] }
}

export async function handleTeacherRemindDebtors(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const notify = deps.sendBotMessage || sendBotMessage

  requireService()
  const teacher = await getUser(telegramUser)
  requireStaff(teacher)
  const centerId = requireCenterId(teacher)

  let groupsQuery = supabaseClient
    .from('groups')
    .select('id')
    .eq('center_id', centerId)
  if (teacher.role !== 'admin') {
    groupsQuery = groupsQuery.eq('teacher_id', teacher.id)
  }

  const { data: scopedGroups, error: groupsError } = await groupsQuery
  if (groupsError) throw groupsError
  const groupIds = (scopedGroups || []).map((g) => g.id)
  if (!groupIds.length) return { ok: true, sentCount: 0, failedCount: 0, failedStudents: [] }

  let query = supabaseClient
    .from('payments')
    .select(`
      id, amount, paid_amount, status, student:users!payments_student_id_fkey(id, telegram_id, first_name, last_name, username, language),
      group:groups(name, center_id)
    `)
    .in('status', ['unpaid', 'partial'])
    .in('group_id', groupIds)

  if (body?.month && body?.year) {
    query = query.eq('period_month', Number(body.month)).eq('period_year', Number(body.year))
  }

  const { data: payments, error } = await query

  if (error) throw error
  if (!payments || !payments.length) return { ok: true, sentCount: 0, failedCount: 0, failedStudents: [] }

  const teacherNameRaw = `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim() || "O'qituvchi"
  const teacherNameEscaped = escapeMarkdown(teacherNameRaw)
  let sentCount = 0
  const failedStudents = []

  for (const payment of payments) {
    const student = payment.student
    if (!student) continue
    const dueAmount = getRemainingDue(payment)
    if (dueAmount <= 0) continue

    const studentNameRaw = [student.first_name, student.last_name].filter(Boolean).join(' ') || 'Talaba'
    const groupNameRaw = payment.group?.name || 'Guruh'
    const studentNameEscaped = escapeMarkdown(studentNameRaw)
    const groupNameEscaped = escapeMarkdown(groupNameRaw)
    const amountStr = dueAmount.toLocaleString('ru-RU')

    const lang = student.language || 'uz'
    const text = lang === 'ru'
      ? `🔔 *Напоминание об оплате*\n\nЗдравствуйте, *${studentNameEscaped}*.\nУ вас есть неоплаченный счет за обучение в группе *${groupNameEscaped}* (Преподаватель: *${teacherNameEscaped}*).\nСумма к оплате: *${amountStr} UZS*.\nПожалуйста, произведите оплату.`
      : `🔔 *To'lov eslatmasi*\n\nAssalomu alaykum, *${studentNameEscaped}*.\nSizda *${groupNameEscaped}* guruhi uchun to'lov kutilmoqda (O'qituvchi: *${teacherNameEscaped}*).\nTo'lov summasi: *${amountStr} UZS*.\nIltimos, to'lovni vaqtida amalga oshiring.`

    const plainText = lang === 'ru'
      ? `🔔 Напоминание об оплате\n\nЗдравствуйте, ${studentNameRaw}.\nУ вас есть неоплаченный счет за обучение в группе ${groupNameRaw} (Преподаватель: ${teacherNameRaw}).\nСумма к оплате: ${amountStr} UZS.\nПожалуйста, произведите оплату.`
      : `🔔 To'lov eslatmasi\n\nAssalomu alaykum, ${studentNameRaw}.\nSizda ${groupNameRaw} guruhi uchun to'lov kutilmoqda (O'qituvchi: ${teacherNameRaw}).\nTo'lov summasi: ${amountStr} UZS.\nIltimos, to'lovni vaqtida amalga oshiring.`

    let sent = false
    if (student.telegram_id) {
      try {
        const result = await notify(student.telegram_id, text, { parse_mode: 'Markdown' })
        if (result?.sent) {
          sent = true
          sentCount++
        }
      } catch (e) {
        console.error(`Failed to send bot message to ${student.telegram_id}:`, e)
      }
    }

    if (!sent) {
      failedStudents.push({
        id: payment.id,
        name: studentNameRaw,
        username: student.username || null,
        amount: dueAmount,
        text: plainText,
      })
    }
  }

  return { ok: true, sentCount, failedCount: failedStudents.length, failedStudents }
}

export async function handleTeacherRemindStudent(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const notify = deps.sendBotMessage || sendBotMessage

  requireService()
  const teacher = await getUser(telegramUser)
  requireStaff(teacher)
  const centerId = requireCenterId(teacher)
  const { paymentId } = body

  if (!paymentId) {
    const err = new Error('paymentId is required')
    err.status = 400
    throw err
  }

  const { data: payment, error } = await supabaseClient
    .from('payments')
    .select(`
      id, amount, paid_amount, status, teacher_id, group_id,
      student:users!payments_student_id_fkey(id, telegram_id, first_name, last_name, username, language),
      group:groups(name, center_id, teacher_id)
    `)
    .eq('id', paymentId)
    .maybeSingle()

  if (error) throw error
  if (!payment) {
    const err = new Error('Payment not found')
    err.status = 404
    throw err
  }

  const groupCenterId = payment.group?.center_id
  const isSameCenterAdmin = teacher.role === 'admin' && groupCenterId === centerId
  const isOwningTeacher = teacher.role === 'teacher' && groupCenterId === centerId && payment.teacher_id === teacher.id
  if (!isSameCenterAdmin && !isOwningTeacher) {
    const err = new Error('Forbidden: payment belongs to another center or teacher')
    err.status = 403
    throw err
  }

  if (payment.status === 'paid') {
    const err = new Error('Payment is already paid')
    err.status = 409
    throw err
  }

  const student = payment.student
  if (!student) {
    const err = new Error('Student not found')
    err.status = 404
    throw err
  }

  const dueAmount = getRemainingDue(payment)
  const teacherNameRaw = `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim() || "O'qituvchi"
  const studentNameRaw = [student.first_name, student.last_name].filter(Boolean).join(' ') || 'Talaba'
  const groupNameRaw = payment.group?.name || 'Guruh'
  const amountStr = dueAmount.toLocaleString('ru-RU')

  const lang = student.language || 'uz'
  const text = lang === 'ru'
    ? `🔔 *Напоминание об оплате*\n\nЗдравствуйте, *${escapeMarkdown(studentNameRaw)}*.\nУ вас есть неоплаченный счет за обучение в группе *${escapeMarkdown(groupNameRaw)}* (Преподаватель: *${escapeMarkdown(teacherNameRaw)}*).\nСумма к оплате: *${amountStr} UZS*.\nПожалуйста, произведите оплату.`
    : `🔔 *To'lov eslatmasi*\n\nAssalomu alaykum, *${escapeMarkdown(studentNameRaw)}*.\nSizda *${escapeMarkdown(groupNameRaw)}* guruhi uchun to'lov kutilmoqda (O'qituvchi: *${escapeMarkdown(teacherNameRaw)}*).\nTo'lov summasi: *${amountStr} UZS*.\nIltimos, to'lovni vaqtida amalga oshiring.`

  const plainText = lang === 'ru'
    ? `🔔 Напоминание об оплате\n\nЗдравствуйте, ${studentNameRaw}.\nУ вас есть неоплаченный счет за обучение в группе ${groupNameRaw} (Преподаватель: ${teacherNameRaw}).\nСумма к оплате: ${amountStr} UZS.\nПожалуйста, произведите оплату.`
    : `🔔 To'lov eslatmasi\n\nAssalomu alaykum, ${studentNameRaw}.\nSizda ${groupNameRaw} guruhi uchun to'lov kutilmoqda (O'qituvchi: ${teacherNameRaw}).\nTo'lov summasi: ${amountStr} UZS.\nIltimos, to'lovni vaqtida amalga oshiring.`

  let sent = false
  if (student.telegram_id) {
    try {
      const result = await notify(student.telegram_id, text, { parse_mode: 'Markdown' })
      sent = Boolean(result?.sent)
    } catch (e) {
      console.error(`Failed to send single bot message to ${student.telegram_id}:`, e)
    }
  }

  return { ok: true, sent, text: plainText }
}

export async function handleTeacherAnalytics(telegramUser, _body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const getSubscription = deps.checkTeacherSubscription || checkTeacherSubscription

  requireService()
  const user = await getUser(telegramUser)
  requireStaff(user)
  const isAdmin = user.role === 'admin'
  const centerId = requireCenterId(user)
  const subscription = await getSubscription(centerId)
  const isCenter = Boolean(subscription?.active && (isAdmin || (subscription?.plan && ['pro', 'center'].includes(subscription.plan.slug))))

  const { year: curYear, month: curMonth } = getZonedPeriod(new Date())
  const startMonthDate = new Date(Date.UTC(curYear, curMonth - 6, 1))
  const sixMonthsAgo = getZonedMonthBounds(startMonthDate.getUTCFullYear(), startMonthDate.getUTCMonth() + 1).start

  // 1. Groups strictly scoped to center (admin) or center+teacher
  let groupsQuery = supabaseClient.from('groups').select('id').eq('center_id', centerId)
  if (!isAdmin) groupsQuery = groupsQuery.eq('teacher_id', user.id)
  const { data: groupsData, error: groupsError } = await groupsQuery
  if (groupsError) throw groupsError
  const groupIds = (groupsData || []).map((g) => g.id)

  // 2. Revenue dynamics & Debtors
  let payments = []
  let members = []
  let sessions = []

  if (groupIds.length) {
    const [payRes, memRes, sesRes] = await Promise.all([
      supabaseClient
        .from('payments')
        .select('amount, paid_amount, status, period_month, period_year, created_at, student_id, student:users!payments_student_id_fkey(first_name, last_name)')
        .in('group_id', groupIds),
      supabaseClient
        .from('group_members')
        .select('joined_at')
        .in('group_id', groupIds)
        .gte('joined_at', sixMonthsAgo.toISOString()),
      supabaseClient
        .from('sessions')
        .select('scheduled_at, attendance(present)')
        .in('group_id', groupIds)
        .gte('scheduled_at', sixMonthsAgo.toISOString())
        .neq('status', 'cancelled'),
    ])
    if (payRes.error) console.error('[analytics] payments query error:', payRes.error.message)
    else payments = payRes.data || []
    if (memRes.error) console.error('[analytics] group_members query error:', memRes.error.message)
    else members = memRes.data || []
    if (sesRes.error) console.error('[analytics] sessions query error:', sesRes.error.message)
    else sessions = sesRes.data || []
  }

  // Revenue (group by year-month)
  const revenueData = {}
  for (let i = 0; i < 6; i++) {
    const d = new Date(Date.UTC(curYear, curMonth - 1 - i, 1))
    const y = d.getUTCFullYear()
    const m = d.getUTCMonth() + 1
    const key = `${y}-${String(m).padStart(2, '0')}`
    revenueData[key] = { month: String(m).padStart(2, '0'), year: y, earned: 0, expected: 0 }
  }

  const topDebtorsMap = {}

  payments.forEach((p) => {
    const key = `${p.period_year}-${String(p.period_month).padStart(2, '0')}`
    const amount = Number(p.amount) || 0
    const pStatus = (p.status || '').toLowerCase()
    if (revenueData[key]) {
      revenueData[key].expected += amount
      if (pStatus === 'paid') {
        revenueData[key].earned += amount
      } else if (pStatus === 'partial') {
        revenueData[key].earned += Number(p.paid_amount) || 0
      }
    }

    if (pStatus === 'unpaid' || pStatus === 'partial') {
      const due = getRemainingDue(p)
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
          months: 0,
        }
      }
      topDebtorsMap[sId].debt += due
      if (pStatus === 'unpaid') {
        topDebtorsMap[sId].months += 1
      }
    }
  })

  const topDebtors = Object.values(topDebtorsMap)
    .filter((d) => d.debt > 0)
    .sort((a, b) => b.debt - a.debt)
    .slice(0, 10)

  // Students (group by year-month in Asia/Tashkent)
  const studentData = {}
  for (let i = 0; i < 6; i++) {
    const d = new Date(Date.UTC(curYear, curMonth - 1 - i, 1))
    const y = d.getUTCFullYear()
    const m = d.getUTCMonth() + 1
    const key = `${y}-${String(m).padStart(2, '0')}`
    studentData[key] = { month: String(m).padStart(2, '0'), year: y, newStudents: 0 }
  }

  members.forEach((m) => {
    const dateStr = m.joined_at || m.created_at
    if (!dateStr) return
    const p = getZonedParts(new Date(dateStr))
    const key = `${p.year}-${String(p.month).padStart(2, '0')}`
    if (studentData[key]) {
      studentData[key].newStudents += 1
    }
  })

  // Attendance by day in Asia/Tashkent (0 = Sunday, 1 = Monday, etc.)
  const attendanceByDay = {
    1: { total: 0, present: 0 },
    2: { total: 0, present: 0 },
    3: { total: 0, present: 0 },
    4: { total: 0, present: 0 },
    5: { total: 0, present: 0 },
    6: { total: 0, present: 0 },
    0: { total: 0, present: 0 },
  }

  sessions.forEach((s) => {
    if (!s.scheduled_at) return
    const day = getZonedParts(new Date(s.scheduled_at)).dayOfWeek
    const records = s.attendance || []
    attendanceByDay[day].total += records.length
    attendanceByDay[day].present += records.filter((r) => r.present).length
  })

  const sortedRevenue = Object.values(revenueData).sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year
    return Number(a.month) - Number(b.month)
  })

  const sortedStudents = Object.values(studentData).sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year
    return Number(a.month) - Number(b.month)
  })

  if (!isCenter) {
    return {
      ok: true,
      isCenter: false,
      revenueData: sortedRevenue,
      studentData: [],
      attendanceByDay: {},
      topDebtors,
    }
  }

  return {
    ok: true,
    isCenter: true,
    revenueData: sortedRevenue,
    studentData: sortedStudents,
    attendanceByDay,
    topDebtors,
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
  requireStaff(user)
  const centerId = requireCenterId(user)

  const current = getZonedPeriod(new Date())
  const targetYear = Number(body.year) || current.year
  const targetMonth = Number(body.month) || current.month

  if (!Number.isInteger(targetMonth) || targetMonth < 1 || targetMonth > 12 || !Number.isInteger(targetYear) || targetYear < 2020 || targetYear > 2100) {
    const err = new Error('Invalid salary period')
    err.status = 400
    throw err
  }

  const { data: payout, error: payoutErr } = await supabaseClient
    .from('salary_payouts')
    .select('*')
    .eq('center_id', centerId)
    .eq('teacher_id', user.id)
    .eq('period_month', targetMonth)
    .eq('period_year', targetYear)
    .maybeSingle()

  if (payoutErr) throw payoutErr

  const {
    groups,
    salaryType,
    salaryRate,
    lessonsCount,
    totalRevenue,
    calculatedAmount,
    earnedNow,
    pendingPotential,
    unpaidInvoiceCount,
  } = await calculateTeacherMonthlySalary(supabaseClient, {
    teacher: user,
    year: targetYear,
    month: targetMonth,
    centerId,
  })

  if (payout?.status === 'paid') {
    return {
      ok: true,
      month: targetMonth,
      year: targetYear,
      salary_type: payout.salary_type || salaryType,
      salary_rate: payout.salary_rate ?? salaryRate,
      lessonsCount: payout.lessons_count ?? lessonsCount,
      totalRevenue: payout.total_revenue ?? totalRevenue,
      calculatedAmount: Number(payout.amount ?? calculatedAmount),
      earnedNow,
      pendingPotential,
      unpaidInvoiceCount,
      status: 'paid',
      paid_at: payout.paid_at || null,
      groups,
    }
  }

  return {
    ok: true,
    month: targetMonth,
    year: targetYear,
    salary_type: salaryType,
    salary_rate: salaryRate,
    lessonsCount,
    totalRevenue,
    calculatedAmount,
    earnedNow,
    pendingPotential,
    unpaidInvoiceCount,
    status: payout?.status || 'pending',
    paid_at: payout?.paid_at || null,
    groups,
  }
}

