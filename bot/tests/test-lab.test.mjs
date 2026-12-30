import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { config } from '../config.js'
import { resolveTestActor, extractStartParam, TEST_PROFILES } from '../lib/testLab.js'
import {
  handleTestLabStatus,
  handleTestLabConsumeLink,
  handleTestLabReset,
} from '../services/testLabService.js'
import { createFakeSupabase } from './helpers/fakeSupabase.mjs'

const SUPERADMIN_TG_ID = 777000111
const NORMAL_TG_ID = 111222333
const ADMIN_USER_ID = '11111111-1111-1111-1111-111111111111'
const CENTER_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const GROUP_1 = '22222222-2222-2222-2222-222222222222'

describe('Superadmin Test Lab security & single-account link testing', () => {
  let prevAdminId

  before(() => {
    prevAdminId = config.ADMIN_TELEGRAM_ID
    config.ADMIN_TELEGRAM_ID = SUPERADMIN_TG_ID
    config.SUPERADMIN_TELEGRAM_ID = SUPERADMIN_TG_ID
  })

  after(() => {
    config.ADMIN_TELEGRAM_ID = prevAdminId
    config.SUPERADMIN_TELEGRAM_ID = prevAdminId
  })

  it('ignores x-test-act-as completely for non-superadmin users', () => {
    const normalUser = { id: NORMAL_TG_ID, first_name: 'Regular' }
    assert.equal(resolveTestActor(normalUser, 'student'), normalUser)
    assert.equal(resolveTestActor(normalUser, 'parent'), normalUser)
    assert.equal(resolveTestActor(normalUser, 'teacher'), normalUser)
  })

  it('resolves synthetic test profiles ONLY for SUPERADMIN_TELEGRAM_ID', () => {
    const admin = { id: SUPERADMIN_TG_ID, first_name: 'Owner', language_code: 'ru' }
    assert.equal(resolveTestActor(admin, ''), admin)
    assert.equal(resolveTestActor(admin, 'admin'), admin)

    const studentActor = resolveTestActor(admin, 'student')
    assert.equal(studentActor.id, TEST_PROFILES.student.id)
    assert.equal(studentActor.language_code, 'ru')

    const parentActor = resolveTestActor(admin, 'parent')
    assert.equal(parentActor.id, TEST_PROFILES.parent.id)
  })

  it('extracts start and startapp params from raw tokens and full Telegram links', () => {
    assert.equal(extractStartParam('invite_abc123'), 'invite_abc123')
    assert.equal(extractStartParam('https://t.me/my_bot?start=ref_777000111'), 'ref_777000111')
    assert.equal(extractStartParam('https://t.me/my_bot/app?startapp=parent_xyz'), 'parent_xyz')
    assert.equal(extractStartParam('   '), '')
  })

  it('blocks non-superadmin callers from all Test Lab endpoints with 403', async () => {
    const fakeDb = createFakeSupabase({ users: [] })
    const deps = { supabase: fakeDb, requireServiceSupabase: () => {} }
    const normalUser = { id: NORMAL_TG_ID, first_name: 'Regular' }

    await assert.rejects(() => handleTestLabStatus(normalUser, {}, deps), (err) => err.status === 403)
    await assert.rejects(() => handleTestLabConsumeLink(normalUser, { profile: 'student', startParam: 'invite_x' }, deps), (err) => err.status === 403)
    await assert.rejects(() => handleTestLabReset(normalUser, { profile: 'all' }, deps), (err) => err.status === 403)
  })

  it('lets superadmin run real invite_ and self-referral links and reset only synthetic profiles', async () => {
    const fakeDb = createFakeSupabase({
      users: [
        { id: ADMIN_USER_ID, telegram_id: SUPERADMIN_TG_ID, role: 'admin', center_id: CENTER_A, first_name: 'Owner' },
      ],
      centers: [
        { id: CENTER_A, name: 'Main Center', owner_id: ADMIN_USER_ID },
      ],
      subscriptions: [
        { id: 'sub-a', center_id: CENTER_A, status: 'active', expires_at: new Date(Date.now() + 14 * 86400000).toISOString(), max_students: 100, max_teachers: 10 },
      ],
      groups: [
        { id: GROUP_1, name: 'IELTS', teacher_id: ADMIN_USER_ID, center_id: CENTER_A, invite_token: 'tok_ielts', price_per_month: 500000 },
      ],
      group_members: [],
      homework: [],
      homework_submissions: [],
      payments: [],
      referrals: [],
    }, {
      create_center_with_trial: async (params, tables) => {
        const center = { id: 'cccccccc-cccc-cccc-cccc-cccccccccccc', name: params.p_name || 'Test Center', owner_id: params.p_owner_id }
        tables.centers.push(center)
        const sub = { id: 'sub-test-ref', center_id: center.id, status: 'trial', expires_at: new Date(Date.now() + 14 * 86400000).toISOString() }
        tables.subscriptions.push(sub)
        return { data: { center, subscription: sub }, error: null }
      },
    })
    const deps = { supabase: fakeDb, requireServiceSupabase: () => {} }
    const admin = { id: SUPERADMIN_TG_ID, first_name: 'Owner' }

    // 1. Consume group invite as synthetic Test Student
    const inviteRes = await handleTestLabConsumeLink(admin, {
      profile: 'student',
      startParam: 'https://t.me/my_bot?start=invite_tok_ielts',
    }, deps)
    assert.equal(inviteRes.ok, true)
    assert.equal(inviteRes.role, 'student')
    assert.equal(fakeDb.tables.group_members.length, 1)

    // 2. Consume self-referral link as synthetic Test Referral pointing to real admin
    const refRes = await handleTestLabConsumeLink(admin, {
      profile: 'referral',
      startParam: `ref_${SUPERADMIN_TG_ID}`,
    }, deps)
    assert.equal(refRes.ok, true)
    assert.equal(refRes.referralCreated, true)
    assert.equal(refRes.referral.referrer_id, ADMIN_USER_ID)

    // 3. Reset cleans ONLY synthetic test profiles and keeps real admin intact
    const resetRes = await handleTestLabReset(admin, { profile: 'all' }, deps)
    assert.equal(resetRes.ok, true)
    assert.equal(resetRes.removedTelegramIds.includes(TEST_PROFILES.student.id), true)
    assert.equal(resetRes.removedTelegramIds.includes(TEST_PROFILES.referral.id), true)
    assert.equal(fakeDb.tables.users.some((u) => u.telegram_id === SUPERADMIN_TG_ID), true)
  })
})
