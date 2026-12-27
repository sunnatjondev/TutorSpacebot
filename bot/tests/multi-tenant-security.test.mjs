import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { resolveParentStudentScope, fetchStudentGroupIdsForScope } from '../lib/parentScope.js'
import { canActOnBillingTransaction, evaluateTeacherInviteAcceptance } from '../lib/securityPolicies.js'
import { handleAuthRole, handleTeacherInviteJoin } from '../services/authService.js'
import { upsertTrustedTelegramUser, requireGroupOwner, requireSessionOwner } from '../db.js'
import { handleStudentSchedule, handleStudentHomeworkDone } from '../services/studentService.js'
import { handleBillingStatus, handlePaymentMarkPaid } from '../services/billingService.js'
import { handleGroupHomeworkDelete } from '../services/groupService.js'
import { runPaymentAlerts } from '../cron.js'
import { createFakeSupabase } from './helpers/fakeSupabase.mjs'

const CENTER_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const CENTER_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const ADMIN_A = '11111111-1111-1111-1111-111111111111'
const TEACHER_A = '22222222-2222-2222-2222-222222222222'
const TEACHER_B = '33333333-3333-3333-3333-333333333333'
const STUDENT_1 = '44444444-4444-4444-4444-444444444444'
const STUDENT_2 = '55555555-5555-5555-5555-555555555555'
const PARENT_A = '66666666-6666-6666-6666-666666666666'
const PARENT_B = '77777777-7777-7777-7777-777777777777'

const noop = () => {}

