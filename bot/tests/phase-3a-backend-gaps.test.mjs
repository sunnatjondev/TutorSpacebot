import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { handleStudentHomeworkDone } from '../services/studentService.js'
import { handleTeacherSalary } from '../services/teacherService.js'
import { autoCompleteExpiredSessions } from '../services/sessionService.js'
import { handlePaymentRecord, handlePaymentVoid } from '../services/billingService.js'
import { getCenterSubscriptionState, enforceSubscriptionWriteAccess } from '../services/subscriptionService.js'
import { handleTeacherExport, buildStudentsCsv, buildAttendanceCsv } from '../services/exportService.js'
import { handleStudentUnlink, handleStudentClaimConflictCheck } from '../services/groupService.js'
import { isQuietHours } from '../lib/quietHours.js'
import { deriveSubscriptionAccess, isMutatingApiRoute } from '../lib/subscriptionAccess.js'
import { runPostLessonNotification } from '../crons/postLessonNotification.js'
import { runHwDeadlineReminder } from '../crons/hwDeadlineReminder.js'
import { buildParentScheduleMessage, buildParentStatsMessage } from '../services/botCommandService.js'
import { createFakeSupabase } from './helpers/fakeSupabase.mjs'
import { createApiServer } from '../server.js'
import { resetRateLimits } from '../rateLimiter.js'

const CENTER_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const TEACHER_A = '22222222-2222-2222-2222-222222222222'
const STUDENT_1 = '44444444-4444-4444-4444-444444444444'
const PARENT_A = '55555555-5555-5555-5555-555555555555'
const PAYMENT_1 = '66666666-6666-6666-6666-666666666666'
const GROUP_1 = '77777777-7777-7777-7777-777777777777'

const noop = () => {}

