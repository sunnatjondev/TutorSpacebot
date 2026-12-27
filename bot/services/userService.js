import { supabase, requireServiceSupabase, requireUserRow, requireGroupOwner } from '../db.js'
import { resolveAccountDeletionMode } from '../lib/securityPolicies.js'
import { getZonedDayBounds, getZonedMonthBounds, getZonedPeriod } from '../lib/time.js'

export async function handleUserSettings(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)

  const payload = {}
  if (typeof body.lesson_reminders_enabled === 'boolean') payload.lesson_reminders_enabled = body.lesson_reminders_enabled
  if (typeof body.payment_alerts_enabled === 'boolean') payload.payment_alerts_enabled = body.payment_alerts_enabled
  if (typeof body.post_lesson_enabled === 'boolean') payload.post_lesson_enabled = body.post_lesson_enabled

  if (Object.keys(payload).length) {
    const { error } = await supabase.from('users').update(payload).eq('id', user.id)
    if (error) throw error
  }

  return { ok: true }
}

async function deleteRows(db, table, column, value, options = {}) {
  const { optional = false } = options
  const { error } = await db.from(table).delete().eq(column, value)
  if (!error) return

  const missingTable = error.code === '42P01' || /does not exist/i.test(error.message || '')
  if (optional && missingTable) {
    console.warn(`Skipping missing optional table ${table} during account deletion`)
    return
  }
  throw error
}

async function deactivateTeachingAccount(db, userRow) {
  // Note: teacher_invites has no created_by column; only claimed_by exists in schema.
  await deleteRows(db, 'teacher_invites', 'claimed_by', userRow.id, { optional: true })

  const { error } = await db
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

async function deletePersonalUserData(db, user, options = {}) {
  const { preserveCenterBillingIds = [] } = options
  const { data: ownedGroups, error: ownedGroupsError } = await db
    .from('groups')
    .select('id')
    .eq('teacher_id', user.id)
  if (ownedGroupsError) throw ownedGroupsError

  if ((ownedGroups || []).length > 0) {
    throw new Error('Account has teaching history; use deactivation instead of deletion')
  }

  await deleteRows(db, 'salary_payouts', 'teacher_id', user.id, { optional: true })
  await deleteRows(db, 'teacher_invites', 'claimed_by', user.id, { optional: true })

  // Preserve financial history and active subscriptions for transferred centers by reassigning teacher_id/requested_by to null (or new owner) instead of deleting.
  if (preserveCenterBillingIds.length === 0) {
    await deleteRows(db, 'billing_transactions', 'teacher_id', user.id, { optional: true })
    await deleteRows(db, 'billing_transactions', 'requested_by', user.id, { optional: true })
    await deleteRows(db, 'subscriptions', 'teacher_id', user.id, { optional: true })
  }

  await deleteRows(db, 'student_badges', 'student_id', user.id, { optional: true })
  await deleteRows(db, 'parent_relations', 'parent_id', user.id, { optional: true })
  await deleteRows(db, 'parent_relations', 'student_id', user.id, { optional: true })
  await deleteRows(db, 'homework_submissions', 'student_id', user.id)
  await deleteRows(db, 'attendance', 'student_id', user.id)
  await deleteRows(db, 'group_members', 'student_id', user.id)
  await deleteRows(db, 'payments', 'student_id', user.id)

  const { error } = await db.from('users').delete().eq('id', user.id)
  if (error) throw error
  return { ok: true, deleted: true }
}

export async function handleUserDelete(telegramUser, body = {}, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow

  requireService()
  const user = await getUser(telegramUser)

  const [
    { data: ownedCenters, error: centersError },
    { data: taughtGroups, error: groupsError },
  ] = await Promise.all([
    db.from('centers').select('id').eq('owner_id', user.id),
    db.from('groups').select('id').eq('teacher_id', user.id),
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
    if (ownedCenterIds.length > 1) {
      const err = new Error('Multiple owned centers require transferring or deleting each center explicitly before account deletion')
      err.status = 400
      err.code = 'multiple_centers_owned'
      throw err
    }

    const centerId = ownedCenterIds[0]
    const { data: nextOwner, error: ownerError } = await db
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
    if (nextOwner.id === user.id) {
      const err = new Error('Cannot transfer center ownership to yourself')
      err.status = 400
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

    const nowIso = new Date().toISOString()
    const { data: transferredCenter, error: transferError } = await db
      .from('centers')
      .update({ owner_id: nextOwner.id, updated_at: nowIso })
      .eq('id', centerId)
      .eq('owner_id', user.id)
      .select('id')
      .maybeSingle()

    if (transferError) throw transferError
    if (!transferredCenter) {
      const err = new Error('Center ownership changed concurrently; please retry')
      err.status = 409
      throw err
    }

    // Promote new owner to admin so they can manage billing & staff.
    if (nextOwner.role !== 'admin') {
      const { error: promoteError } = await db
        .from('users')
        .update({ role: 'admin', updated_at: nowIso })
        .eq('id', nextOwner.id)
        .eq('center_id', centerId)
      if (promoteError) throw promoteError
    }

    // Reassign subscriptions and billing_transactions for the transferred center to the new owner
    // so deleting the previous owner never cascades or wipes the center's subscription or audit log.
    const { error: subReassignError } = await db
      .from('subscriptions')
      .update({ teacher_id: nextOwner.id, updated_at: nowIso })
      .eq('center_id', centerId)
    if (subReassignError) throw subReassignError

    const { error: txTeacherReassignError } = await db
      .from('billing_transactions')
      .update({ teacher_id: nextOwner.id })
      .eq('center_id', centerId)
      .eq('teacher_id', user.id)
    if (txTeacherReassignError) throw txTeacherReassignError

    const { error: txReqReassignError } = await db
      .from('billing_transactions')
      .update({ requested_by: nextOwner.id })
      .eq('center_id', centerId)
      .eq('requested_by', user.id)
    if (txReqReassignError) throw txReqReassignError

    if (teachesGroupIds.length) {
      return deactivateTeachingAccount(db, user)
    }
    return deletePersonalUserData(db, user, { preserveCenterBillingIds: [centerId] })
  }

  if (decision.mode === 'delete_centers_explicit') {
    for (const centerId of ownedCenterIds) {
      const { error: centerDeleteError } = await db.from('centers').delete().eq('id', centerId)
      if (centerDeleteError) throw centerDeleteError
    }
    if (teachesGroupIds.length) {
      return deactivateTeachingAccount(db, user)
    }
    return deletePersonalUserData(db, user)
  }

  if (decision.mode === 'deactivate_teacher') {
    return deactivateTeachingAccount(db, user)
  }

  return deletePersonalUserData(db, user)
}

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
    const startBounds = getZonedDayBounds(new Date(body.startDate))
    const endBounds = getZonedDayBounds(new Date(body.endDate))
    query = query.gte('scheduled_at', startBounds.startIso).lte('scheduled_at', endBounds.endIso)
  } else if (body.date) {
    const bounds = getZonedDayBounds(new Date(body.date))
    query = query.gte('scheduled_at', bounds.startIso).lte('scheduled_at', bounds.endIso)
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
  const { month, year } = getZonedPeriod(now)
  const { startIso, end } = getZonedMonthBounds(year, month)
  const attendanceEndIso = (now < end ? now : end).toISOString()

  const { data: monthSessions, error } = await supabase
    .from('sessions')
    .select('id, attendance(present)')
    .eq('group_id', body.groupId)
    .gte('scheduled_at', startIso)
    .lte('scheduled_at', attendanceEndIso)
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