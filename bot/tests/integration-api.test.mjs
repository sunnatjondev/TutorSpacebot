import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import {
  handleAdminDashboard,
  handleAdminTeachers,
  handleAdminMarkSalaryPaid,
} from '../services/adminService.js'
import {
  handleTeacherDashboard,
  handleTeacherPayments,
  handleTeacherGenerateMonthlyPayments,
  handleTeacherSalary,
} from '../services/teacherService.js'
import { handlePaymentMarkPaid } from '../services/billingService.js'
import { handleStudentCreate } from '../services/groupService.js'
import {
  ensureCenterForOwner,
  getCenterSubscriptionState,
} from '../services/subscriptionService.js'
import { validate, validationSchemas } from '../validation.js'
import { verifyTelegramInitData } from '../auth.js'
import { config } from '../config.js'
import { createFakeSupabase } from './helpers/fakeSupabase.mjs'

const UUID_1 = '11111111-1111-1111-1111-111111111111'
const UUID_2 = '22222222-2222-2222-2222-222222222222'
const UUID_3 = '33333333-3333-3333-3333-333333333333'
const CENTER_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const CENTER_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

const noop = () => {}

function makeSignInitData(token) {
  return (authDateSeconds, user = { id: 777001, first_name: 'Audit' }) => {
    const params = new URLSearchParams({
      auth_date: String(authDateSeconds),
      user: JSON.stringify(user),
    })
    const dataCheckString = Array.from(params.entries())
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n')
    const secret = createHmac('sha256', 'WebAppData').update(token).digest()
    const hash = createHmac('sha256', secret).update(dataCheckString).digest('hex')
    params.set('hash', hash)
    return params.toString()
  }
}

