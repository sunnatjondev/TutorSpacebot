/**
 * Pure policy helpers — unit-tested without Supabase.
 */

export function rejectRegisteredStudentBinding(contactNormalized, lookedUpUser) {
  if (!lookedUpUser) return null
  if (lookedUpUser.telegram_id != null && String(lookedUpUser.telegram_id).length > 0) {
    return {
      code: 'registered_student_requires_invite',
      message: 'This Telegram user must join via a group invite link or claim their own manual profile.',
    }
  }
  if (contactNormalized && /^\d+$/.test(contactNormalized)) {
    return {
      code: 'registered_student_requires_invite',
      message: 'Cannot attach by Telegram ID. Use a group invite or student claim link.',
    }
  }
  if (contactNormalized && lookedUpUser.username) {
    return {
      code: 'registered_student_requires_invite',
      message: 'Cannot attach by username. Use a group invite or student claim link.',
    }
  }
  return null
}

/**
 * Filters student group memberships for a scope.
 * - For parents (`allowAllWhenNull = false`), a missing/null centerId NEVER grants cross-center access (returns []).
 * - For student self-access (`allowAllWhenNull = true`), returns all enrolled group IDs.
 */
export function filterGroupIdsForParentCenter(memberships, centerId, options = {}) {
  const { allowAllWhenNull = false } = options
  if (!centerId) {
    if (allowAllWhenNull) return (memberships || []).map((m) => m.group_id)
    return []
  }
  return (memberships || [])
    .filter((m) => m.group?.center_id === centerId)
    .map((m) => m.group_id)
}

export function resolveAccountDeletionMode({
  role,
  ownsCenterIds,
  teachesGroupIds,
  transferOwnerId,
  confirmDeleteCenter,
}) {
  if ((ownsCenterIds || []).length > 0) {
    if (transferOwnerId) return { mode: 'transfer_center', ownsCenterIds }
    if (confirmDeleteCenter === true) return { mode: 'delete_centers_explicit', ownsCenterIds }
    return {
      mode: 'blocked',
      code: 'center_owner_delete_requires_transfer_or_confirm',
      status: 400,
    }
  }

  if ((role === 'teacher' || role === 'admin') && (teachesGroupIds || []).length > 0) {
    return { mode: 'deactivate_teacher' }
  }

  return { mode: 'delete_personal' }
}

/**
 * Checks whether a user can submit/cancel/act on a center billing transaction.
 * Rejects deactivated users and cross-center actors.
 */
export function canActOnBillingTransaction(userRow, tx) {
  if (!userRow || userRow.deactivated_at || !tx) return false
  if (tx.requested_by && tx.requested_by === userRow.id) return true
  if (tx.teacher_id && tx.teacher_id === userRow.id) return true
  if (userRow.role === 'admin' && userRow.center_id && tx.center_id && userRow.center_id === tx.center_id) {
    return true
  }
  return false
}

/**
 * Guards teacher invite acceptance so existing admins, owners, teachers, students,
 * or parents in other centers/roles cannot be silently overwritten/hijacked.
 */
export function evaluateTeacherInviteAcceptance(userRow, invite) {
  if (!invite?.center_id) {
    return { allowed: false, code: 'invalid_invite' }
  }
  if (userRow?.deactivated_at) {
    return { allowed: false, code: 'account_deactivated' }
  }
  if (!userRow || !userRow.role) {
    return { allowed: true, roleOverride: { role: 'teacher' } }
  }
  if (userRow.role === 'admin' && userRow.center_id === invite.center_id) {
    return { allowed: true, roleOverride: {} }
  }
  return { allowed: false, code: 'role_or_center_conflict' }
}