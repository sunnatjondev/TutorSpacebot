import { randomBytes } from 'node:crypto'
import { supabase, requireServiceSupabase, requireUserRow, requireCenterId, requireStudentManagedByUser } from '../db.js'
import { autoCompleteExpiredSessions } from './sessionService.js'
import { resolveParentStudentScope, fetchStudentGroupIdsForScope } from '../lib/parentScope.js'

async function resolveTargetStudent(currentUser, requestedStudentId = null) {
  if (currentUser.role === 'parent') {
    return resolveParentStudentScope(currentUser, requestedStudentId)
  }
  if (currentUser.role === 'student' && requestedStudentId && requestedStudentId !== currentUser.id) {
    throw new Error('Unauthorized')
  }
  if (requestedStudentId && requestedStudentId !== currentUser.id) {
    if (currentUser.role === 'teacher' || currentUser.role === 'admin') {
      await requireStudentManagedByUser(currentUser, requestedStudentId)
      return { studentId: requestedStudentId, centerId: currentUser.center_id || null }
    }
    throw new Error('Unauthorized')
  }
  return { studentId: currentUser.id, centerId: null }
}

export function resolveParentInviteCenter({ role, userId, userCenterId, memberships, requestedCenterId = null, requestedGroupId = null }) {
  const validMemberships = (memberships || []).filter((row) => row?.group)

  if (role === 'admin') {
    if (!userCenterId) {
      const err = new Error('Center context is required for parent invitations')
      err.status = 400
      err.code = 'CENTER_CONTEXT_REQUIRED'
      throw err
    }
    if (requestedCenterId && requestedCenterId !== userCenterId) {
      const err = new Error('Forbidden: requested center does not match your center')
      err.status = 403
      throw err
    }
    if (requestedGroupId) {
      const matched = validMemberships.find(
        (row) => row.group.id === requestedGroupId && row.group.center_id === userCenterId
      )
      if (!matched) {
        const err = new Error('Forbidden: student is not in that group in your center')
        err.status = 403
        throw err
      }
    }
    return userCenterId
  }

  if (role === 'teacher') {
    const teacherGroups = validMemberships.filter(
      (row) => row.group.teacher_id === userId && (!userCenterId || row.group.center_id === userCenterId)
    )
    if (!teacherGroups.length) {
      const err = new Error('Forbidden: student is not in your groups or center')
      err.status = 403
      throw err
    }

    let scoped = teacherGroups
    if (requestedGroupId) {
      scoped = scoped.filter((row) => row.group.id === requestedGroupId)
      if (!scoped.length) {
        const err = new Error('Forbidden: student is not in your group')
        err.status = 403
        throw err
      }
    }
    if (requestedCenterId) {
      scoped = scoped.filter((row) => row.group.center_id === requestedCenterId)
      if (!scoped.length) {
        const err = new Error('Forbidden: requested center does not match your groups')
        err.status = 403
        throw err
      }
    }

    const centerIds = Array.from(new Set(scoped.map((row) => row.group.center_id).filter(Boolean)))
    if (!centerIds.length) {
      const err = new Error('Forbidden: group is missing center assignment')
      err.status = 403
      throw err
    }
    if (centerIds.length > 1) {
      const err = new Error('Multiple centers found; please specify centerId or groupId')
      err.status = 400
      err.code = 'CENTER_SELECTION_REQUIRED'
      throw err
    }
    return centerIds[0]
  }

  if (role === 'student') {
    if (!validMemberships.length) {
      const err = new Error('Center context is required for parent invitations')
      err.status = 400
      err.code = 'CENTER_CONTEXT_REQUIRED'
      throw err
    }

    if (requestedGroupId) {
      const matched = validMemberships.find((row) => row.group.id === requestedGroupId)
      if (!matched) {
        const err = new Error('Forbidden: student is not a member of this group')
        err.status = 403
        throw err
      }
      if (!matched.group.center_id) {
        const err = new Error('Center context is required for parent invitations')
        err.status = 400
        err.code = 'CENTER_CONTEXT_REQUIRED'
        throw err
      }
      if (requestedCenterId && matched.group.center_id !== requestedCenterId) {
        const err = new Error('Forbidden: group does not belong to the requested center')
        err.status = 403
        throw err
      }
      return matched.group.center_id
    }

    if (requestedCenterId) {
      const matched = validMemberships.find((row) => row.group.center_id === requestedCenterId)
      if (!matched) {
        const err = new Error('Forbidden: student does not belong to the requested center')
        err.status = 403
        throw err
      }
      return requestedCenterId
    }

    const centerIds = Array.from(new Set(validMemberships.map((row) => row.group.center_id).filter(Boolean)))
    if (!centerIds.length) {
      const err = new Error('Center context is required for parent invitations')
      err.status = 400
      err.code = 'CENTER_CONTEXT_REQUIRED'
      throw err
    }
    if (centerIds.length > 1) {
      const err = new Error('Multiple centers found for student; please specify centerId or groupId')
      err.status = 400
      err.code = 'CENTER_SELECTION_REQUIRED'
      throw err
    }
    return centerIds[0]
  }

  const err = new Error('Unauthorized to invite a parent for this student')
  err.status = 403
  throw err
}

