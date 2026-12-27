import { supabase } from '../db.js'
import { filterGroupIdsForParentCenter } from './securityPolicies.js'

function createHttpError(message, status, code) {
  const err = new Error(message)
  err.status = status
  if (code) err.code = code
  return err
}

export async function resolveParentStudentScope(parentUser, requestedStudentId, requestedCenterId = null, deps = {}) {
  const db = deps.supabase || supabase
  if (!requestedStudentId) {
    throw createHttpError('studentId is required for parent access', 400, 'STUDENT_ID_REQUIRED')
  }

  let relationQuery = db
    .from('parent_relations')
    .select('id, center_id')
    .eq('parent_id', parentUser.id)
    .eq('student_id', requestedStudentId)

  if (requestedCenterId) {
    relationQuery = relationQuery.eq('center_id', requestedCenterId)
  }

  const { data: relations, error } = await relationQuery
  if (error) throw error

  const scopedRelations = (relations || []).filter((r) => Boolean(r.center_id))
  if (!scopedRelations.length) {
    throw createHttpError('Unauthorized child access', 403, 'UNAUTHORIZED_CHILD')
  }

  const distinctCenters = Array.from(new Set(scopedRelations.map((r) => r.center_id)))
  if (distinctCenters.length > 1) {
    throw createHttpError(
      'Student is linked in multiple centers; centerId is required',
      400,
      'AMBIGUOUS_PARENT_CENTER'
    )
  }

  const relation = scopedRelations[0]
  return {
    studentId: requestedStudentId,
    centerId: relation.center_id,
    relationId: relation.id,
  }
}

export async function fetchStudentGroupIdsForScope(studentId, centerId, options = {}, deps = {}) {
  const db = deps.supabase || supabase
  const { allowAllWhenNull = false } = options
  const { data: memberships, error } = await db
    .from('group_members')
    .select('group_id, group:groups(center_id)')
    .eq('student_id', studentId)

  if (error) throw error
  return filterGroupIdsForParentCenter(memberships || [], centerId, { allowAllWhenNull })
}