describe('Phase 3A backend gaps', () => {
  it('blocks parent from handleStudentHomeworkDone with 403', async () => {
    const fakeDb = createFakeSupabase({
      homework_submissions: [{ id: 'sub-1', student_id: STUDENT_1, status: 'pending' }],
    })

    await assert.rejects(
      () => handleStudentHomeworkDone({ id: 9 }, { submissionId: 'sub-1', done: true }, {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        requireUserRow: async () => ({ id: PARENT_A, role: 'parent', center_id: CENTER_A }),
      }),
      (err) => err.status === 403 && err.code === 'PARENT_HOMEWORK_READ_ONLY'
    )
    assert.equal(fakeDb.tables.homework_submissions[0].status, 'pending')
  })

  it('includes earnedNow, pendingPotential, and unpaidInvoiceCount in My Salary', async () => {
    const fakeDb = createFakeSupabase({
      groups: [{ id: GROUP_1, center_id: CENTER_A, teacher_id: TEACHER_A, name: 'Math' }],
      sessions: [
        { id: 's-done', group_id: GROUP_1, status: 'done', scheduled_at: '2026-05-10T05:00:00.000Z' },
        { id: 's-review', group_id: GROUP_1, status: 'pending_review', scheduled_at: '2026-05-11T05:00:00.000Z' },
      ],
      payments: [
        { id: 'p-paid', group_id: GROUP_1, status: 'paid', period_month: 5, period_year: 2026, amount: 200000, paid_amount: 200000 },
        { id: 'p-partial', group_id: GROUP_1, status: 'partial', period_month: 5, period_year: 2026, amount: 200000, paid_amount: 50000 },
        { id: 'p-unpaid', group_id: GROUP_1, status: 'unpaid', period_month: 5, period_year: 2026, amount: 200000, paid_amount: 0 },
      ],
      salary_payouts: [],
    })

    const salary = await handleTeacherSalary({ id: 2 }, { month: 5, year: 2026 }, {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => ({
        id: TEACHER_A,
        role: 'teacher',
        center_id: CENTER_A,
        salary_type: 'percent',
        salary_rate: 50,
      }),
      autoCompleteExpiredSessions: async () => {},
    })

    assert.equal(salary.totalRevenue, 250000)
    assert.equal(salary.calculatedAmount, 125000)
    assert.equal(salary.earnedNow, 125000)
    assert.equal(salary.pendingPotential, 175000)
    assert.equal(salary.unpaidInvoiceCount, 2)
    assert.equal(salary.lessonsCount, 1)
  })

  it('marks overdue sessions pending_review instead of done', async () => {
    const now = Date.now()
    const fakeDb = createFakeSupabase({
      sessions: [
        {
          id: 's-overdue',
          group_id: GROUP_1,
          scheduled_at: new Date(now - 3 * 60 * 60 * 1000).toISOString(),
          duration_min: 90,
          status: 'ongoing',
        },
      ],
    })

    await autoCompleteExpiredSessions(fakeDb)
    assert.equal(fakeDb.tables.sessions[0].status, 'pending_review')
  })

  it('records partial and full payments and voids without deleting the row', async () => {
    const fakeDb = createFakeSupabase({
      groups: [{ id: GROUP_1, center_id: CENTER_A, teacher_id: TEACHER_A }],
      payments: [{
        id: PAYMENT_1,
        group_id: GROUP_1,
        teacher_id: TEACHER_A,
        amount: 300000,
        paid_amount: 0,
        status: 'unpaid',
        paid_at: null,
        method: null,
        note: '',
      }],
    })
    const teacherDeps = {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => ({ id: TEACHER_A, role: 'teacher', center_id: CENTER_A }),
    }

    const partial = await handlePaymentRecord({ id: 2 }, { paymentId: PAYMENT_1, amount: 100000, method: 'card', note: 'first installment' }, teacherDeps)
    assert.equal(partial.status, 'partial')
    assert.equal(partial.paid_amount, 100000)
    assert.equal(fakeDb.tables.payments.length, 1)

    // Omitting method/note on second installment must preserve existing values
    const full = await handlePaymentRecord({ id: 2 }, { paymentId: PAYMENT_1, amount: 200000 }, teacherDeps)
    assert.equal(full.status, 'paid')
    assert.equal(full.paid_amount, 300000)
    assert.equal(fakeDb.tables.payments[0].method, 'card')
    assert.equal(fakeDb.tables.payments[0].note, 'first installment')

    // Stale CAS void (concurrent paid_amount change) must return 409 instead of wiping
    const origFrom = fakeDb.from.bind(fakeDb)
    fakeDb.from = (table) => {
      const builder = origFrom(table)
      if (table === 'payments') {
        const origUpdate = builder.update.bind(builder)
        builder.update = (payload) => {
          fakeDb.tables.payments[0].status = 'partial'
          fakeDb.tables.payments[0].paid_amount = 150000
          return origUpdate(payload)
        }
      }
      return builder
    }
    await assert.rejects(
      () => handlePaymentVoid({ id: 2 }, { paymentId: PAYMENT_1, reason: 'stale race' }, teacherDeps),
      (err) => err.status === 409
    )
    fakeDb.from = origFrom
    fakeDb.tables.payments[0].status = 'paid'
    fakeDb.tables.payments[0].paid_amount = 300000

    const voided = await handlePaymentVoid({ id: 2 }, { paymentId: PAYMENT_1, reason: 'entered by mistake' }, teacherDeps)
    assert.equal(voided.voided, true)
    assert.equal(fakeDb.tables.payments.length, 1)
    assert.equal(fakeDb.tables.payments[0].status, 'unpaid')
    assert.equal(fakeDb.tables.payments[0].paid_amount, 0)
    assert.equal(fakeDb.tables.payments[0].void_reason, 'entered by mistake')
    assert.ok(fakeDb.tables.payments[0].voided_at)
  })

  it('derives active/grace/expired and blocks mutating writes with 402 after grace', async () => {
    const expiresAt = '2026-12-01T00:00:00.000Z'
    assert.equal(deriveSubscriptionAccess(expiresAt, new Date('2026-11-30T00:00:00.000Z')).access, 'active')
    assert.equal(deriveSubscriptionAccess(expiresAt, new Date('2026-12-02T00:00:00.000Z')).access, 'grace')
    assert.equal(deriveSubscriptionAccess(expiresAt, new Date('2026-12-05T00:00:00.000Z')).access, 'expired')

    const fakeDb = createFakeSupabase({
      users: [
        { id: TEACHER_A, telegram_id: 22, role: 'teacher', center_id: CENTER_A },
        { id: STUDENT_1, telegram_id: 33, role: 'student', center_id: CENTER_A },
      ],
      subscriptions: [{
        id: 'sub-a',
        center_id: CENTER_A,
        status: 'expired',
        starts_at: '2026-11-01T00:00:00.000Z',
        expires_at: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
        auto_renew: false,
        plan_id: 'plan-1',
      }],
      subscription_plans: [{ id: 'plan-1', slug: 'solo', max_teachers: 1, max_groups: 5, max_students: 50 }],
    })

    const expiredState = await getCenterSubscriptionState(CENTER_A, { includeUsage: false }, {
      supabase: fakeDb,
      requireServiceSupabase: noop,
    })
    assert.equal(expiredState.access, 'expired')
    assert.equal(expiredState.active, false)

    await assert.rejects(
      () => enforceSubscriptionWriteAccess({ id: 22 }, {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        getUserRowByTelegramId: async () => fakeDb.tables.users[0],
      }),
      (err) => err.status === 402
    )

    // Non-staff user must NOT be blocked by another center's expired status on personal actions
    const studentBypass = await enforceSubscriptionWriteAccess({ id: 33 }, {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      getUserRowByTelegramId: async () => fakeDb.tables.users[1],
    })
    assert.equal(studentBypass, null)

    fakeDb.tables.subscriptions[0].expires_at = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString()
    const graceState = await getCenterSubscriptionState(CENTER_A, { includeUsage: false }, {
      supabase: fakeDb,
      requireServiceSupabase: noop,
    })
    assert.equal(graceState.access, 'grace')
    assert.equal(graceState.active, true)

    const { assertCanAddGroup, assertCanAddTeacher } = await import('../services/subscriptionService.js')
    await assert.rejects(
      () => assertCanAddGroup(CENTER_A, { supabase: fakeDb, requireServiceSupabase: noop }),
      (err) => err.status === 402 && err.code === 'SUBSCRIPTION_GRACE_READ_ONLY'
    )
    await assert.rejects(
      () => assertCanAddTeacher(CENTER_A, { supabase: fakeDb, requireServiceSupabase: noop }),
      (err) => err.status === 402 && err.code === 'SUBSCRIPTION_GRACE_READ_ONLY'
    )

    assert.equal(isMutatingApiRoute('/api/groups/create'), true)
    assert.equal(isMutatingApiRoute('/api/teacher/dashboard'), false)
    assert.equal(isMutatingApiRoute('/api/teacher/export'), false)
    assert.equal(isMutatingApiRoute('/api/billing/create-order'), false)

    resetRateLimits()
    const server = createApiServer({
      routes: {
        '/api/groups/create': async () => ({ ok: true }),
        '/api/teacher/dashboard': async () => ({ ok: true, read: true }),
        '/api/teacher/export': async () => ({ ok: true, csv: true }),
      },
      verifyInitData: () => ({ id: 22, first_name: 'Teacher' }),
      enforceWriteAccess: async () => {
        const err = new Error('subscription_expired')
        err.status = 402
        err.code = 'SUBSCRIPTION_EXPIRED'
        throw err
      },
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const baseUrl = `http://127.0.0.1:${server.address().port}`
    try {
      const mutating = await fetch(`${baseUrl}/api/groups/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Math' }),
      })
      assert.equal(mutating.status, 402)

      const read = await fetch(`${baseUrl}/api/teacher/dashboard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      assert.equal(read.status, 200)

      const csv = await fetch(`${baseUrl}/api/teacher/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      assert.equal(csv.status, 200)
    } finally {
      await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
    }
  })

  it('exports students directory and monthly attendance CSV with BOM and quoting', async () => {
    const studentsCsv = buildStudentsCsv([{
      id: STUDENT_1,
      name: 'Ali, Vali',
      username: '=cmd',
      telegramLinked: false,
      groups: 'Math',
      contact: '+99890',
    }])
    assert.equal(studentsCsv.startsWith('\uFEFF'), true)
    assert.equal(studentsCsv.includes('"Ali, Vali"'), true)
    assert.equal(studentsCsv.includes('"\'=cmd"'), true)

    const attendanceCsv = buildAttendanceCsv([{
      date: '01.12.2026, 10:00',
      groupName: 'Math',
      studentName: 'Ali',
      present: true,
    }])
    assert.equal(attendanceCsv.startsWith('\uFEFF'), true)
    assert.equal(attendanceCsv.includes('"01.12.2026, 10:00"'), true)

    const fakeDb = createFakeSupabase({
      groups: [{ id: GROUP_1, center_id: CENTER_A, teacher_id: TEACHER_A, name: 'Math', subject: 'Algebra' }],
      users: [{ id: STUDENT_1, first_name: 'Ali', last_name: 'Vali', username: 'ali', telegram_id: null, manual_contact: '90' }],
      group_members: [{ id: 'gm-1', group_id: GROUP_1, student_id: STUDENT_1 }],
      sessions: [{ id: 's-1', group_id: GROUP_1, scheduled_at: '2026-12-10T05:00:00.000Z', status: 'done' }],
      attendance: [{ id: 'a-1', session_id: 's-1', student_id: STUDENT_1, present: false }],
    })
    const deps = {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => ({ id: TEACHER_A, role: 'teacher', center_id: CENTER_A }),
    }

    const studentsExport = await handleTeacherExport({ id: 2 }, { type: 'students' }, deps)
    const studentsDecoded = Buffer.from(studentsExport.data, 'base64').toString('utf8')
    assert.equal(studentsDecoded.startsWith('\uFEFF'), true)
    assert.equal(studentsDecoded.includes('Ali Vali'), true)
    assert.match(studentsExport.filename, /^students_export_/)

    const attendanceExport = await handleTeacherExport({ id: 2 }, { type: 'attendance', month: 12, year: 2026 }, deps)
    const attendanceDecoded = Buffer.from(attendanceExport.data, 'base64').toString('utf8')
    assert.equal(attendanceDecoded.includes('absent'), true)
    assert.match(attendanceExport.filename, /^attendance_export_2026_12/)
  })

  it('applies quiet hours, keeps post_lesson default OFF, and handles parent bot stats/schedule', async () => {
    assert.equal(isQuietHours(new Date('2026-12-27T16:00:00.000Z')), true) // 21:00 Tashkent
    assert.equal(isQuietHours(new Date('2026-12-27T03:59:00.000Z')), true) // 08:59 Tashkent
    assert.equal(isQuietHours(new Date('2026-12-27T04:00:00.000Z')), false) // 09:00 Tashkent
    assert.equal(isQuietHours(new Date('2026-12-27T15:59:00.000Z')), false) // 20:59 Tashkent

    const sent = []
    const bot = { sendMessage: async (chatId, text) => { sent.push({ chatId, text }) } }
    const fakeDb = createFakeSupabase({
      sessions: [{
        id: 's-1',
        group_id: GROUP_1,
        scheduled_at: '2026-12-27T05:00:00.000Z',
        duration_min: 90,
        status: 'pending_review',
      }],
      groups: [{ id: GROUP_1, name: 'Math', teacher_id: TEACHER_A }],
      users: [{ id: TEACHER_A, telegram_id: 22, language: 'uz', post_lesson_enabled: false }],
      group_members: [{ group_id: GROUP_1, student_id: STUDENT_1 }],
      attendance: [],
    })

    await runPostLessonNotification(bot, fakeDb, async () => true, new Date('2026-12-27T08:00:00.000Z'))
    assert.equal(sent.length, 0)

    fakeDb.tables.users[0].post_lesson_enabled = true
    await runPostLessonNotification(bot, fakeDb, async () => true, new Date('2026-12-27T08:00:00.000Z'))
    assert.equal(sent.length, 1)

    const quietSkip = await runHwDeadlineReminder(bot, fakeDb, async () => true, new Date('2026-12-27T16:30:00.000Z'))
    assert.equal(quietSkip.skipped, true)
    assert.equal(quietSkip.reason, 'quiet_hours')

    const CENTER_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
    const GROUP_B = '77777777-7777-7777-7777-888888888888'
    const parentDb = createFakeSupabase({
      parent_relations: [{ parent_id: PARENT_A, student_id: STUDENT_1, center_id: CENTER_A }],
      users: [{ id: STUDENT_1, first_name: 'Ali', last_name: 'Vali' }],
      attendance: [
        { session_id: 's-1', student_id: STUDENT_1, present: true },
        { session_id: 's-2', student_id: STUDENT_1, present: false },
        { session_id: 's-foreign', student_id: STUDENT_1, present: true },
      ],
      group_members: [
        { student_id: STUDENT_1, group_id: GROUP_1 },
        { student_id: STUDENT_1, group_id: GROUP_B },
      ],
      groups: [
        { id: GROUP_1, name: 'Math', subject: 'Algebra', center_id: CENTER_A },
        { id: GROUP_B, name: 'Foreign', subject: 'Other', center_id: CENTER_B },
      ],
      sessions: [
        {
          id: 's-1',
          group_id: GROUP_1,
          scheduled_at: '2026-12-27T05:00:00.000Z',
          duration_min: 90,
          status: 'upcoming',
        },
        {
          id: 's-2',
          group_id: GROUP_1,
          scheduled_at: '2026-12-28T05:00:00.000Z',
          duration_min: 90,
          status: 'done',
        },
        {
          id: 's-foreign',
          group_id: GROUP_B,
          scheduled_at: '2026-12-27T05:00:00.000Z',
          duration_min: 90,
          status: 'done',
        },
      ],
    })

    const stats = await buildParentStatsMessage(parentDb, { id: PARENT_A, role: 'parent', center_id: CENTER_A }, 'uz')
    assert.equal(stats.includes('Ali Vali'), true)
    assert.equal(stats.includes('50%'), true)
    assert.equal(stats.includes('(2 dars)'), true)

    const schedule = await buildParentScheduleMessage(
      parentDb,
      { id: PARENT_A, role: 'parent', center_id: CENTER_A },
      'ru',
      {
        todayStart: new Date('2026-12-26T19:00:00.000Z'),
        todayEnd: new Date('2026-12-27T18:59:59.999Z'),
        weekEnd: new Date('2027-01-03T18:59:59.999Z'),
      }
    )
    assert.equal(schedule.includes('Расписание детей'), true)
    assert.equal(schedule.includes('Math'), true)
    assert.equal(schedule.includes('Ali Vali'), true)
  })

  it('unlinks claimed offline students without deleting the users row, blocks cross-center unlink, and scopes claim conflicts to same center', async () => {
    const CENTER_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
    const OTHER_SAME_CENTER = '88888888-8888-8888-8888-888888888888'
    const OTHER_FOREIGN_CENTER = '99999999-9999-9999-9999-999999999999'
    const GROUP_B = '77777777-7777-7777-7777-888888888888'
    const fakeDb = createFakeSupabase({
      users: [
        { id: TEACHER_A, role: 'teacher', center_id: CENTER_A },
        { id: STUDENT_1, role: 'student', telegram_id: 10001, first_name: 'Ali', last_name: 'Vali', username: 'ali', photo_url: 'x' },
        { id: OTHER_SAME_CENTER, role: 'student', telegram_id: 20002, first_name: 'SameCenter' },
        { id: OTHER_FOREIGN_CENTER, role: 'student', telegram_id: 30003, center_id: CENTER_B, first_name: 'ForeignCenter' },
      ],
      groups: [
        { id: GROUP_1, center_id: CENTER_A, teacher_id: TEACHER_A },
        { id: GROUP_B, center_id: CENTER_B, teacher_id: 'teacher-b' },
      ],
      group_members: [
        { group_id: GROUP_1, student_id: STUDENT_1 },
        { group_id: GROUP_1, student_id: OTHER_SAME_CENTER },
        { group_id: GROUP_B, student_id: OTHER_FOREIGN_CENTER },
      ],
      student_claim_tokens: [],
    })
    const deps = {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => ({ id: TEACHER_A, role: 'teacher', center_id: CENTER_A }),
    }

    // Same-center telegramId conflict is detected without exposing raw telegram_id
    const conflict = await handleStudentClaimConflictCheck({ id: 2 }, { studentId: STUDENT_1, telegramId: 20002 }, deps)
    assert.equal(conflict.conflict, true)
    assert.equal(conflict.reasons.includes('already_linked'), true)
    assert.equal(conflict.reasons.includes('telegram_taken'), true)
    assert.equal(conflict.student.telegram_id, undefined)

    // Foreign-center telegramId must NOT leak existence via telegram_taken
    const foreignCheck = await handleStudentClaimConflictCheck({ id: 2 }, { studentId: STUDENT_1, telegramId: 30003 }, deps)
    assert.equal(foreignCheck.reasons.includes('telegram_taken'), false)

    // Student enrolled in both Center A and Center B must NOT be globally unlinked
    fakeDb.tables.group_members.push({ group_id: GROUP_B, student_id: STUDENT_1 })
    await assert.rejects(
      () => handleStudentUnlink({ id: 2 }, { studentId: STUDENT_1 }, deps),
      (err) => err.status === 409 && err.code === 'STUDENT_LINKED_OTHER_CENTER'
    )
    fakeDb.tables.group_members.pop()

    // If inserting the claim token fails, users.telegram_id/username/photo_url must be restored
    fakeDb.injectErrorOnce(
      (q) => q.table === 'student_claim_tokens' && q.op === 'insert',
      { code: '23505', message: 'claim token insert failed' }
    )
    const rollbackStudentId = '66666666-6666-6666-6666-666666666666'
    fakeDb.tables.users.push({
      id: rollbackStudentId,
      role: 'student',
      telegram_id: 40004,
      username: 'rollback_user',
      photo_url: 'https://example.com/photo.jpg',
      first_name: 'Roll',
      last_name: 'Back',
    })
    fakeDb.tables.group_members.push({ group_id: GROUP_1, student_id: rollbackStudentId })
    await assert.rejects(
      () => handleStudentUnlink({ id: 2 }, { studentId: rollbackStudentId }, deps),
      (err) => err.code === '23505'
    )
    const restored = fakeDb.tables.users.find((u) => u.id === rollbackStudentId)
    assert.equal(restored.telegram_id, 40004)
    assert.equal(restored.username, 'rollback_user')
    assert.equal(restored.photo_url, 'https://example.com/photo.jpg')

    const unlinked = await handleStudentUnlink({ id: 2 }, { studentId: STUDENT_1 }, deps)
    assert.equal(unlinked.unlinked, true)
    assert.equal(fakeDb.tables.users.length, 5)
    assert.equal(fakeDb.tables.users.find((u) => u.id === STUDENT_1).telegram_id, null)
    assert.equal(fakeDb.tables.users.find((u) => u.id === STUDENT_1).role, 'student')
    assert.equal(fakeDb.tables.student_claim_tokens.length, 1)
    assert.ok(unlinked.claimToken)
  })
})

