import { randomBytes } from 'node:crypto'
import { supabase, requireServiceSupabase, requireUserRow, requireCenterId, requireGroupOwner, requireSessionOwner, requireGroupMember, requireStudentManagedByUser, requireStaff } from '../db.js'
import { normalizeOptionalText, getCurrentPeriod, generateInviteToken, buildStudentName } from '../helpers.js'
import { config } from '../config.js'
import { sendBotMessage } from '../bot.js'
import { t } from '../i18n.js'
import { assertCanAddGroup, assertCanAddStudent } from './subscriptionService.js'

export async function handleGroupCreate(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const checkCanAddGroup = deps.assertCanAddGroup || assertCanAddGroup

  requireService()
  const user = await getUser(telegramUser)

  if (user.role !== 'teacher' && user.role !== 'admin') {
    const err = new Error('Only teachers and administrators can create groups')
    err.status = 403
    throw err
  }
  const centerId = requireCenterId(user)
  await checkCanAddGroup(centerId)

  const name = normalizeOptionalText(body?.name)
  if (!name) {
    const err = new Error('Group name is required')
    err.status = 400
    throw err
  }

  const pricePerMonth = body?.price_per_month !== undefined ? Number(body.price_per_month) : 0
  if (!Number.isFinite(pricePerMonth) || pricePerMonth < 0) {
    const err = new Error('price_per_month must be a non-negative number')
    err.status = 400
    throw err
  }

  const billingDay = body?.billing_day !== undefined ? Number(body.billing_day) : 1
  if (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 31) {
    const err = new Error('billing_day must be an integer between 1 and 31')
    err.status = 400
    throw err
  }

  let assignedTeacherId = user.id
  if (user.role === 'admin' && body.teacherId) {
    const { data: targetTeacher, error: teacherErr } = await supabaseClient
      .from('users')
      .select('id')
      .eq('id', body.teacherId)
      .eq('center_id', centerId)
      .in('role', ['teacher', 'admin'])
      .is('deactivated_at', null)
      .maybeSingle()
    if (teacherErr) throw teacherErr
    if (!targetTeacher) {
      const err = new Error('Teacher not found in your center')
      err.status = 404
      throw err
    }
    assignedTeacherId = targetTeacher.id
  }

  let validRoomId = null
  if (body.roomId) {
    const { data: room, error: roomErr } = await supabaseClient
      .from('rooms')
      .select('id')
      .eq('id', body.roomId)
      .eq('center_id', centerId)
      .maybeSingle()
    if (roomErr) throw roomErr
    if (!room) {
      const err = new Error('Room not found in your center')
      err.status = 404
      throw err
    }
    validRoomId = room.id
  }

  const { data, error } = await supabaseClient
    .from('groups')
    .insert({
      center_id: centerId,
      name,
      subject: normalizeOptionalText(body.subject),
      teacher_id: assignedTeacherId,
      room_id: validRoomId,
      price_per_month: Math.round(pricePerMonth),
      billing_day: billingDay,
      color: body.color || 'purple',
      invite_token: generateInviteToken(),
    })
    .select('id, center_id, teacher_id, name, subject, room_id, price_per_month, billing_day, schedule_template, invite_token, color, created_at')
    .single()

  if (error) throw error
  return { ok: true, group: data }
}

export async function handleGroupDelete(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const checkOwner = deps.requireGroupOwner || requireGroupOwner

  requireService()
  const user = await getUser(telegramUser)
  const ownedGroup = await checkOwner(user.id, body.groupId, user.role, user.center_id, deps)

  const { error } = await supabaseClient
    .from('groups')
    .delete()
    .eq('id', body.groupId)
    .eq('center_id', ownedGroup.center_id)
  if (error) throw error
  return { ok: true }
}

