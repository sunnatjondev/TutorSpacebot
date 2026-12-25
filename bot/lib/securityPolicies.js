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

export function filterGroupIdsForParentCenter(memberships, centerId) {
  if (!centerId) return (memberships || []).map((m) => m.group_id)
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