export async function handleParentInviteCreate(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const requireManagedStudent = deps.requireStudentManagedByUser || requireStudentManagedByUser

  requireService()
  const user = await getUser(telegramUser)
  const studentId = body?.studentId || user.id
  const requestedCenterId = body?.centerId || null
  const requestedGroupId = body?.groupId || null

  if (user.role === 'parent') {
    const err = new Error('Parents cannot create parent invitations')
    err.status = 403
    throw err
  }

  if (studentId !== user.id) {
    if (user.role !== 'teacher' && user.role !== 'admin') {
      const err = new Error('Unauthorized to invite a parent for this student')
      err.status = 403
      throw err
    }
    await requireManagedStudent(user, studentId)
  } else if (user.role !== 'student') {
    const err = new Error('Only students can create their own parent invitation')
    err.status = 403
    throw err
  }

  const { data: student, error: studentError } = await supabaseClient
    .from('users')
    .select('id, role')
    .eq('id', studentId)
    .maybeSingle()
  if (studentError) throw studentError
  if (!student || student.role !== 'student') {
    const err = new Error('Student not found')
    err.status = 404
    throw err
  }

  const { data: memberships, error: membershipsError } = await supabaseClient
    .from('group_members')
    .select('group:groups!inner(id, center_id, teacher_id)')
    .eq('student_id', studentId)
  if (membershipsError) throw membershipsError

  const inviteCenterId = resolveParentInviteCenter({
    role: user.role,
    userId: user.id,
    userCenterId: user.role === 'admin' ? requireCenterId(user) : (user.center_id || null),
    memberships,
    requestedCenterId,
    requestedGroupId,
  })

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  const token = randomBytes(32).toString('base64url')
  const { error } = await supabaseClient.from('parent_invites').insert({
    token,
    student_id: studentId,
    center_id: inviteCenterId,
    created_by: user.id,
    expires_at: expiresAt,
  })
  if (error) throw error

  return { ok: true, token, expiresAt, centerId: inviteCenterId }
}
export async function handleParentChildren(telegramUser) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)

  if (user.role !== 'parent') {
    throw new Error('Only parents can access this endpoint')
  }

  const { data: relations, error } = await supabase
    .from('parent_relations')
    .select(`
      center_id,
      student:users!student_id(id, first_name, last_name, telegram_id, username, photo_url)
    `)
    .eq('parent_id', user.id)

  if (error) throw error

  const children = (relations || [])
    .filter((r) => r.student)
    .map((r) => ({
      ...r.student,
      center_id: r.center_id || null,
      relationKey: `${r.student.id}:${r.center_id || 'legacy'}`,
    }))
  return { ok: true, children }
}

export async function handleStudentDashboard(telegramUser, body) {
  requireServiceSupabase()
  await autoCompleteExpiredSessions(supabase)
  const user = await requireUserRow(telegramUser)
  const { studentId: targetStudentId, centerId } = await resolveTargetStudent(user, body?.studentId)
  const groupIds = await fetchStudentGroupIdsForScope(targetStudentId, centerId)

  let payRes = { data: [], error: null }
  let hwRes = { data: [], error: null }
  let attRes = { data: [], error: null }

  if (groupIds.length) {
    ;[hwRes, payRes] = await Promise.all([
      supabase
        .from('homework_submissions')
        .select('status, homework(due_at, group_id)')
        .eq('student_id', targetStudentId)
        .eq('status', 'pending'),
      supabase
        .from('payments')
        .select('amount, group_id')
        .eq('student_id', targetStudentId)
        .in('status', ['unpaid', 'partial'])
        .in('group_id', groupIds),
    ])

    const { data: scopedSessions, error: sessionsError } = await supabase
      .from('sessions')
      .select('id')
      .in('group_id', groupIds)
    if (sessionsError) throw sessionsError
    const sessionIds = (scopedSessions || []).map((s) => s.id)
    if (sessionIds.length) {
      attRes = await supabase
        .from('attendance')
        .select('present')
        .eq('student_id', targetStudentId)
        .in('session_id', sessionIds)
    }
  }

  if (hwRes.error) throw hwRes.error
  if (payRes.error) throw payRes.error
  if (attRes.error) throw attRes.error

  const groupIdSet = new Set(groupIds)
  hwRes = {
    data: (hwRes.data || []).filter((row) => groupIdSet.has(row.homework?.group_id)),
    error: null,
  }
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60000).toISOString()
  const nextLessonRes = groupIds.length
    ? await supabase
        .from('sessions')
        .select('scheduled_at, duration_min, group:groups(name, subject, teacher:users!groups_teacher_id_fkey(first_name, last_name))')
        .in('group_id', groupIds)
        .neq('status', 'done')
        .gte('scheduled_at', twoHoursAgo)
        .order('scheduled_at')
        .limit(1)
    : { data: [], error: null }

  if (nextLessonRes.error) throw nextLessonRes.error

  const homework = hwRes.data || []
  const now = new Date()
  const overdue = homework.filter((i) => i.homework?.due_at && new Date(i.homework.due_at) < now).length
  const balance = -(payRes.data || []).reduce((sum, p) => sum + (p.amount || 0), 0)
  const attendanceRows = attRes.data || []
  const attendance = attendanceRows.length
    ? Math.round((attendanceRows.filter((i) => i.present).length / attendanceRows.length) * 100)
    : 0

  return {
    ok: true,
    homeworkCount: homework.length,
    homeworkOverdue: overdue,
    balance,
    attendance,
    nextLesson: nextLessonRes.data?.[0] || null,
  }
}