export async function handleGroupUpdate(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const checkOwner = deps.requireGroupOwner || requireGroupOwner

  requireService()
  const user = await getUser(telegramUser)
  const ownedGroup = await checkOwner(user.id, body.groupId, user.role, user.center_id, deps)

  const payload = {}
  if (body.name !== undefined) {
    const trimmedName = normalizeOptionalText(body.name)
    if (!trimmedName) {
      const err = new Error('Group name cannot be empty')
      err.status = 400
      throw err
    }
    payload.name = trimmedName
  }
  if (body.subject !== undefined) payload.subject = normalizeOptionalText(body.subject)
  if (body.color) payload.color = body.color
  if (body.telegram_group_link !== undefined) payload.telegram_group_link = body.telegram_group_link
  if (body.billing_day !== undefined) {
    const billingDay = Number(body.billing_day)
    if (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 31) {
      const err = new Error('billing_day must be an integer between 1 and 31')
      err.status = 400
      throw err
    }
    payload.billing_day = billingDay
  }
  if (body.price_per_month !== undefined) {
    const pricePerMonth = Number(body.price_per_month)
    if (!Number.isFinite(pricePerMonth) || pricePerMonth < 0) {
      const err = new Error('price_per_month must be a non-negative number')
      err.status = 400
      throw err
    }
    payload.price_per_month = Math.round(pricePerMonth)
  }
  if (body.schedule_template !== undefined) payload.schedule_template = body.schedule_template
  if (body.roomId !== undefined) {
    if (body.roomId) {
      const { data: room, error: roomErr } = await supabaseClient
        .from('rooms')
        .select('id')
        .eq('id', body.roomId)
        .eq('center_id', ownedGroup.center_id)
        .maybeSingle()
      if (roomErr) throw roomErr
      if (!room) {
        const err = new Error('Room not found in your center')
        err.status = 404
        throw err
      }
      payload.room_id = room.id
    } else {
      payload.room_id = null
    }
  }
  if (user.role === 'admin' && body.teacherId) {
    const { data: teacher, error: teacherErr } = await supabaseClient
      .from('users')
      .select('id')
      .eq('id', body.teacherId)
      .eq('center_id', ownedGroup.center_id)
      .in('role', ['teacher', 'admin'])
      .is('deactivated_at', null)
      .maybeSingle()
    if (teacherErr) throw teacherErr
    if (!teacher) {
      const err = new Error('Teacher not found in your center')
      err.status = 404
      throw err
    }
    payload.teacher_id = teacher.id
  }

  if (!Object.keys(payload).length) {
    const err = new Error('No fields provided to update')
    err.status = 400
    throw err
  }

  const { data, error } = await supabaseClient
    .from('groups')
    .update(payload)
    .eq('id', body.groupId)
    .eq('center_id', ownedGroup.center_id)
    .select('id, center_id, teacher_id, name, subject, color, telegram_group_link, billing_day, price_per_month, schedule_template, room_id, invite_token, created_at')
    .single()

  if (error) throw error
  return { ok: true, group: data }
}

export async function handleGroupDetail(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const checkOwner = deps.requireGroupOwner || requireGroupOwner

  requireService()
  const user = await getUser(telegramUser)

  const groupId = body.groupId
  const ownedGroup = await checkOwner(user.id, groupId, user.role, user.center_id, deps)

  const [
    { data: group, error: groupError },
    { data: memberships, error: membershipsError },
    { data: paymentRows, error: paymentsError },
  ] = await Promise.all([
    supabaseClient
      .from('groups')
      .select('id, center_id, name, subject, color, room_id, telegram_group_link, billing_day, price_per_month, schedule_template, invite_token, group_members(count)')
      .eq('id', groupId)
      .eq('center_id', ownedGroup.center_id)
      .maybeSingle(),
    supabaseClient
      .from('group_members')
      .select('id, student_id, joined_at, student:users(id, telegram_id, first_name, last_name, username, photo_url)')
      .eq('group_id', groupId),
    supabaseClient
      .from('payments')
      .select('id, student_id, amount, paid_amount, status, created_at')
      .eq('group_id', groupId)
      .order('created_at', { ascending: false }),
  ])

  if (groupError) throw groupError
  if (membershipsError) throw membershipsError
  if (paymentsError) throw paymentsError

  const paymentByStudentId = new Map()
  ;(paymentRows || []).forEach((p) => {
    if (!paymentByStudentId.has(p.student_id)) {
      paymentByStudentId.set(p.student_id, p)
    }
  })

  const students = (memberships || []).map((m) => {
    const payment = paymentByStudentId.get(m.student_id)
    return {
      id: m.student?.id || m.student_id,
      name: buildStudentName(m.student?.first_name, m.student?.last_name),
      username: m.student?.username || null,
      amount: payment?.amount || 0,
      paid_amount: payment?.paid_amount || 0,
      status: payment?.status || 'unpaid',
      payment_id: payment?.id || null,
      joined_at: m.joined_at,
    }
  })

  return { ok: true, group, students }
}

