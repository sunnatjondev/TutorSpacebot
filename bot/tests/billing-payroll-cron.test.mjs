import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { handleBillingSubmitPayment } from '../services/billingService.js'
import { handleAdminPayroll, handleAdminMarkSalaryPaid } from '../services/adminService.js'
import { handleTeacherSalary } from '../services/teacherService.js'
import { handleStudentRate } from '../services/groupService.js'
import { handleUserDelete } from '../services/userService.js'
import { runAutoBilling } from '../crons/autoBilling.js'
import { runGenerateSessions } from '../crons/generateSessions.js'
import { runSubscriptionReminder } from '../crons/subscriptionReminder.js'
import { createNotificationClaimer } from '../cron.js'
import { buildPaymentsCsv } from '../services/exportService.js'
import { getCurrentPeriod } from '../helpers.js'
import { createFakeSupabase } from './helpers/fakeSupabase.mjs'

const CENTER_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const ADMIN_A = '11111111-1111-1111-1111-111111111111'
const TEACHER_A = '22222222-2222-2222-2222-222222222222'
const STUDENT_1 = '44444444-4444-4444-4444-444444444444'

const noop = () => {}

describe('Billing, Payroll, Transfer, Cron & CSV Integrity', () => {
  it('blocks handleBillingSubmitPayment from reverting an already paid transaction (CAS 409)', async () => {
    const fakeDb = createFakeSupabase({
      centers: [{ id: CENTER_A, name: 'Center A', owner_id: ADMIN_A }],
      billing_transactions: [
        { id: 'tx-paid', center_id: CENTER_A, requested_by: ADMIN_A, teacher_id: ADMIN_A, status: 'paid', amount: 150000 },
      ],
    })

    await assert.rejects(
      () => handleBillingSubmitPayment({ id: 1 }, { orderId: 'tx-paid' }, {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        requireUserRow: async () => ({ id: ADMIN_A, role: 'admin', center_id: CENTER_A }),
        sendBotMessage: async () => ({ sent: false, skipped: true }),
      }),
      (err) => err.status === 409
    )
    assert.equal(fakeDb.tables.billing_transactions[0].status, 'paid')
  })

  it('uses center_id-scoped salary_payouts snapshots and refuses to overwrite already paid rows', async () => {
    const fakeDb = createFakeSupabase({
      users: [
        { id: ADMIN_A, role: 'admin', center_id: CENTER_A },
        { id: TEACHER_A, role: 'teacher', center_id: CENTER_A, first_name: 'Teacher', last_name: 'One', salary_type: 'percent', salary_rate: 50 },
      ],
      groups: [{ id: 'g-1', center_id: CENTER_A, teacher_id: TEACHER_A, name: 'Math' }],
      sessions: [],
      payments: [
        { id: 'p-1', group_id: 'g-1', status: 'paid', period_month: 5, period_year: 2026, amount: 1000000, paid_amount: 1000000 },
      ],
      salary_payouts: [],
    })

    const adminDeps = {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => ({ id: ADMIN_A, role: 'admin', center_id: CENTER_A }),
      autoCompleteExpiredSessions: async () => {},
    }

    const first = await handleAdminMarkSalaryPaid({ id: 1 }, { teacherId: TEACHER_A, month: 5, year: 2026, status: 'paid' }, adminDeps)
    assert.equal(first.calculatedAmount, 500000)
    assert.equal(fakeDb.tables.salary_payouts[0].center_id, CENTER_A)

    // Even if teacher's salary_rate changes later, paid snapshot stays immutable (idempotent alreadyPaid: true)
    fakeDb.tables.users[1].salary_rate = 10
    fakeDb.tables.payments.push({ id: 'p-2', group_id: 'g-1', status: 'paid', period_month: 5, period_year: 2026, amount: 2000000, paid_amount: 2000000 })

    const repeat = await handleAdminMarkSalaryPaid({ id: 1 }, { teacherId: TEACHER_A, month: 5, year: 2026, status: 'paid' }, adminDeps)
    assert.equal(repeat.alreadyPaid, true)
    assert.equal(repeat.calculatedAmount, 500000)
    assert.equal(fakeDb.tables.salary_payouts[0].amount, 500000)

    const payroll = await handleAdminPayroll({ id: 1 }, { month: 5, year: 2026 }, adminDeps)
    assert.equal(payroll.payroll[0].status, 'paid')
    assert.equal(payroll.payroll[0].calculatedAmount, 500000)

    const mySalary = await handleTeacherSalary({ id: 2 }, { month: 5, year: 2026 }, {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => fakeDb.tables.users[1],
      autoCompleteExpiredSessions: async () => {},
    })
    assert.equal(mySalary.status, 'paid')
    assert.equal(mySalary.calculatedAmount, 500000)
  })

  it('prevents handleStudentRate from overwriting an already paid payment', async () => {
    const { month, year } = getCurrentPeriod()
    const fakeDb = createFakeSupabase({
      groups: [{ id: 'g-1', center_id: CENTER_A, teacher_id: TEACHER_A }],
      group_members: [{ id: 'gm-1', group_id: 'g-1', student_id: STUDENT_1 }],
      payments: [
        { id: 'p-paid', student_id: STUDENT_1, group_id: 'g-1', teacher_id: TEACHER_A, period_month: month, period_year: year, amount: 300000, paid_amount: 300000, status: 'paid' },
      ],
    })

    await assert.rejects(
      () => handleStudentRate({ id: 2 }, { groupId: 'g-1', studentId: STUDENT_1, amount: 100000 }, {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        requireUserRow: async () => ({ id: TEACHER_A, role: 'teacher', center_id: CENTER_A }),
      }),
      (err) => err.status === 409 && err.code === 'PAYMENT_ALREADY_PAID'
    )
    assert.equal(fakeDb.tables.payments[0].amount, 300000)
  })

  it('preserves center subscriptions & billing_transactions on transfer_center and rejects multi-center owners', async () => {
    const fakeDb = createFakeSupabase({
      users: [
        { id: ADMIN_A, telegram_id: 1, role: 'admin', center_id: CENTER_A },
        { id: TEACHER_A, telegram_id: 2, role: 'teacher', center_id: CENTER_A },
      ],
      centers: [{ id: CENTER_A, name: 'Center A', owner_id: ADMIN_A }],
      subscriptions: [{ id: 'sub-a', center_id: CENTER_A, teacher_id: ADMIN_A, status: 'active' }],
      billing_transactions: [{ id: 'tx-a', center_id: CENTER_A, teacher_id: ADMIN_A, requested_by: ADMIN_A, status: 'paid' }],
      groups: [],
      teacher_invites: [],
    })

    const res = await handleUserDelete({ id: 1 }, { transferOwnerId: TEACHER_A }, {
      supabase: fakeDb,
      requireServiceSupabase: noop,
      requireUserRow: async () => fakeDb.tables.users[0],
    })
    assert.equal(res.ok, true)
    assert.equal(fakeDb.tables.centers[0].owner_id, TEACHER_A)
    assert.equal(fakeDb.tables.users.find((u) => u.id === TEACHER_A).role, 'admin')
    assert.equal(fakeDb.tables.subscriptions.length, 1)
    assert.equal(fakeDb.tables.subscriptions[0].teacher_id, TEACHER_A)
    assert.equal(fakeDb.tables.billing_transactions.length, 1)
    assert.equal(fakeDb.tables.billing_transactions[0].teacher_id, TEACHER_A)

    // Multi-center owner transfer must be rejected with 400
    const multiDb = createFakeSupabase({
      users: [
        { id: ADMIN_A, telegram_id: 1, role: 'admin', center_id: CENTER_A },
        { id: TEACHER_A, telegram_id: 2, role: 'teacher', center_id: CENTER_A },
      ],
      centers: [
        { id: CENTER_A, name: 'Center A', owner_id: ADMIN_A },
        { id: 'center-b', name: 'Center B', owner_id: ADMIN_A },
      ],
      groups: [],
    })

    await assert.rejects(
      () => handleUserDelete({ id: 1 }, { transferOwnerId: TEACHER_A }, {
        supabase: multiDb,
        requireServiceSupabase: noop,
        requireUserRow: async () => multiDb.tables.users[0],
      }),
      (err) => err.status === 400 && err.code === 'multiple_centers_owned'
    )
  })

  it('autoBilling passes numeric telegram_id (never UUID) to claimNotification and clamps billing days 29-31 on Feb 28', async () => {
    // 2027-02-28 06:00 UTC === 2027-02-28 11:00 Asia/Tashkent (non-leap February last day)
    const now = new Date('2027-02-28T06:00:00.000Z')
    const fakeDb = createFakeSupabase({
      users: [
        { id: STUDENT_1, telegram_id: 900100, first_name: 'Student', last_name: 'One', language: 'uz' },
      ],
      groups: [
        { id: 'g-31', name: 'EndOfMonth', teacher_id: TEACHER_A, center_id: CENTER_A, billing_day: 31, price_per_month: 250000 },
        { id: 'g-29', name: 'Day29', teacher_id: TEACHER_A, center_id: CENTER_A, billing_day: 29, price_per_month: 200000 },
        { id: 'g-15', name: 'MidMonth', teacher_id: TEACHER_A, center_id: CENTER_A, billing_day: 15, price_per_month: 150000 },
      ],
      group_members: [
        { id: 'gm-31', group_id: 'g-31', student_id: STUDENT_1 },
        { id: 'gm-29', group_id: 'g-29', student_id: STUDENT_1 },
        { id: 'gm-15', group_id: 'g-15', student_id: STUDENT_1 },
      ],
      subscriptions: [
        { id: 'sub-a', center_id: CENTER_A, status: 'active', expires_at: '2027-12-01T00:00:00.000Z' },
      ],
      parent_relations: [],
      payments: [],
      bot_notification_events: [],
    })

    const claimer = createNotificationClaimer(fakeDb)
    const sent = []
    const fakeBot = { sendMessage: async (id, text) => { sent.push({ id, text }) } }

    await runAutoBilling(fakeBot, fakeDb, claimer, now)

    assert.equal(fakeDb.tables.payments.length, 2)
    assert.deepEqual(
      fakeDb.tables.payments.map((p) => p.group_id).sort(),
      ['g-29', 'g-31']
    )
    assert.equal(fakeDb.tables.bot_notification_events.length, 2)
    for (const ev of fakeDb.tables.bot_notification_events) {
      assert.equal(ev.recipient_telegram_id, 900100)
    }

    // Fail-closed dedupe check: non-23505 DB error must return false
    fakeDb.injectErrorOnce({ table: 'bot_notification_events', op: 'insert' }, { code: '08006', message: 'connection failure' })
    const denied = await claimer('auto_bill_create', 'entity-err', 900100)
    assert.equal(denied, false)
  })

  it('generateSessions handles Asia/Tashkent localHours < 5 without backward day drift', async () => {
    // 2026-12-27 05:00 UTC === Sunday 2026-12-27 10:00 Asia/Tashkent -> +1 day = Monday 2026-12-28 (dayOfWeek = 1)
    const now = new Date('2026-12-27T05:00:00.000Z')
    const fakeDb = createFakeSupabase({
      groups: [
        { id: 'g-early', schedule_template: [{ dayOfWeek: 1, time: '02:30' }] },
      ],
      sessions: [],
    })

    await runGenerateSessions(fakeDb, now)
    assert.equal(fakeDb.tables.sessions.length, 1)
    // 2026-12-28 02:30 Asia/Tashkent (UTC+5) === 2026-12-27T21:30:00.000Z
    assert.equal(fakeDb.tables.sessions[0].scheduled_at, '2026-12-27T21:30:00.000Z')
  })

  it('subscriptionReminder uses CAS so concurrently renewed subscriptions are not reverted to expired', async () => {
    const now = new Date('2026-12-27T12:00:00.000Z')
    const fakeDb = createFakeSupabase({
      users: [{ id: ADMIN_A, telegram_id: 30001, language: 'uz' }],
      centers: [{ id: CENTER_A, name: 'Center A', owner_id: ADMIN_A }],
      subscriptions: [
        { id: 'sub-race', center_id: CENTER_A, status: 'active', expires_at: '2026-12-26T00:00:00.000Z' },
      ],
    })

    // Simulate concurrent renewal flipping expires_at into the future before CAS UPDATE runs
    const origFrom = fakeDb.from.bind(fakeDb)
    fakeDb.from = (table) => {
      const builder = origFrom(table)
      if (table === 'subscriptions') {
        const origUpdate = builder.update.bind(builder)
        builder.update = (payload) => {
          fakeDb.tables.subscriptions[0].expires_at = '2027-01-26T00:00:00.000Z'
          return origUpdate(payload)
        }
      }
      return builder
    }

    const sent = []
    await runSubscriptionReminder({ sendMessage: async (id) => sent.push(id) }, fakeDb, async () => true, now)
    assert.equal(fakeDb.tables.subscriptions[0].status, 'active')
    assert.equal(sent.length, 0)
  })

  it('buildPaymentsCsv adds UTF-8 BOM, quotes ru-RU comma timestamps, and neutralizes formula injection', () => {
    const csv = buildPaymentsCsv([
      {
        student: { first_name: '=CMD()', last_name: '+SUM(A1)' },
        group: { name: '@EvilGroup' },
        period_month: 5,
        period_year: 2026,
        amount: 350000,
        paid_amount: 150000,
        status: 'partial',
        method: '-cash',
        note: 'line1',
        paid_at: '2026-05-01T12:30:00.000Z',
      },
    ])

    assert.equal(csv.startsWith('\uFEFF'), true)
    assert.match(csv, /"'=CMD\(\) \+SUM\(A1\)"/)
    assert.match(csv, /"'@EvilGroup"/)
    assert.match(csv, /"'-cash"/)
    assert.match(csv, /"150000"/)
    // ru-RU localized timestamp contains a comma and must stay inside double quotes
    assert.match(csv, /"01\.05\.2026, 17:30:00"/)
  })
})
