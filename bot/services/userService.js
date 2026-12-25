import { supabase, requireServiceSupabase, requireUserRow, requireGroupOwner } from '../db.js'
import { resolveAccountDeletionMode } from '../lib/securityPolicies.js'

export async function handleUserSettings(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)

  const payload = {}
  if (body.lesson_reminders_enabled !== undefined) payload.lesson_reminders_enabled = body.lesson_reminders_enabled
  if (body.payment_alerts_enabled !== undefined) payload.payment_alerts_enabled = body.payment_alerts_enabled

  if (Object.keys(payload).length) {
    const { error } = await supabase.from('users').update(payload).eq('id', user.id)
    if (error) throw error
  }

  return { ok: true }
}

async function deleteRows(table, column, value, options = {}) {
  const { optional = false } = options
  const { error } = await supabase.from(table).delete().eq(column, value)
  if (!error) return

  const missingTable = error.code === '42P01' || /does not exist/i.test(error.message || '')
  if (optional && missingTable) {
    console.warn(`Skipping missing optional table ${table} during account deletion`)
    return
  }
  throw error
}

async function deactivateTeachingAccount(userRow) {
  await deleteRows('teacher_invites', 'created_by', userRow.id, { optional: true })

  const { error } = await supabase
    .from('users')
    .update({
      deactivated_at: new Date().toISOString(),
      telegram_id: null,
      username: null,
      photo_url: null,
      first_name: 'Deleted',
      last_name: 'User',
      lesson_reminders_enabled: false,
      payment_alerts_enabled: false,
      awaiting_receipt_tx_id: null,
      center_id: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', userRow.id)

  if (error) throw error
  return { ok: true, deactivated: true }
}

async function deletePersonalUserData(user) {
  const { data: ownedGroups, error: ownedGroupsError } = await supabase
    .from('groups')
    .select('id')
    .eq('teacher_id', user.id)
  if (ownedGroupsError) throw ownedGroupsError

  const ownedGroupIds = (ownedGroups || []).map((group) => group.id)

  if (ownedGroupIds.length) {
    throw new Error('Account has teaching history; use deactivation instead of deletion')
  }

  await deleteRows('salary_payouts', 'teacher_id', user.id, { optional: true })
  await deleteRows('teacher_invites', 'claimed_by', user.id, { optional: true })
  await deleteRows('billing_transactions', 'teacher_id', user.id, { optional: true })
  await deleteRows('billing_transactions', 'requested_by', user.id, { optional: true })
  await deleteRows('subscriptions', 'teacher_id', user.id, { optional: true })
  await deleteRows('student_badges', 'student_id', user.id, { optional: true })
  await deleteRows('parent_relations', 'parent_id', user.id, { optional: true })
  await deleteRows('parent_relations', 'student_id', user.id, { optional: true })
  await deleteRows('homework_submissions', 'student_id', user.id)
  await deleteRows('attendance', 'student_id', user.id)
  await deleteRows('group_members', 'student_id', user.id)
  await deleteRows('payments', 'student_id', user.id)

  const { error } = await supabase.from('users').delete().eq('id', user.id)
  if (error) throw error
  return { ok: true, deleted: true }
}

export async function handleUserDelete(telegramUser, body = {}) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)

  const [
    { data: ownedCenters, error: centersError },
    { data: taughtGroups, error: groupsError },
  ] = await Promise.all([
    supabase.from('centers').select('id').eq('owner_id', user.id),
    supabase.from('groups').select('id').eq('teacher_id', user.id),
  ])

  if (centersError) throw centersError
  if (groupsError) throw groupsError

  const ownedCenterIds = (ownedCenters || []).map((c) => c.id)
  const teachesGroupIds = (taughtGroups || []).map((g) => g.id)

  const decision = resolveAccountDeletionMode({
    role: user.role,
    ownsCenterIds: ownedCenterIds,
    teachesGroupIds,
    transferOwnerId: body.transferOwnerId,
    confirmDeleteCenter: body.confirmDeleteCenter,
  })

  if (decision.mode === 'blocked') {
    const err = new Error(decision.code)
    err.status = decision.status
    throw err
  }

  if (decision.mode === 'transfer_center') {
    const centerId = ownedCenterIds[0]
    const { data: nextOwner, error: ownerError } = await supabase
      .from('users')
      .select('id, role, center_id, deactivated_at')
      .eq('id', body.transferOwnerId)
      .maybeSingle()

    if (ownerError) throw ownerError
    if (!nextOwner || nextOwner.deactivated_at) {
      const err = new Error('New center owner not found')
      err.status = 404
      throw err
    }
    if (nextOwner.center_id !== centerId) {
      const err = new Error('New owner must belong to the same center')
      err.status = 400
      throw err
    }
    if (!['teacher', 'admin'].includes(nextOwner.role)) {
      const err = new Error('New owner must be a teacher or admin')
      err.status = 400
      throw err
    }

    const { error: transferError } = await supabase
      .from('centers')
      .update({ owner_id: nextOwner.id, updated_at: new Date().toISOString() })
      .eq('id', centerId)
      .eq('owner_id', user.id)

    if (transferError) throw transferError

    if (teachesGroupIds.length) {
      return deactivateTeachingAccount(user)
    }
    return deletePersonalUserData(user)
  }

  if (decision.mode === 'delete_centers_explicit') {
    for (const centerId of ownedCenterIds) {
      const { error: centerDeleteError } = await supabase.from('centers').delete().eq('id', centerId)
      if (centerDeleteError) throw centerDeleteError
    }
    if (teachesGroupIds.length) {
      return deactivateTeachingAccount(user)
    }
    return deletePersonalUserData(user)
  }

  if (decision.mode === 'deactivate_teacher') {
    return deactivateTeachingAccount(user)
  }

  return deletePersonalUserData(user)
}