export async function handleGroupHomework(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const checkOwner = deps.requireGroupOwner || requireGroupOwner

  requireService()
  const user = await getUser(telegramUser)
  await checkOwner(user.id, body.groupId, user.role, user.center_id, deps)

  const { data, error } = await supabaseClient
    .from('homework')
    .select('id, title, due_at, description, created_at, homework_submissions(status)')
    .eq('group_id', body.groupId)
    .order('created_at', { ascending: false })

  if (error) throw error

  const homework = (data || []).map((item) => {
    const submissions = item.homework_submissions || []
    const doneCount = submissions.filter((s) => s.status === 'done' || s.status === 'graded').length
    return {
      id: item.id,
      title: item.title,
      due_at: item.due_at,
      description: item.description,
      created_at: item.created_at,
      doneCount,
      totalCount: submissions.length,
    }
  })

  return { ok: true, homework }
}

export async function handleGroupHomeworkDelete(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow

  requireService()
  const user = await getUser(telegramUser)
  if (!body?.homeworkId) {
    const err = new Error('homeworkId is required')
    err.status = 400
    throw err
  }

  const { data: homework, error: hwErr } = await supabaseClient
    .from('homework')
    .select('id, group_id, groups(teacher_id, center_id)')
    .eq('id', body.homeworkId)
    .maybeSingle()

  if (hwErr) throw hwErr
  if (!homework) {
    const err = new Error('Homework not found')
    err.status = 404
    throw err
  }

  const groupCenterId = homework.groups?.center_id
  const isSameCenterAdmin = user.role === 'admin' && Boolean(user.center_id) && groupCenterId === user.center_id
  const isOwningTeacher = user.role === 'teacher' && Boolean(user.center_id) && groupCenterId === user.center_id && homework.groups?.teacher_id === user.id
  if (!isSameCenterAdmin && !isOwningTeacher) {
    const err = new Error('Homework not found or unauthorized')
    err.status = 403
    throw err
  }

  const { error } = await supabaseClient
    .from('homework')
    .delete()
    .eq('id', body.homeworkId)
    .eq('group_id', homework.group_id)
  if (error) throw error
  return { ok: true }
}

export async function handleHomeworkCreate(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const checkOwner = deps.requireGroupOwner || requireGroupOwner

  requireService()
  const user = await getUser(telegramUser)
  await checkOwner(user.id, body.groupId, user.role, user.center_id, deps)

  const { data, error } = await supabaseClient
    .from('homework')
    .insert({
      group_id: body.groupId,
      title: body.title,
      due_at: body.dueDate || null,
      description: body.description || '',
    })
    .select('id, group_id, title, description, due_at, created_at')
    .single()

  if (error) throw error

  const { data: members, error: membersError } = await supabaseClient
    .from('group_members')
    .select('student_id')
    .eq('group_id', body.groupId)

  if (membersError) throw membersError

  if (members && members.length > 0) {
    const submissions = members.map((m) => ({
      homework_id: data.id,
      student_id: m.student_id,
      status: 'pending',
    }))
    const { error: subError } = await supabaseClient.from('homework_submissions').insert(submissions)
    if (subError) throw subError
  }

  return { ok: true, homework: data }
}

export async function handleAttendanceSave(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const checkSessionOwner = deps.requireSessionOwner || requireSessionOwner
  const checkMember = deps.requireGroupMember || requireGroupMember
  const notify = deps.sendBotMessage || sendBotMessage

  requireService()
  const user = await getUser(telegramUser)
  const session = await checkSessionOwner(user.id, body.sessionId, user.role, user.center_id, deps)
  await checkMember(body.studentId, session.group_id, deps)

  const { error } = await supabaseClient
    .from('attendance')
    .upsert(
      { session_id: body.sessionId, student_id: body.studentId, present: body.present },
      { onConflict: 'session_id,student_id' }
    )

  if (error) throw error

  // If the student is marked absent, notify parents strictly within the group's center
  const groupCenterId = session.groups?.center_id || null
  if (!body.present && groupCenterId) {
    try {
      const [
        { data: groupData, error: groupErr },
        { data: studentData, error: studentErr },
        { data: parents, error: parentsErr },
      ] = await Promise.all([
        supabaseClient.from('groups').select('name').eq('id', session.group_id).maybeSingle(),
        supabaseClient.from('users').select('first_name, last_name').eq('id', body.studentId).maybeSingle(),
        supabaseClient
          .from('parent_relations')
          .select('parent:users!parent_id(telegram_id, language)')
          .eq('student_id', body.studentId)
          .eq('center_id', groupCenterId),
      ])

      if (groupErr) throw groupErr
      if (studentErr) throw studentErr
      if (parentsErr) throw parentsErr

      if (groupData && studentData && parents?.length) {
        const studentName = `${studentData.first_name || ''} ${studentData.last_name || ''}`.trim() || 'Talaba'
        const groupName = groupData.name

        for (const p of parents) {
          const parentUser = p.parent
          if (parentUser?.telegram_id) {
            const lang = parentUser.language || 'uz'
            const message = t(lang, 'parent_absent_alert', studentName, groupName)
            await notify(parentUser.telegram_id, message, { parse_mode: 'HTML' }).catch(() => {})
          }
        }
      }
    } catch (notifyErr) {
      console.error('Failed to notify parents about absence:', notifyErr.message)
    }
  }

  return { ok: true }
}