describe('Real Service API Guards, Salary, Billing & RPCs', () => {
  it('blocks handleAdminDashboard and handleAdminTeachers for teacher and student with 403', async () => {
    const fakeDb = createFakeSupabase()
    const teacher = { id: UUID_1, role: 'teacher', center_id: CENTER_A }
    const student = { id: UUID_2, role: 'student', center_id: null }

    const teacherDeps = { supabase: fakeDb, requireServiceSupabase: noop, requireUserRow: async () => teacher, autoCompleteExpiredSessions: async () => {} }
    const studentDeps = { supabase: fakeDb, requireServiceSupabase: noop, requireUserRow: async () => student, autoCompleteExpiredSessions: async () => {} }

    await assert.rejects(
      () => handleAdminDashboard({ id: 1 }, {}, teacherDeps),
      (err) => err.status === 403 && /Admin access required/i.test(err.message)
    )
    await assert.rejects(
      () => handleAdminTeachers({ id: 2 }, {}, studentDeps),
      (err) => err.status === 403 && /Admin access required/i.test(err.message)
    )
  })

  it('allows handleAdminDashboard for center admin and rejects admin without center_id', async () => {
    const futureIso = new Date(Date.now() + 7 * 86400000).toISOString()
    const fakeDb = createFakeSupabase({
      centers: [{ id: CENTER_A, name: 'Center A', owner_id: UUID_1 }],
      users: [{ id: UUID_2, role: 'teacher', center_id: CENTER_A, first_name: 'T1', last_name: '' }],
      groups: [{ id: UUID_3, center_id: CENTER_A, teacher_id: UUID_2, name: 'Math', subject: 'Math' }],
      rooms: [],
      group_members: [],
      payments: [],
      sessions: [],
      subscription_plans: [{ id: 'plan-1', slug: 'pro', max_teachers: 5, max_groups: 15, max_students: 150 }],
      subscriptions: [{ id: 'sub-1', center_id: CENTER_A, plan_id: 'plan-1', status: 'active', expires_at: futureIso }],
      teacher_invites: [],
    })

    const res = await handleAdminDashboard({ id: 1 }, { month: 5, year: 2026 }, {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => ({ id: UUID_1, role: 'admin', center_id: CENTER_A }),
      autoCompleteExpiredSessions: async () => {},
    })
    assert.equal(res.ok, true)
    assert.equal(res.totalGroups, 1)
    assert.equal(res.totalTeachers, 1)

    await assert.rejects(
      () => handleAdminDashboard({ id: 1 }, {}, {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        requireUserRow: async () => ({ id: UUID_1, role: 'admin', center_id: null }),
        autoCompleteExpiredSessions: async () => {},
      }),
      (err) => err.status === 400
    )
  })

  it('blocks handleTeacherSalary for student with 403', async () => {
    const fakeDb = createFakeSupabase()
    await assert.rejects(
      () => handleTeacherSalary({ id: 2 }, { month: 5, year: 2026 }, {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        requireUserRow: async () => ({ id: UUID_2, role: 'student' }),
        autoCompleteExpiredSessions: async () => {},
      }),
      (err) => err.status === 403 && /Teacher or admin access required/i.test(err.message)
    )
  })

  it('recomputes teacher salary server-side in handleAdminMarkSalaryPaid and ignores client amount', async () => {
    const fakeDb = createFakeSupabase({
      users: [
        { id: UUID_1, role: 'admin', center_id: CENTER_A },
        { id: UUID_2, role: 'teacher', center_id: CENTER_A, salary_type: 'percent', salary_rate: 30 },
        { id: UUID_3, role: 'teacher', center_id: CENTER_A, salary_type: 'fixed', salary_rate: 50000 },
      ],
      groups: [
        { id: 'g-pct', center_id: CENTER_A, teacher_id: UUID_2, name: 'G1' },
        { id: 'g-fix', center_id: CENTER_A, teacher_id: UUID_3, name: 'G2' },
      ],
      sessions: [
        { id: 's-1', group_id: 'g-fix', status: 'done', scheduled_at: '2026-05-03T10:00:00.000Z' },
        { id: 's-2', group_id: 'g-fix', status: 'done', scheduled_at: '2026-05-06T10:00:00.000Z' },
        { id: 's-3', group_id: 'g-fix', status: 'upcoming', scheduled_at: '2026-05-10T10:00:00.000Z' },
      ],
      payments: [
        { id: 'p-1', group_id: 'g-pct', status: 'paid', period_month: 5, period_year: 2026, amount: 1000000 },
        { id: 'p-2', group_id: 'g-pct', status: 'unpaid', period_month: 5, period_year: 2026, amount: 500000 },
      ],
      salary_payouts: [],
    })

    const adminDeps = {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => ({ id: UUID_1, role: 'admin', center_id: CENTER_A }),
      autoCompleteExpiredSessions: async () => {},
    }

    const percentRes = await handleAdminMarkSalaryPaid(
      { id: 1 },
      { teacherId: UUID_2, month: 5, year: 2026, amount: 99999999, status: 'paid' },
      adminDeps
    )
    assert.equal(percentRes.calculatedAmount, 300000)
    assert.equal(percentRes.payout.amount, 300000)
    assert.equal(percentRes.payout.total_revenue, 1000000)

    const fixedRes = await handleAdminMarkSalaryPaid(
      { id: 1 },
      { teacherId: UUID_3, month: 5, year: 2026, amount: 1, status: 'paid' },
      adminDeps
    )
    assert.equal(fixedRes.calculatedAmount, 100000)
    assert.equal(fixedRes.payout.amount, 100000)
    assert.equal(fixedRes.payout.lessons_count, 2)
  })

  it('keeps handlePaymentMarkPaid idempotent and does not overwrite paid_at on repeat click', async () => {
    const initialPaidAt = '2026-05-01T12:00:00.000Z'
    const fakeDb = createFakeSupabase({
      groups: [{ id: 'g-1', center_id: CENTER_A, teacher_id: UUID_2 }],
      payments: [{ id: 'pay-1', group_id: 'g-1', teacher_id: UUID_2, status: 'unpaid', method: null, note: '', paid_at: null }],
    })
    const teacherDeps = {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => ({ id: UUID_2, role: 'teacher', center_id: CENTER_A }),
    }

    const first = await handlePaymentMarkPaid({ id: 2 }, { paymentId: 'pay-1', method: 'card', note: 'first' }, teacherDeps)
    assert.equal(first.ok, true)
    assert.equal(first.alreadyPaid, false)

    fakeDb.tables.payments[0].paid_at = initialPaidAt
    const second = await handlePaymentMarkPaid({ id: 2 }, { paymentId: 'pay-1', method: 'cash', note: 'overwrite' }, teacherDeps)
    assert.equal(second.ok, true)
    assert.equal(second.alreadyPaid, true)
    assert.equal(fakeDb.tables.payments[0].paid_at, initialPaidAt)
    assert.equal(fakeDb.tables.payments[0].method, 'card')
    assert.equal(fakeDb.tables.payments[0].note, 'first')

    await assert.rejects(
      () => handlePaymentMarkPaid({ id: 3 }, { paymentId: 'pay-1' }, {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        requireUserRow: async () => ({ id: UUID_3, role: 'admin', center_id: CENTER_B }),
      }),
      (err) => err.status === 403
    )
  })

  it('uses transactional RPCs in ensureCenterForOwner and handleStudentCreate', async () => {
    const fakeDb = createFakeSupabase(
      {
        groups: [
          { id: UUID_2, center_id: CENTER_A, teacher_id: UUID_1 },
          { id: UUID_3, center_id: CENTER_A, teacher_id: 'other-teacher' },
        ],
      },
      {
        create_center_with_trial: async (params) => ({
          data: {
            center: { id: CENTER_A, name: params.p_center_name, owner_id: params.p_owner_id },
            subscription: { id: 'sub-new', center_id: CENTER_A, status: 'trial' },
          },
          error: null,
        }),
        create_manual_student_with_enrollments: async (params) => ({
          data: {
            student: { id: 'student-new', first_name: params.p_first_name, last_name: params.p_last_name, username: null },
            group_ids: params.p_group_ids,
            claim_token: params.p_claim_token,
            claim_expires_at: params.p_claim_expires_at,
          },
          error: null,
        }),
      }
    )

    const centerRes = await ensureCenterForOwner(
      { id: UUID_1, first_name: 'Owner' },
      'My Center',
      { supabase: fakeDb, requireServiceSupabase: noop }
    )
    assert.equal(centerRes.center.id, CENTER_A)
    assert.equal(fakeDb.rpcs[0].fnName, 'create_center_with_trial')

    const studentRes = await handleStudentCreate(
      { id: 1 },
      { name: 'Ali Valiyev', contact: '+998901234567', groupIds: [UUID_2, UUID_3], monthlyRate: 250000 },
      {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        requireUserRow: async () => ({ id: UUID_1, role: 'admin', center_id: CENTER_A }),
        assertCanAddStudent: async () => {},
      }
    )
    assert.equal(studentRes.ok, true)
    assert.equal(fakeDb.rpcs[1].fnName, 'create_manual_student_with_enrollments')
    assert.equal(fakeDb.rpcs[1].params.p_is_admin, true)
    assert.deepEqual(fakeDb.rpcs[1].params.p_group_ids, [UUID_2, UUID_3])
    assert.equal(fakeDb.rpcs[1].params.p_monthly_rate, 250000)
  })

  it('does not mutate DB in read endpoints getCenterSubscriptionState, handleTeacherDashboard, handleTeacherPayments', async () => {
    const expiredIso = new Date(Date.now() - 86400000).toISOString()
    const fakeDb = createFakeSupabase({
      subscription_plans: [{ id: 'plan-trial', slug: 'trial', max_teachers: 1, max_groups: 3, max_students: 30 }],
      subscriptions: [{ id: 'sub-exp', center_id: CENTER_A, plan_id: 'plan-trial', status: 'active', expires_at: expiredIso }],
      groups: [{ id: 'g-1', center_id: CENTER_A, teacher_id: UUID_2, price_per_month: 200000 }],
      group_members: [{ id: 'gm-1', group_id: 'g-1', student_id: UUID_3 }],
      payments: [],
      sessions: [],
      homework: [],
      users: [],
      teacher_invites: [],
    })

    const subState = await getCenterSubscriptionState(CENTER_A, { includeUsage: false }, {
      supabase: fakeDb,
      requireServiceSupabase: noop,
    })
    // 1 day after expiry is still inside the 3-day grace window.
    assert.equal(subState.status, 'grace')
    assert.equal(subState.access, 'grace')
    assert.equal(subState.active, true)
    assert.equal(fakeDb.tables.subscriptions[0].status, 'active')
    assert.equal(fakeDb.queries.some((q) => q.table === 'subscriptions' && q.op === 'update'), false)

    const teacherDeps = {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => ({ id: UUID_2, role: 'teacher', center_id: CENTER_A }),
      autoCompleteExpiredSessions: async () => {},
      checkTeacherSubscription: async () => subState,
    }
    await handleTeacherDashboard({ id: 2 }, {}, teacherDeps)
    await handleTeacherPayments({ id: 2 }, { filter: 'all' }, teacherDeps)
    assert.equal(fakeDb.tables.payments.length, 0)
    assert.equal(fakeDb.queries.some((q) => q.table === 'payments' && q.op === 'insert'), false)

    const genRes = await handleTeacherGenerateMonthlyPayments({ id: 2 }, {}, teacherDeps)
    assert.equal(genRes.createdCount, 1)
    assert.equal(fakeDb.tables.payments.length, 1)
  })
})