export async function handleStudentGroups(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const { studentId: targetStudentId, centerId } = await resolveTargetStudent(user, body?.studentId)
  const groupIds = await fetchStudentGroupIdsForScope(targetStudentId, centerId)
  if (!groupIds.length) return { ok: true, groups: [] }

  const { data, error } = await supabase
    .from('group_members')
    .select(`
      group:groups(
        id, name, subject, telegram_group_link, color, center_id,
        teacher:users!groups_teacher_id_fkey(first_name, last_name),
        group_members(count),
        sessions(id, scheduled_at, status)
      )
    `)
    .eq('student_id', targetStudentId)
    .in('group_id', groupIds)

  if (error) throw error
  return { ok: true, groups: data || [] }
}

export async function handleStudentPayments(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const { studentId: targetStudentId, centerId } = await resolveTargetStudent(user, body?.studentId)
  const groupIds = await fetchStudentGroupIdsForScope(targetStudentId, centerId)
  if (!groupIds.length) return { ok: true, payments: [] }

  const { data, error } = await supabase
    .from('payments')
    .select(`
      id, student_id, teacher_id, group_id, amount, status, method,
      period_year, period_month, note, paid_at, created_at,
      group:groups(name, subject, center_id),
      teacher:users!payments_teacher_id_fkey(username, telegram_id)
    `)
    .eq('student_id', targetStudentId)
    .in('group_id', groupIds)
    .order('created_at', { ascending: false })

  if (error) throw error
  return { ok: true, payments: data || [] }
}

export async function handleStudentSchedule(telegramUser, body) {
  requireServiceSupabase()
  await autoCompleteExpiredSessions(supabase)
  const user = await requireUserRow(telegramUser)
  const { studentId: targetStudentId, centerId } = await resolveTargetStudent(user, body?.studentId)
  const groupIds = await fetchStudentGroupIdsForScope(targetStudentId, centerId)
  if (!groupIds.length) return { ok: true, sessions: [] }

  let query = supabase
    .from('sessions')
    .select(`
      id, group_id, scheduled_at, duration_min, status,
      group:groups(name, subject, teacher:users!groups_teacher_id_fkey(first_name, last_name)),
      attendance(present, student_id)
    `)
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

export async function handleStudentHomework(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const { studentId: targetStudentId, centerId } = await resolveTargetStudent(user, body?.studentId)
  const groupIds = await fetchStudentGroupIdsForScope(targetStudentId, centerId)
  if (!groupIds.length) return { ok: true, homework: [] }

  const { data, error } = await supabase
    .from('homework_submissions')
    .select('id, status, submitted_at, homework(id, title, due_at, description, group_id, group:groups(subject, center_id))')
    .eq('student_id', targetStudentId)

  if (error) throw error
  const groupIdSet = new Set(groupIds)
  const homework = (data || []).filter((row) => groupIdSet.has(row.homework?.group_id))
  return { ok: true, homework }
}

export async function handleStudentHomeworkDone(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)

  // Verify the submission belongs to this student or their parent
  const { data: sub } = await supabase
    .from('homework_submissions')
    .select('student_id')
    .eq('id', body.submissionId)
    .maybeSingle()
  if (!sub) throw new Error('Submission not found')

  if (sub.student_id !== user.id) {
    // If user is a parent, check if they have a relation to this student
    if (user.role === 'parent') {
      const { data: submissionRow } = await supabase
        .from('homework_submissions')
        .select('homework:homework(group:groups(center_id))')
        .eq('id', body.submissionId)
        .maybeSingle()

      let relationQuery = supabase
        .from('parent_relations')
        .select('id')
        .eq('parent_id', user.id)
        .eq('student_id', sub.student_id)

      const groupCenterId = submissionRow?.homework?.group?.center_id
      if (groupCenterId) {
        relationQuery = relationQuery.eq('center_id', groupCenterId)
      }

      const { data: relation } = await relationQuery.maybeSingle()
      if (!relation) throw new Error('Unauthorized')
    } else {
      throw new Error('Unauthorized')
    }
  }

  const { error } = await supabase
    .from('homework_submissions')
    .update({ status: body.done ? 'done' : 'pending', submitted_at: body.done ? new Date().toISOString() : null })
    .eq('id', body.submissionId)

  if (error) throw error
  return { ok: true }
}


// ─── User Settings API ────────────────────────────────────