// ─── Student Management API ───────────────────────────────

export async function handleStudentCreate(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const checkCanAddStudent = deps.assertCanAddStudent || assertCanAddStudent

  requireService()
  const teacher = await getUser(telegramUser)
  if (teacher.role !== 'teacher' && teacher.role !== 'admin') {
    const err = new Error('Only teachers and administrators can add students')
    err.status = 403
    throw err
  }

  const normalizedName = normalizeOptionalText(body.name)
  if (!normalizedName) {
    const err = new Error('Talaba ismi kerak')
    err.status = 400
    throw err
  }

  const normalizedGroupIds = Array.from(new Set((body.groupIds || []).filter(Boolean)))
  if (!normalizedGroupIds.length) {
    const err = new Error('Kamida bitta guruh tanlang.')
    err.status = 400
    throw err
  }

  const amount = body.monthlyRate !== undefined && body.monthlyRate !== '' ? Number(body.monthlyRate) : 0
  if (!Number.isFinite(amount) || amount < 0) {
    const err = new Error('monthlyRate must be a non-negative number')
    err.status = 400
    throw err
  }

  const centerId = requireCenterId(teacher)

  let ownedGroupsQuery = supabaseClient
    .from('groups')
    .select('id, teacher_id, center_id')
    .in('id', normalizedGroupIds)
    .eq('center_id', centerId)

  if (teacher.role !== 'admin') {
    ownedGroupsQuery = ownedGroupsQuery.eq('teacher_id', teacher.id)
  }

  const { data: ownedGroups, error: ownedGroupsError } = await ownedGroupsQuery
  if (ownedGroupsError) throw ownedGroupsError

  const ownedGroupIds = new Set((ownedGroups || []).map((group) => group.id))
  if (ownedGroupIds.size !== normalizedGroupIds.length) {
    const err = new Error('Unauthorized: one or more groups do not belong to you')
    err.status = 403
    throw err
  }

  const normalizedContact = normalizeOptionalText(body.contact)

  // Never bind an existing Telegram account from teacher input — student must use invite or claim link.
  await checkCanAddStudent(centerId, null)

  const nameParts = normalizedName.split(/\s+/)
  const firstName = nameParts.shift() || 'Talaba'
  const lastName = nameParts.join(' ') || null
  const roundedAmount = Math.round(amount)
  const { month, year } = getCurrentPeriod()
  const claimExpiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()
  const claimToken = randomBytes(24).toString('base64url')

  const { data: rpcResult, error: rpcError } = await supabaseClient.rpc('create_manual_student_with_enrollments', {
    p_actor_id: teacher.id,
    p_center_id: centerId,
    p_is_admin: teacher.role === 'admin',
    p_first_name: firstName,
    p_last_name: lastName,
    p_manual_contact: normalizedContact,
    p_group_ids: normalizedGroupIds,
    p_monthly_rate: roundedAmount,
    p_period_month: month,
    p_period_year: year,
    p_claim_token: claimToken,
    p_claim_expires_at: claimExpiresAt,
  })

  if (rpcError) {
    if (rpcError.code === '42501') {
      const err = new Error(rpcError.message || 'Unauthorized')
      err.status = 403
      throw err
    }
    const err = new Error(`Talabani yaratib bo'lmadi: ${rpcError.message}`)
    err.status = 400
    throw err
  }

  const student = rpcResult?.student
  if (!student) {
    throw new Error("Talabani yaratib bo'lmadi")
  }

  const botUsername = (config.BOT_USERNAME || '').replace(/^@/, '')
  const savedClaimToken = rpcResult?.claim_token || claimToken
  const savedClaimExpiresAt = rpcResult?.claim_expires_at || claimExpiresAt
  const claimLink = botUsername
    ? `https://t.me/${botUsername}?start=claim_${savedClaimToken}`
    : null

  return {
    ok: true,
    student: {
      id: student.id,
      name: buildStudentName(student.first_name, student.last_name),
      username: student.username || null,
      amount: roundedAmount,
      status: 'unpaid',
    },
    groupIds: rpcResult?.group_ids || normalizedGroupIds,
    primaryGroupId: (rpcResult?.group_ids || normalizedGroupIds)[0],
    claimToken: savedClaimToken,
    claimExpiresAt: savedClaimExpiresAt,
    claimLink,
  }
}