describe('Zod Request Validation & Telegram Auth 401', () => {
  it('rejects invalid types and business ranges via real validate()', () => {
    assert.throws(() => validate({ sessionId: UUID_1, studentId: UUID_2, present: 'false' }, validationSchemas['/api/groups/attendance']), (e) => e.status === 400)
    assert.throws(() => validate({ sessionId: UUID_1, studentId: UUID_2, present: 1 }, validationSchemas['/api/groups/attendance']), (e) => e.status === 400)
    assert.throws(() => validate({ studentId: UUID_1, groupId: UUID_2, amount: Number.NaN, month: 5 }, validationSchemas['/api/payments/create']), (e) => e.status === 400)
    assert.throws(() => validate({ studentId: UUID_1, groupId: UUID_2, amount: Number.POSITIVE_INFINITY, month: 5 }, validationSchemas['/api/payments/create']), (e) => e.status === 400)
    assert.throws(() => validate({ teacherId: UUID_1, salary_type: 'percent', salary_rate: 101 }, validationSchemas['/api/admin/teachers/update']), (e) => e.status === 400)
    assert.throws(() => validate({ studentId: UUID_1, groupId: UUID_2, amount: 0, month: 5 }, validationSchemas['/api/payments/create']), (e) => e.status === 400)
    assert.throws(() => validate({ studentId: UUID_1, groupId: UUID_2, amount: -500, month: 5 }, validationSchemas['/api/payments/create']), (e) => e.status === 400)
    assert.throws(() => validate({ groupId: 'not-a-uuid' }, validationSchemas['/api/groups/detail']), (e) => e.status === 400)
    assert.throws(() => validate({ groupId: 12345 }, validationSchemas['/api/groups/detail']), (e) => e.status === 400)
    assert.throws(() => validate({ name: 'G', billing_day: 32 }, validationSchemas['/api/groups/create']), (e) => e.status === 400)
    assert.throws(() => validate({ groupId: UUID_1, schedule_template: [{ dayOfWeek: 7, time: '10:00' }] }, validationSchemas['/api/groups/update']), (e) => e.status === 400)
  })

  it('returns HTTP 401 with AUTH_EXPIRED / AUTH_MISSING / AUTH_INVALID from verifyTelegramInitData()', () => {
    const prevToken = config.BOT_TOKEN
    const testToken = 'synthetic-audit-token-123456'
    config.BOT_TOKEN = testToken
    const sign = makeSignInitData(testToken)
    try {
      assert.throws(() => verifyTelegramInitData(''), (e) => e.status === 401 && e.code === 'AUTH_MISSING')
      assert.throws(() => verifyTelegramInitData('auth_date=1&user={}&hash=deadbeef'), (e) => e.status === 401 && e.code === 'AUTH_INVALID')
      const expiredAuthDate = Math.floor(Date.now() / 1000) - (config.INIT_DATA_MAX_AGE_SECONDS + 120)
      assert.throws(() => verifyTelegramInitData(sign(expiredAuthDate)), (e) => e.status === 401 && e.code === 'AUTH_EXPIRED')

      const validUser = verifyTelegramInitData(sign(Math.floor(Date.now() / 1000)))
      assert.equal(validUser.id, 777001)
    } finally {
      config.BOT_TOKEN = prevToken
    }
  })
})
