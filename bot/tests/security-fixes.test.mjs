import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  rejectRegisteredStudentBinding,
  filterGroupIdsForParentCenter,
  resolveAccountDeletionMode,
} from '../lib/securityPolicies.js'

describe('1. Student binding — no cross-center hijack via contact', () => {
  it('rejects binding when looked-up user already has telegram_id', () => {
    const result = rejectRegisteredStudentBinding('12345', { id: 'u1', telegram_id: 12345 })
    assert.equal(result?.code, 'registered_student_requires_invite')
  })

  it('allows manual profile path when no registered telegram user is provided', () => {
    assert.equal(rejectRegisteredStudentBinding(null, null), null)
    assert.equal(rejectRegisteredStudentBinding('@alice', null), null)
  })
})

describe('1b. Parent access scoped by center', () => {
  const memberships = [
    { group_id: 'g-a', group: { center_id: 'center-a' } },
    { group_id: 'g-b', group: { center_id: 'center-b' } },
  ]

  it('parent in center A only sees groups from center A', () => {
    const scoped = filterGroupIdsForParentCenter(memberships, 'center-a')
    assert.deepEqual(scoped, ['g-a'])
  })

  it('parent in center B cannot see center A groups', () => {
    const scoped = filterGroupIdsForParentCenter(memberships, 'center-b')
    assert.equal(scoped.includes('g-a'), false)
    assert.equal(scoped.includes('g-b'), true)
  })

  it('fails closed when center filter is null unless allowAllWhenNull is explicitly set', () => {
    assert.deepEqual(filterGroupIdsForParentCenter(memberships, null), [])
    assert.deepEqual(filterGroupIdsForParentCenter(memberships, null, { allowAllWhenNull: true }), ['g-a', 'g-b'])
  })
})

describe('2. Account deletion policies', () => {
  it('blocks center owner delete without transfer or explicit confirm', () => {
    const decision = resolveAccountDeletionMode({
      role: 'admin',
      ownsCenterIds: ['c1'],
      teachesGroupIds: [],
      transferOwnerId: null,
      confirmDeleteCenter: false,
    })
    assert.equal(decision.mode, 'blocked')
    assert.equal(decision.code, 'center_owner_delete_requires_transfer_or_confirm')
  })

  it('deactivates teacher with groups instead of hard delete', () => {
    const decision = resolveAccountDeletionMode({
      role: 'teacher',
      ownsCenterIds: [],
      teachesGroupIds: ['g1'],
      transferOwnerId: null,
      confirmDeleteCenter: false,
    })
    assert.equal(decision.mode, 'deactivate_teacher')
  })

  it('allows center transfer path for owner', () => {
    const decision = resolveAccountDeletionMode({
      role: 'admin',
      ownsCenterIds: ['c1'],
      teachesGroupIds: ['g1'],
      transferOwnerId: 'teacher-2',
      confirmDeleteCenter: false,
    })
    assert.equal(decision.mode, 'transfer_center')
  })
})

describe('3. Manual student claim — policy stays per-profile', () => {
  it('does not treat username contact as merge signal when user missing', () => {
    assert.equal(rejectRegisteredStudentBinding('@student_user', null), null)
  })

  it('rejects telegram id contact when user exists globally', () => {
    const result = rejectRegisteredStudentBinding('99887766', { telegram_id: 99887766 })
    assert.equal(result?.code, 'registered_student_requires_invite')
  })
})