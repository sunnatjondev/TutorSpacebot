import { randomBytes } from 'node:crypto'
import { supabase, requireServiceSupabase, requireUserRow, requireCenterId, requireGroupOwner, requireSessionOwner, requireGroupMember } from '../db.js'
import { normalizeOptionalText, getCurrentPeriod, generateInviteToken, buildStudentName } from '../helpers.js'
import { config } from '../config.js'
import { getBot } from '../bot.js'
import { t } from '../i18n.js'
import { assertCanAddGroup, assertCanAddStudent } from './subscriptionService.js'

export async function handleGroupCreate(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)

  if (user.role !== 'teacher' && user.role !== 'admin') {
    const err = new Error('Only teachers and administrators can create groups')
    err.status = 403
    throw err
  }
  const centerId = requireCenterId(user)
  await assertCanAddGroup(centerId)

  if (!body.name || !body.name.trim()) throw new Error('Group name is required')

  let assignedTeacherId = user.id
  if (user.role === 'admin' && body.teacherId) {
    const { data: targetTeacher } = await supabase
      .from('users')
      .select('id')
      .eq('id', body.teacherId)
      .eq('center_id', centerId)
      .in('role', ['teacher', 'admin'])
      .maybeSingle()
    if (!targetTeacher) {
      const err = new Error('Teacher not found in your center')
      err.status = 404
      throw err
    }
    assignedTeacherId = targetTeacher.id
  }

  let validRoomId = null
  if (body.roomId) {
    const { data: room } = await supabase
      .from('rooms')
      .select('id')
      .eq('id', body.roomId)
      .eq('center_id', centerId)
      .maybeSingle()
    if (!room) {
      const err = new Error('Room not found in your center')
      err.status = 404
      throw err
    }
    validRoomId = room.id
  }

  const { data, error } = await supabase
    .from('groups')
    .insert({
      center_id: centerId,
      name: body.name.trim(),
      subject: body.subject || null,
      teacher_id: assignedTeacherId,
      room_id: validRoomId,
      price_per_month: Number(body.price_per_month) || 0,
      billing_day: Number(body.billing_day) || 1,
      color: body.color || 'purple',
      invite_token: generateInviteToken(),
    })
    .select('id, center_id, teacher_id, name, subject, room_id, invite_token, color, created_at')
    .single()

  if (error) throw error
  return { ok: true, group: data }
}

export async function handleGroupDelete(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  await requireGroupOwner(user.id, body.groupId, user.role, user.center_id)

  const { error } = await supabase.from('groups').delete().eq('id', body.groupId)
  if (error) throw error
  return { ok: true }
}

export async function handleGroupUpdate(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const ownedGroup = await requireGroupOwner(user.id, body.groupId, user.role, user.center_id)

  const payload = {}
  if (body.name) payload.name = body.name.trim()
  if (body.subject) payload.subject = body.subject
  if (body.color) payload.color = body.color
  if (body.telegram_group_link !== undefined) payload.telegram_group_link = body.telegram_group_link
  if (body.billing_day !== undefined) payload.billing_day = Number(body.billing_day)
  if (body.price_per_month !== undefined) payload.price_per_month = Number(body.price_per_month)
  if (body.schedule_template !== undefined) payload.schedule_template = body.schedule_template
  if (body.roomId !== undefined) {
    if (body.roomId) {
      const { data: room } = await supabase
        .from('rooms')
        .select('id')
        .eq('id', body.roomId)
        .eq('center_id', ownedGroup.center_id)
        .maybeSingle()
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
    const { data: teacher } = await supabase
      .from('users')
      .select('id')
      .eq('id', body.teacherId)
      .eq('center_id', user.center_id)
      .in('role', ['teacher', 'admin'])
      .maybeSingle()
    if (!teacher) {
      const err = new Error('Teacher not found in your center')
      err.status = 404
      throw err
    }
    payload.teacher_id = teacher.id
  }

  const { data, error } = await supabase
    .from('groups')
    .update(payload)
    .eq('id', body.groupId)
    .select('id, center_id, teacher_id, name, subject, color, telegram_group_link, billing_day, price_per_month, schedule_template, room_id, invite_token, created_at')
    .single()

  if (error) throw error
  return { ok: true, group: data }
}

export async function handleGroupDetail(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)

  const groupId = body.groupId
  await requireGroupOwner(user.id, groupId, user.role, user.center_id)

  const [
    { data: group, error: groupError },
    { data: memberships, error: membershipsError },
    { data: paymentRows, error: paymentsError },
  ] = await Promise.all([
    supabase
      .from('groups')
      .select('id, name, subject, color, room_id, telegram_group_link, billing_day, price_per_month, schedule_template, invite_token, group_members(count)')
      .eq('id', groupId)
      .maybeSingle(),
    supabase
      .from('group_members')
      .select('id, student_id, joined_at, student:users(id, telegram_id, first_name, last_name, username, photo_url)')
      .eq('group_id', groupId),
    supabase
      .from('payments')
      .select('id, student_id, amount, status, created_at')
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
      status: payment?.status || 'unpaid',
      payment_id: payment?.id || null,
      joined_at: m.joined_at,
    }
  })

  return { ok: true, group, students }
}

export async function handleGroupHomework(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  await requireGroupOwner(user.id, body.groupId, user.role, user.center_id)

  const { data, error } = await supabase
    .from('homework')
    .select('id, title, due_at, description, created_at, homework_submissions(status)')
    .eq('group_id', body.groupId)
    .order('created_at', { ascending: false })

  if (error) throw error

  const homework = (data || []).map(item => {
    const submissions = item.homework_submissions || []
    const doneCount = submissions.filter(s => s.status === 'done' || s.status === 'graded').length
    return {
      id: item.id,
      title: item.title,
      due_at: item.due_at,
      description: item.description,
      created_at: item.created_at,
      doneCount,
      totalCount: submissions.length
    }
  })

  return { ok: true, homework }
}

