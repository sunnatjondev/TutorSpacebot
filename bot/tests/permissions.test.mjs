import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { requireAdmin, requireCenterId, isSuperAdmin } from '../db.js'
import { handleParentInviteCreate } from '../services/studentService.js'
import { runAutoBilling } from '../crons/autoBilling.js'
import { config } from '../config.js'
import { createFakeSupabase } from './helpers/fakeSupabase.mjs'

const CENTER_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const CENTER_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const TEACHER_A = '11111111-1111-1111-1111-111111111111'
const TEACHER_B = '22222222-2222-2222-2222-222222222222'
const TEACHER_C = '33333333-3333-3333-3333-333333333333'
const STUDENT_1 = '44444444-4444-4444-4444-444444444444'
const PARENT_A = '55555555-5555-5555-5555-555555555555'
const PARENT_B = '66666666-6666-6666-6666-666666666666'

const noop = () => {}

describe('Multi-Tenant SaaS: Real RBAC, Parent Invite Scope & AutoBilling Isolation', () => {
  describe('1. Center Admin & Super Admin Guards (bot/db.js)', () => {
    const centerAdmin = { id: 'admin-a', role: 'admin', center_id: CENTER_A }
    const adminNoCenter = { id: 'admin-0', role: 'admin', center_id: null }
    const teacher = { id: TEACHER_A, role: 'teacher', center_id: CENTER_A }
    const student = { id: STUDENT_1, role: 'student', center_id: null }

    it('allows center admin with center_id and rejects missing center_id / non-admins', () => {
      assert.doesNotThrow(() => requireAdmin(centerAdmin))
      assert.equal(requireCenterId(centerAdmin), CENTER_A)
      assert.throws(() => requireAdmin(adminNoCenter), (err) => err.status === 400)
      assert.throws(() => requireAdmin(teacher), (err) => err.status === 403)
      assert.throws(() => requireAdmin(student), (err) => err.status === 403)
      assert.throws(() => requireAdmin(null), (err) => err.status === 403)
    })

    it('checks super admin telegram id strictly', () => {
      const prev = config.ADMIN_TELEGRAM_ID
      try {
        config.ADMIN_TELEGRAM_ID = 999000111
        assert.equal(isSuperAdmin(999000111), true)
        assert.equal(isSuperAdmin({ id: 999000111 }), true)
        assert.equal(isSuperAdmin(111111111), false)
        config.ADMIN_TELEGRAM_ID = 0
        assert.equal(isSuperAdmin(0), false)
      } finally {
        config.ADMIN_TELEGRAM_ID = prev
      }
    })
  })

  describe('2. handleParentInviteCreate Cross-Center Isolation (real service)', () => {
    function buildDb() {
      return createFakeSupabase({
        users: [
          { id: STUDENT_1, role: 'student', first_name: 'Ali', last_name: 'Test' },
        ],
        groups: [
          { id: 'group-a', center_id: CENTER_A, teacher_id: TEACHER_A, name: 'Center A Group' },
          { id: 'group-b', center_id: CENTER_B, teacher_id: TEACHER_B, name: 'Center B Group' },
        ],
        group_members: [
          { id: 'gm-a', group_id: 'group-a', student_id: STUDENT_1 },
          { id: 'gm-b', group_id: 'group-b', student_id: STUDENT_1 },
        ],
        parent_invites: [],
      })
    }

    it('scopes teacher invite strictly to their own center even when student attends another center', async () => {
      const fakeDb = buildDb()
      const teacherB = { id: TEACHER_B, role: 'teacher', center_id: CENTER_B }
      const deps = {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        requireUserRow: async () => teacherB,
        requireStudentManagedByUser: async () => {},
      }

      const res = await handleParentInviteCreate({ id: 2 }, { studentId: STUDENT_1 }, deps)
      assert.equal(res.ok, true)
      assert.equal(res.centerId, CENTER_B)
      assert.equal(fakeDb.tables.parent_invites[0].center_id, CENTER_B)

      await assert.rejects(
        () => handleParentInviteCreate({ id: 2 }, { studentId: STUDENT_1, centerId: CENTER_A }, deps),
        (err) => err.status === 403
      )
    })

    it('blocks teacher who does not teach the student in their center with 403', async () => {
      const fakeDb = buildDb()
      const teacherC = { id: TEACHER_C, role: 'teacher', center_id: 'cccccccc-cccc-cccc-cccc-cccccccccccc' }
      await assert.rejects(
        () => handleParentInviteCreate({ id: 3 }, { studentId: STUDENT_1 }, {
          supabase: fakeDb,
          requireServiceSupabase: noop,
          requireUserRow: async () => teacherC,
          requireStudentManagedByUser: async () => {},
        }),
        (err) => err.status === 403
      )
      assert.equal(fakeDb.tables.parent_invites.length, 0)
    })

    it('forces student in multiple centers to specify centerId or groupId and blocks foreign center', async () => {
      const fakeDb = buildDb()
      const student = { id: STUDENT_1, role: 'student', center_id: null }
      const deps = {
        supabase: fakeDb,
        requireServiceSupabase: noop,
        requireUserRow: async () => student,
        requireStudentManagedByUser: async () => {},
      }

      await assert.rejects(
        () => handleParentInviteCreate({ id: 4 }, {}, deps),
        (err) => err.status === 400 && err.code === 'CENTER_SELECTION_REQUIRED'
      )

      const byCenter = await handleParentInviteCreate({ id: 4 }, { centerId: CENTER_A }, deps)
      assert.equal(byCenter.centerId, CENTER_A)

      const byGroup = await handleParentInviteCreate({ id: 4 }, { groupId: 'group-b' }, deps)
      assert.equal(byGroup.centerId, CENTER_B)

      await assert.rejects(
        () => handleParentInviteCreate({ id: 4 }, { centerId: 'dddddddd-dddd-dddd-dddd-dddddddddddd' }, deps),
        (err) => err.status === 403
      )
    })
  })

  describe('3. runAutoBilling Parent Notification Center Isolation (real cron)', () => {
    it('notifies only parents linked to group.center_id and skips groups without center_id', async () => {
      const daytimeNow = new Date('2026-12-27T07:00:00.000Z') // 12:00 Asia/Tashkent (outside quiet hours)
      const today = 27
      const fakeDb = createFakeSupabase({
        users: [
          { id: STUDENT_1, telegram_id: 10001, first_name: 'Student', last_name: 'One', language: 'uz' },
          { id: PARENT_A, telegram_id: 20001, first_name: 'ParentA', language: 'uz' },
          { id: PARENT_B, telegram_id: 20002, first_name: 'ParentB', language: 'uz' },
        ],
        groups: [
          { id: 'g-center-a', name: 'English A', teacher_id: TEACHER_A, center_id: CENTER_A, billing_day: today, price_per_month: 300000 },
          { id: 'g-no-center', name: 'Legacy Group', teacher_id: TEACHER_A, center_id: null, billing_day: today, price_per_month: 150000 },
        ],
        group_members: [
          { id: 'gm-1', group_id: 'g-center-a', student_id: STUDENT_1 },
          { id: 'gm-2', group_id: 'g-no-center', student_id: STUDENT_1 },
        ],
        parent_relations: [
          { id: 'pr-a', parent_id: PARENT_A, student_id: STUDENT_1, center_id: CENTER_A },
          { id: 'pr-b', parent_id: PARENT_B, student_id: STUDENT_1, center_id: CENTER_B },
        ],
        subscriptions: [
          { id: 'sub-a', center_id: CENTER_A, status: 'active', expires_at: new Date(daytimeNow.getTime() + 7 * 86400000).toISOString() },
        ],
        payments: [],
      })

      const sentTo = []
      const fakeBot = {
        sendMessage: async (telegramId) => {
          sentTo.push(telegramId)
        },
      }
      const claimAll = async () => true

      await runAutoBilling(fakeBot, fakeDb, claimAll, daytimeNow)

      assert.equal(sentTo.includes(20001), true, 'Parent in Center A must receive notification')
      assert.equal(sentTo.includes(20002), false, 'Parent in Center B must NOT receive notification')

      const parentQueries = fakeDb.queries.filter((q) => q.table === 'parent_relations')
      assert.equal(parentQueries.length, 1, 'Legacy group without center_id must skip parent_relations query')
      assert.deepEqual(parentQueries[0].filters, [
        { op: 'eq', col: 'student_id', val: STUDENT_1 },
        { op: 'eq', col: 'center_id', val: CENTER_A },
      ])
    })
  })
})
