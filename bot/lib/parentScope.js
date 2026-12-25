import { supabase } from '../db.js'
import { filterGroupIdsForParentCenter } from './securityPolicies.js'

export async function resolveParentStudentScope(parentUser, requestedStudentId) {
  if (!requestedStudentId) {
    throw new Error('studentId is required for parent access')
  }

  let relationQuery = supabase
    .from('parent_relations')
    .select('id, center_id')
    .eq('parent_id', parentUser.id)
    .eq('student_id', requestedStudentId)

  const { data: relations, error } = await relationQuery
  if (error) throw error
  if (!relations?.length) {
    throw new Error('Unauthorized child access')
  }

  const relation = relations.find((r) => r.center_id) || relations[0]
  return {
    studentId: requestedStudentId,
    centerId: relation.center_id || null,
    relationId: relation.id,
  }
}

export async function fetchStudentGroupIdsForScope(studentId, centerId) {
  const { data: memberships, error } = await supabase
    .from('group_members')
    .select('group_id, group:groups(center_id)')
    .eq('student_id', studentId)

  if (error) throw error
  return filterGroupIdsForParentCenter(memberships || [], centerId)
}