export async function handleStudentRemove(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const checkOwner = deps.requireGroupOwner || requireGroupOwner

  requireService()
  const user = await getUser(telegramUser)
  await checkOwner(user.id, body.groupId, user.role, user.center_id, deps)

  const { error: memberError } = await supabaseClient
    .from('group_members')
    .delete()
    .eq('group_id', body.groupId)
    .eq('student_id', body.studentId)

  if (memberError) throw memberError

  // Clean up unpaid payments (keep paid/partial history intact)
  const { error: paymentError } = await supabaseClient
    .from('payments')
    .delete()
    .eq('group_id', body.groupId)
    .eq('student_id', body.studentId)
    .eq('status', 'unpaid')

  if (paymentError) {
    console.error('Failed to clean up unpaid payments on student remove:', paymentError.message)
  }

  return { ok: true }
}

export async function handleStudentRate(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const checkOwner = deps.requireGroupOwner || requireGroupOwner
  const checkMember = deps.requireGroupMember || requireGroupMember

  requireService()
  const user = await getUser(telegramUser)
  const group = await checkOwner(user.id, body.groupId, user.role, user.center_id, deps)
  await checkMember(body.studentId, body.groupId, deps)

  const amount = Number(body.amount)
  if (!Number.isFinite(amount) || amount < 0) {
    const err = new Error('amount must be a non-negative number')
    err.status = 400
    throw err
  }
  const roundedAmount = Math.round(amount)

  const { month, year } = getCurrentPeriod()

  const { data: existingPayment, error: lookupErr } = await supabaseClient
    .from('payments')
    .select('id, status, paid_amount')
    .eq('student_id', body.studentId)
    .eq('group_id', body.groupId)
    .eq('period_month', month)
    .eq('period_year', year)
    .maybeSingle()

  if (lookupErr) throw lookupErr

  if (existingPayment) {
    if (existingPayment.status === 'paid') {
      const err = new Error('Cannot change amount of an already paid payment')
      err.status = 409
      err.code = 'PAYMENT_ALREADY_PAID'
      throw err
    }
    const existingPaid = Number(existingPayment.paid_amount) || 0
    if (roundedAmount < existingPaid) {
      const err = new Error('amount cannot be lower than already paid_amount')
      err.status = 400
      throw err
    }
    const { data: updated, error } = await supabaseClient
      .from('payments')
      .update({ amount: roundedAmount })
      .eq('id', existingPayment.id)
      .neq('status', 'paid')
      .select('id')
      .maybeSingle()
    if (error) throw error
    if (!updated) {
      const err = new Error('Payment was already marked paid')
      err.status = 409
      err.code = 'PAYMENT_ALREADY_PAID'
      throw err
    }
  } else {
    const { error } = await supabaseClient.from('payments').insert({
      student_id: body.studentId,
      group_id: body.groupId,
      teacher_id: group.teacher_id,
      amount: roundedAmount,
      paid_amount: 0,
      period_month: month,
      period_year: year,
      status: 'unpaid',
    })
    if (error) {
      if (error.code === '23505') {
        const err = new Error('Payment already exists for this period')
        err.status = 409
        throw err
      }
      throw error
    }
  }

  return { ok: true }
}