// Group Attendance Queries

export async function handleGroupDayAttendance(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  await requireGroupOwner(user.id, body.groupId, user.role, user.center_id)

  let query = supabase
    .from('sessions')
    .select('id, notes, scheduled_at, status, attendance(student_id, present)')
    .eq('group_id', body.groupId)
    .neq('status', 'cancelled')
    .order('scheduled_at', { ascending: true })

  if (body.startDate && body.endDate) {
    const startOfDay = new Date(body.startDate)
    startOfDay.setHours(0, 0, 0, 0)
    const endOfDay = new Date(body.endDate)
    endOfDay.setHours(23, 59, 59, 999)
    query = query.gte('scheduled_at', startOfDay.toISOString()).lte('scheduled_at', endOfDay.toISOString())
  } else if (body.date) {
    const startOfDay = new Date(body.date)
    startOfDay.setHours(0, 0, 0, 0)
    const endOfDay = new Date(body.date)
    endOfDay.setHours(23, 59, 59, 999)
    query = query.gte('scheduled_at', startOfDay.toISOString()).lte('scheduled_at', endOfDay.toISOString())
  }

  const { data: sessions, error } = await query

  if (error) throw error
  return { ok: true, sessions: sessions || [] }
}

export async function handleGroupMonthlyStats(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  await requireGroupOwner(user.id, body.groupId, user.role, user.center_id)

  const now = new Date()
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)
  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999)
  const attendanceEnd = now < endOfMonth ? now : endOfMonth

  const { data: monthSessions, error } = await supabase
    .from('sessions')
    .select('id, attendance(present)')
    .eq('group_id', body.groupId)
    .gte('scheduled_at', startOfMonth.toISOString())
    .lte('scheduled_at', attendanceEnd.toISOString())
    .neq('status', 'cancelled')

  if (error) throw error

  let totalAttendanceMarks = 0
  let presentAttendanceMarks = 0
  let monthAbsentCount = 0
  const totalClasses = monthSessions?.length || 0

  monthSessions?.forEach((session) => {
    session.attendance?.forEach((att) => {
      totalAttendanceMarks++
      if (att.present) {
        presentAttendanceMarks++
      } else {
        monthAbsentCount++
      }
    })
  })

  const averageAttendance = totalAttendanceMarks > 0
    ? Math.round((presentAttendanceMarks / totalAttendanceMarks) * 100)
    : 0

  return { ok: true, totalClasses, averageAttendance, monthAbsentCount }
}