export async function handleGroupHomeworkDelete(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)

  const { data: homework } = await supabase
    .from('homework')
    .select('group_id, groups(teacher_id, center_id)')
    .eq('id', body.homeworkId)
    .single()

  const isSameCenterAdmin = user.role === 'admin' && user.center_id && homework?.groups?.center_id === user.center_id
  if (!homework || (!isSameCenterAdmin && homework.groups?.teacher_id !== user.id)) {
    const err = new Error('Homework not found or unauthorized')
    err.status = 403
    throw err
  }

  const { error } = await supabase.from('homework').delete().eq('id', body.homeworkId)
  if (error) throw error
  return { ok: true }
}

export async function handleHomeworkCreate(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  await requireGroupOwner(user.id, body.groupId, user.role, user.center_id)

  const { data, error } = await supabase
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

  // Query group members to create submissions
  const { data: members, error: membersError } = await supabase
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
    const { error: subError } = await supabase.from('homework_submissions').insert(submissions)
    if (subError) throw subError
  }

  return { ok: true, homework: data }
}

export async function handleAttendanceSave(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const session = await requireSessionOwner(user.id, body.sessionId, user.role, user.center_id)
  await requireGroupMember(body.studentId, session.group_id)

  const { error } = await supabase
    .from('attendance')
    .upsert(
      { session_id: body.sessionId, student_id: body.studentId, present: body.present },
      { onConflict: 'session_id,student_id' }
    )

  if (error) throw error

  // If the student is marked absent, notify parents
  if (!body.present) {
    try {
      const [
        { data: groupData },
        { data: studentData }
      ] = await Promise.all([
        supabase.from('groups').select('name').eq('id', session.group_id).single(),
        supabase.from('users').select('first_name, last_name').eq('id', body.studentId).single()
      ])

      if (groupData && studentData) {
        const studentName = `${studentData.first_name} ${studentData.last_name || ''}`.trim()
        const groupName = groupData.name

        // Find connected parents
        const { data: groupCenter } = await supabase
          .from('groups')
          .select('center_id')
          .eq('id', session.group_id)
          .maybeSingle()

        let parentRelationsQuery = supabase
          .from('parent_relations')
          .select('parent:users!parent_id(telegram_id, language)')
          .eq('student_id', body.studentId)

        if (groupCenter?.center_id) {
          parentRelationsQuery = parentRelationsQuery.eq('center_id', groupCenter.center_id)
        }

        const { data: parents } = await parentRelationsQuery

        const bot = getBot()
        if (bot && parents && parents.length > 0) {
          for (const p of parents) {
            const parentUser = p.parent
            if (parentUser?.telegram_id) {
              const lang = parentUser.language || 'uz'
              const message = t(lang, 'parent_absent_alert', studentName, groupName)
              bot.sendMessage(parentUser.telegram_id, message, { parse_mode: 'HTML' }).catch(() => {})
            }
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
  if (!normalizedName) throw new Error("Talaba ismi kerak")

  const normalizedGroupIds = Array.from(new Set((body.groupIds || []).filter(Boolean)))
  if (!normalizedGroupIds.length) throw new Error('Kamida bitta guruh tanlang.')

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
  const amount = Number(body.monthlyRate) || 0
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
    p_monthly_rate: amount,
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
    throw new Error(`Talabani yaratib bo'lmadi: ${rpcError.message}`)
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
      amount,
      status: 'unpaid',
    },
    groupIds: rpcResult?.group_ids || normalizedGroupIds,
    primaryGroupId: (rpcResult?.group_ids || normalizedGroupIds)[0],
    claimToken: savedClaimToken,
    claimExpiresAt: savedClaimExpiresAt,
    claimLink,
  }
}

export async function handleStudentRemove(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  await requireGroupOwner(user.id, body.groupId, user.role, user.center_id)

  const { error: memberError } = await supabase
    .from('group_members')
    .delete()
    .eq('group_id', body.groupId)
    .eq('student_id', body.studentId)

  if (memberError) throw memberError

  // Clean up unpaid payments
  await supabase
    .from('payments')
    .delete()
    .eq('group_id', body.groupId)
    .eq('student_id', body.studentId)
    .eq('status', 'unpaid')

  return { ok: true }
}

export async function handleStudentRate(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const group = await requireGroupOwner(user.id, body.groupId, user.role, user.center_id)
  await requireGroupMember(body.studentId, body.groupId)

  const { month, year } = getCurrentPeriod()

  const { data: existingPayment } = await supabase
    .from('payments')
    .select('id')
    .eq('student_id', body.studentId)
    .eq('group_id', body.groupId)
    .eq('period_month', month)
    .eq('period_year', year)
    .maybeSingle()

  if (existingPayment) {
    const { error } = await supabase.from('payments').update({ amount: body.amount }).eq('id', existingPayment.id)
    if (error) throw error
  } else {
    const { error } = await supabase.from('payments').insert({
      student_id: body.studentId,
      group_id: body.groupId,
      teacher_id: group.teacher_id,
      amount: body.amount,
      period_month: month,
      period_year: year,
      status: 'unpaid',
    })
    if (error) throw error
  }

  return { ok: true }
}

// ─── Session API ───────────────────────────────────────────