export async function handleStudentClaimConflictCheck(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const checkManaged = deps.requireStudentManagedByUser || requireStudentManagedByUser

  requireService()
  const user = await getUser(telegramUser)
  requireStaff(user)
  const centerId = requireCenterId(user)
  await checkManaged(user, body.studentId, deps)

  const { data: student, error } = await supabaseClient
    .from('users')
    .select('id, telegram_id, role, deactivated_at, first_name, last_name')
    .eq('id', body.studentId)
    .maybeSingle()
  if (error) throw error
  if (!student || student.role !== 'student') {
    const err = new Error('Student not found')
    err.status = 404
    throw err
  }

  const reasons = []
  if (student.deactivated_at) reasons.push('deactivated')
  if (student.telegram_id != null) reasons.push('already_linked')

  // Only check conflicts inside the caller's own center to prevent cross-center telegramId enumeration.
  if (body.telegramId) {
    const { data: existing, error: existingErr } = await supabaseClient
      .from('users')
      .select('id, role, center_id, telegram_id, deactivated_at')
      .eq('telegram_id', body.telegramId)
      .maybeSingle()
    if (existingErr) throw existingErr
    if (existing && existing.id !== student.id) {
      let inSameCenter = existing.center_id === centerId
      if (!inSameCenter) {
        const { data: existingMemberships, error: memErr } = await supabaseClient
          .from('group_members')
          .select('group:groups!inner(center_id)')
          .eq('student_id', existing.id)
        if (memErr) throw memErr
        inSameCenter = (existingMemberships || []).some((m) => m.group?.center_id === centerId)
      }
      if (inSameCenter) reasons.push('telegram_taken')
    }
  }

  return {
    ok: true,
    conflict: reasons.length > 0,
    reasons,
    student: {
      id: student.id,
      linked: student.telegram_id != null,
    },
  }
}

export async function handleStudentUnlink(telegramUser, body = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const checkManaged = deps.requireStudentManagedByUser || requireStudentManagedByUser

  requireService()
  const user = await getUser(telegramUser)
  requireStaff(user)
  const centerId = requireCenterId(user)
  await checkManaged(user, body.studentId, deps)

  const { data: student, error } = await supabaseClient
    .from('users')
    .select('id, telegram_id, username, photo_url, role, deactivated_at, first_name, last_name')
    .eq('id', body.studentId)
    .maybeSingle()
  if (error) throw error
  if (!student || student.role !== 'student') {
    const err = new Error('Student not found')
    err.status = 404
    throw err
  }
  if (student.deactivated_at) {
    const err = new Error('Cannot unlink a deactivated student')
    err.status = 409
    throw err
  }

  // Prevent locking a student out of another center when unlinking their shared users row.
  const { data: memberships, error: memErr } = await supabaseClient
    .from('group_members')
    .select('group:groups!inner(id, center_id)')
    .eq('student_id', student.id)
  if (memErr) throw memErr
  const hasOtherCenterMembership = (memberships || []).some(
    (m) => m.group?.center_id && m.group.center_id !== centerId
  )
  if (hasOtherCenterMembership) {
    const err = new Error('Cannot unlink student account that is also enrolled in another center')
    err.status = 409
    err.code = 'STUDENT_LINKED_OTHER_CENTER'
    throw err
  }

  const { data: updated, error: updateError } = await supabaseClient
    .from('users')
    .update({
      telegram_id: null,
      username: null,
      photo_url: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', student.id)
    .eq('role', 'student')
    .is('deactivated_at', null)
    .select('id, telegram_id, first_name, last_name, role')
    .maybeSingle()
  if (updateError) throw updateError
  if (!updated) {
    const err = new Error('Failed to unlink student')
    err.status = 409
    throw err
  }

  const claimToken = randomBytes(24).toString('base64url')
  const claimExpiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()
  const { error: tokenError } = await supabaseClient
    .from('student_claim_tokens')
    .insert({
      token: claimToken,
      student_id: student.id,
      center_id: centerId,
      created_by: user.id,
      expires_at: claimExpiresAt,
    })
  if (tokenError) {
    const { error: rollbackError } = await supabaseClient
      .from('users')
      .update({
        telegram_id: student.telegram_id,
        username: student.username ?? null,
        photo_url: student.photo_url ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', student.id)
      .eq('role', 'student')
      .is('telegram_id', null)
    if (rollbackError) {
      console.error('Failed to roll back student unlink after claim token insert error:', rollbackError?.message || rollbackError)
    }
    throw tokenError
  }

  const botUsername = (config.BOT_USERNAME || '').replace(/^@/, '')
  const claimLink = botUsername
    ? `https://t.me/${botUsername}?start=claim_${claimToken}`
    : null

  return {
    ok: true,
    unlinked: true,
    student: {
      id: updated.id,
      telegram_id: null,
      name: buildStudentName(updated.first_name, updated.last_name),
    },
    claimToken,
    claimExpiresAt,
    claimLink,
  }
}

// ─── Session API ───────────────────────────────────────────