describe('Multi-Tenant Security & Authorization Hardening', () => {
  it('enforces parent cross-center scope, rejects ambiguous multi-center, and fails closed on null center_id', async () => {
    const fakeDb = createFakeSupabase({
      parent_relations: [
        { id: 'pr-1', parent_id: PARENT_A, student_id: STUDENT_1, center_id: CENTER_A },
        { id: 'pr-2', parent_id: PARENT_A, student_id: STUDENT_1, center_id: CENTER_B },
        { id: 'pr-null', parent_id: PARENT_B, student_id: STUDENT_1, center_id: null },
      ],
      group_members: [
        { id: 'gm-a', student_id: STUDENT_1, group_id: 'g-a' },
        { id: 'gm-b', student_id: STUDENT_1, group_id: 'g-b' },
      ],
      groups: [
        { id: 'g-a', center_id: CENTER_A, teacher_id: TEACHER_A },
        { id: 'g-b', center_id: CENTER_B, teacher_id: TEACHER_B },
      ],
    })

    const parentA = { id: PARENT_A, role: 'parent' }
    await assert.rejects(
      () => resolveParentStudentScope(parentA, STUDENT_1, null, { supabase: fakeDb }),
      (err) => err.status === 400 && err.code === 'AMBIGUOUS_PARENT_CENTER'
    )

    const scopedA = await resolveParentStudentScope(parentA, STUDENT_1, CENTER_A, { supabase: fakeDb })
    assert.deepEqual(scopedA, { studentId: STUDENT_1, centerId: CENTER_A, relationId: 'pr-1' })

    const groupIdsA = await fetchStudentGroupIdsForScope(STUDENT_1, CENTER_A, {}, { supabase: fakeDb })
    assert.deepEqual(groupIdsA, ['g-a'])

    // Parent B only has a legacy NULL center_id row — must fail closed (403)
    const parentB = { id: PARENT_B, role: 'parent' }
    await assert.rejects(
      () => resolveParentStudentScope(parentB, STUDENT_1, null, { supabase: fakeDb }),
      (err) => err.status === 403
    )

    // Null centerId without allowAllWhenNull returns []
    assert.deepEqual(await fetchStudentGroupIdsForScope(STUDENT_1, null, {}, { supabase: fakeDb }), [])
    assert.deepEqual(
      await fetchStudentGroupIdsForScope(STUDENT_1, null, { allowAllWhenNull: true }, { supabase: fakeDb }),
      ['g-a', 'g-b']
    )
  })

  it('blocks p2p_send_noproof_ IDOR and cross-center teacher invite hijack via policy helpers', () => {
    const tx = { id: 'tx-1', center_id: CENTER_A, requested_by: ADMIN_A, teacher_id: ADMIN_A }
    assert.equal(canActOnBillingTransaction({ id: ADMIN_A, role: 'admin', center_id: CENTER_A }, tx), true)
    assert.equal(canActOnBillingTransaction({ id: 'other-admin', role: 'admin', center_id: CENTER_A }, tx), true)
    assert.equal(canActOnBillingTransaction({ id: 'other-admin-b', role: 'admin', center_id: CENTER_B }, tx), false)
    assert.equal(canActOnBillingTransaction({ id: TEACHER_A, role: 'teacher', center_id: CENTER_A }, tx), false)
    assert.equal(canActOnBillingTransaction({ id: ADMIN_A, role: 'admin', center_id: CENTER_A, deactivated_at: '2026-01-01' }, tx), false)

    const inviteA = { center_id: CENTER_A }
    assert.equal(evaluateTeacherInviteAcceptance(null, inviteA).allowed, true)
    assert.equal(evaluateTeacherInviteAcceptance({ role: null }, inviteA).allowed, true)
    assert.equal(evaluateTeacherInviteAcceptance({ role: 'admin', center_id: CENTER_A }, inviteA).allowed, true)
    assert.equal(evaluateTeacherInviteAcceptance({ role: 'admin', center_id: CENTER_B }, inviteA).allowed, false)
    assert.equal(evaluateTeacherInviteAcceptance({ role: 'teacher', center_id: CENTER_B }, inviteA).allowed, false)
    assert.equal(evaluateTeacherInviteAcceptance({ role: 'student', center_id: null }, inviteA).allowed, false)
  })

  it('blocks handleTeacherInviteJoin from hijacking an existing admin/teacher in another center', async () => {
    const futureIso = new Date(Date.now() + 86400000).toISOString()
    const fakeDb = createFakeSupabase({
      teacher_invites: [
        { id: 'ti-1', token: 'teacher-tok-123456', center_id: CENTER_A, expires_at: futureIso, claimed_at: null, salary_type: 'fixed', salary_rate: 100000 },
      ],
      users: [
        { id: TEACHER_B, telegram_id: 222000, role: 'admin', center_id: CENTER_B, first_name: 'AdminB' },
      ],
    })

    await assert.rejects(
      () => handleTeacherInviteJoin({ id: 222000, first_name: 'AdminB' }, { token: 'teacher-tok-123456' }, {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        assertCanAddTeacher: async () => {},
      }),
      (err) => err.status === 409 && err.code === 'TEACHER_INVITE_ROLE_CONFLICT'
    )

    // Invite token must NOT be burned when rejected
    assert.equal(fakeDb.tables.teacher_invites[0].claimed_at, null)
    assert.equal(fakeDb.tables.users[0].center_id, CENTER_B)
    assert.equal(fakeDb.tables.users[0].role, 'admin')
  })

  it('blocks handleAuthRole self-reassignment once a role is assigned', async () => {
    const fakeDb = createFakeSupabase({
      users: [
        { id: STUDENT_1, telegram_id: 50001, role: 'student', center_id: CENTER_A, first_name: 'Ali' },
      ],
    })

    await assert.rejects(
      () => handleAuthRole({ id: 50001, first_name: 'Ali' }, { role: 'teacher' }, {
        supabase: fakeDb,
        requireServiceSupabase: noop,
      }),
      (err) => err.status === 403 && err.code === 'ROLE_CHANGE_FORBIDDEN'
    )
    assert.equal(fakeDb.tables.users[0].role, 'student')
  })

  it('blocks deactivated users from authenticating or reactivating via upsertTrustedTelegramUser', async () => {
    const fakeDb = createFakeSupabase({
      users: [
        { id: TEACHER_A, telegram_id: 70001, role: 'teacher', center_id: CENTER_A, deactivated_at: '2026-04-01T00:00:00.000Z' },
      ],
    })

    await assert.rejects(
      () => upsertTrustedTelegramUser({ id: 70001, first_name: 'ReviveMe' }, {}, {
        supabase: fakeDb,
        requireServiceSupabase: noop,
      }),
      (err) => err.status === 403 && err.code === 'ACCOUNT_DEACTIVATED'
    )
    assert.ok(fakeDb.tables.users[0].deactivated_at)
  })

  it('strips peer attendance rows from handleStudentSchedule and blocks mutating graded homework', async () => {
    const fakeDb = createFakeSupabase({
      users: [
        { id: STUDENT_1, role: 'student', first_name: 'S1' },
        { id: STUDENT_2, role: 'student', first_name: 'S2' },
        { id: TEACHER_A, role: 'teacher', first_name: 'T1' },
      ],
      groups: [
        { id: 'g-1', center_id: CENTER_A, teacher_id: TEACHER_A, name: 'IELTS', subject: 'English' },
      ],
      group_members: [
        { id: 'gm-1', group_id: 'g-1', student_id: STUDENT_1 },
        { id: 'gm-2', group_id: 'g-1', student_id: STUDENT_2 },
      ],
      sessions: [
        { id: 's-1', group_id: 'g-1', scheduled_at: '2026-12-28T10:00:00.000Z', duration_min: 90, status: 'done' },
      ],
      attendance: [
        { id: 'a-1', session_id: 's-1', student_id: STUDENT_1, present: true },
        { id: 'a-2', session_id: 's-1', student_id: STUDENT_2, present: false },
      ],
      homework: [
        { id: 'hw-1', group_id: 'g-1', title: 'Essay' },
      ],
      homework_submissions: [
        { id: 'sub-1', homework_id: 'hw-1', student_id: STUDENT_1, status: 'graded' },
      ],
    })

    const studentDeps = {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => ({ id: STUDENT_1, role: 'student' }),
      autoCompleteExpiredSessions: async () => {},
    }

    const sched = await handleStudentSchedule({ id: 1 }, { all: true }, studentDeps)
    assert.equal(sched.sessions.length, 1)
    assert.deepEqual(sched.sessions[0].attendance, [
      { id: 'a-1', session_id: 's-1', student_id: STUDENT_1, present: true },
    ])

    await assert.rejects(
      () => handleStudentHomeworkDone({ id: 1 }, { submissionId: 'sub-1', done: false }, studentDeps),
      (err) => err.status === 409
    )
    assert.equal(fakeDb.tables.homework_submissions[0].status, 'graded')
  })

  it('prevents cron payment alerts from broadcasting to parents when group.center_id is null', async () => {
    // 2026-12-28 05:00 UTC === 2026-12-28 10:00 Asia/Tashkent (alert day 28, hour 10)
    const now = new Date('2026-12-28T05:00:00.000Z')
    const fakeDb = createFakeSupabase({
      users: [
        { id: STUDENT_1, telegram_id: 10001, first_name: 'Ali', last_name: 'Vali', language: 'ru', payment_alerts_enabled: true },
        { id: PARENT_A, telegram_id: 20001, first_name: 'ParentA', language: 'uz' },
      ],
      groups: [
        { id: 'g-null', name: 'Legacy', center_id: null, teacher_id: TEACHER_A },
        { id: 'g-a', name: 'CenterA Group', center_id: CENTER_A, teacher_id: TEACHER_A },
      ],
      payments: [
        { id: 'p-null', group_id: 'g-null', student_id: STUDENT_1, amount: 200000, paid_amount: 0, status: 'unpaid', period_month: 12, period_year: 2026 },
        { id: 'p-a', group_id: 'g-a', student_id: STUDENT_1, amount: 300000, paid_amount: 100000, status: 'partial', period_month: 12, period_year: 2026 },
      ],
      parent_relations: [
        { id: 'pr-a', parent_id: PARENT_A, student_id: STUDENT_1, center_id: CENTER_A },
      ],
    })

    const sent = []
    const fakeBot = {
      sendMessage: async (chatId, text) => {
        sent.push({ chatId, text })
      },
    }

    const res = await runPaymentAlerts(fakeBot, fakeDb, async () => true, now)
    assert.equal(res.skipped, false)
    // Student receives 2 alerts (localized Russian!), parent receives ONLY 1 (Center A — NOT Legacy null center)
    const parentMsgs = sent.filter((m) => m.chatId === 20001)
    assert.equal(parentMsgs.length, 1)
    assert.match(parentMsgs[0].text, /CenterA Group/)
    assert.match(parentMsgs[0].text, /200[\s\u00a0]000/) // remaining due = 300k - 100k

    const studentMsgs = sent.filter((m) => m.chatId === 10001)
    assert.equal(studentMsgs.length, 2)
    assert.match(studentMsgs[0].text, /Напоминание об оплате/)
  })

  it('hides billing transactions and card details from non-admin staff in handleBillingStatus', async () => {
    const fakeDb = createFakeSupabase({
      centers: [{ id: CENTER_A, name: 'Center A', owner_id: ADMIN_A }],
      billing_transactions: [
        { id: 'tx-1', center_id: CENTER_A, amount: 99000, status: 'paid', created_at: '2026-12-01T00:00:00.000Z' },
      ],
      subscription_plans: [
        { id: 'plan-1', slug: 'pro', price_uzs: 99000, is_active: true, sort_order: 1 },
      ],
      subscriptions: [
        { id: 'sub-1', center_id: CENTER_A, plan_id: 'plan-1', status: 'active', expires_at: new Date(Date.now() + 86400000).toISOString() },
      ],
    })

    const teacherRes = await handleBillingStatus({ id: 1 }, {}, {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => ({ id: TEACHER_A, role: 'teacher', center_id: CENTER_A }),
    })
    assert.equal(teacherRes.canManage, false)
    assert.deepEqual(teacherRes.transactions, [])
    assert.equal(teacherRes.cardNumber, null)
    assert.equal(teacherRes.cardHolder, null)

    const adminRes = await handleBillingStatus({ id: 2 }, {}, {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => ({ id: ADMIN_A, role: 'admin', center_id: CENTER_A }),
    })
    assert.equal(adminRes.canManage, true)
    assert.equal(adminRes.transactions.length, 1)
  })

  it('enforces role and center_id on handlePaymentMarkPaid, handleGroupHomeworkDelete, requireGroupOwner, and requireSessionOwner', async () => {
    const fakeDb = createFakeSupabase({
      groups: [
        { id: 'g-a', center_id: CENTER_A, teacher_id: TEACHER_A },
        { id: 'g-b', center_id: CENTER_B, teacher_id: TEACHER_B },
      ],
      sessions: [{ id: 's-a', group_id: 'g-a' }],
      homework: [{ id: 'hw-a', group_id: 'g-a' }],
      payments: [{ id: 'p-a', group_id: 'g-a', teacher_id: TEACHER_A, amount: 100000, status: 'unpaid' }],
    })

    // Missing role/center must always fail closed
    await assert.rejects(() => requireGroupOwner(TEACHER_A, 'g-a', null, CENTER_A, { supabase: fakeDb }), (e) => e.status === 403)
    await assert.rejects(() => requireGroupOwner(TEACHER_A, 'g-a', 'teacher', null, { supabase: fakeDb }), (e) => e.status === 403)
    await assert.rejects(() => requireSessionOwner(TEACHER_A, 's-a', 'teacher', CENTER_B, { supabase: fakeDb }), (e) => e.status === 403)

    // Foreign teacher cannot delete homework or mark payment paid
    await assert.rejects(
      () => handleGroupHomeworkDelete({ id: 2 }, { homeworkId: 'hw-a' }, {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        requireUserRow: async () => ({ id: TEACHER_B, role: 'teacher', center_id: CENTER_B }),
      }),
      (e) => e.status === 403
    )
    await assert.rejects(
      () => handlePaymentMarkPaid({ id: 2 }, { paymentId: 'p-a' }, {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        requireUserRow: async () => ({ id: TEACHER_B, role: 'teacher', center_id: CENTER_A }),
      }),
      (e) => e.status === 403
    )
  })
})
