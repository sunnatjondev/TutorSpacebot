import { supabase, requireServiceSupabase, isSuperAdmin, upsertTrustedTelegramUser } from '../db.js'
import { config } from '../config.js'
import {
  TEST_PROFILES,
  TEST_PROFILE_KEYS,
  TEST_TELEGRAM_IDS,
  getTestProfileUser,
  extractStartParam,
} from '../lib/testLab.js'
import {
  handleInviteJoin,
  handleStudentClaimJoin,
  handleTeacherInviteJoin,
  processReferral,
} from './authService.js'
import { ensureCenterForOwner } from './subscriptionService.js'

function assertSuperAdmin(realTelegramUser) {
  if (!isSuperAdmin(realTelegramUser)) {
    const err = new Error('Forbidden: Superadmin access required')
    err.status = 403
    err.code = 'SUPERADMIN_REQUIRED'
    throw err
  }
}

async function consumeParentInvite(db, actor, token, deps = {}) {
  const nowIso = new Date().toISOString()
  const { data: invite, error: lookupError } = await db
    .from('parent_invites')
    .select('id, token, student_id, center_id, used_at, expires_at')
    .eq('token', token)
    .is('used_at', null)
    .gt('expires_at', nowIso)
    .maybeSingle()

  if (lookupError) throw lookupError
  if (!invite) {
    const err = new Error('Parent invite is invalid or expired')
    err.status = 404
    throw err
  }

  const userRow = await upsertTrustedTelegramUser(actor, { role: 'parent' }, deps)
  if (invite.student_id === userRow.id) {
    const err = new Error('Parent and student cannot be the same account')
    err.status = 400
    throw err
  }

  const { data: claimed, error: claimErr } = await db
    .from('parent_invites')
    .update({ used_at: nowIso, used_by: userRow.id })
    .eq('id', invite.id)
    .is('used_at', null)
    .select('id')
    .maybeSingle()

  if (claimErr) throw claimErr
  if (!claimed) {
    const err = new Error('Parent invite was already used')
    err.status = 409
    throw err
  }

  const { error: relErr } = await db
    .from('parent_relations')
    .upsert(
      {
        parent_id: userRow.id,
        student_id: invite.student_id,
        center_id: invite.center_id,
      },
      { onConflict: 'parent_id,student_id,center_id', ignoreDuplicates: true }
    )
  if (relErr) {
    await db.from('parent_invites').update({ used_at: null, used_by: null }).eq('id', invite.id)
    throw relErr
  }

  return {
    ok: true,
    type: 'parent',
    role: 'parent',
    studentId: invite.student_id,
    centerId: invite.center_id,
    user: userRow,
  }
}

export async function handleTestLabStatus(realTelegramUser, _body = {}, deps = {}) {
  assertSuperAdmin(realTelegramUser)
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()

  const { data: users, error } = await db
    .from('users')
    .select('id, telegram_id, role, center_id, first_name, last_name, username, deactivated_at')
    .in('telegram_id', TEST_TELEGRAM_IDS)
  if (error) throw error

  const byTgId = new Map((users || []).map((u) => [Number(u.telegram_id), u]))
  const profiles = TEST_PROFILE_KEYS.map((key) => {
    const base = TEST_PROFILES[key]
    const row = byTgId.get(base.id) || null
    return {
      key,
      telegramId: base.id,
      label: `${base.first_name} ${base.last_name}`,
      exists: Boolean(row),
      role: row?.role || null,
      centerId: row?.center_id || null,
      userId: row?.id || null,
    }
  })

  return {
    ok: true,
    adminTelegramId: Number(realTelegramUser.id),
    botUsername: (config.BOT_USERNAME || '').replace(/^@/, ''),
    profiles,
  }
}

export async function handleTestLabConsumeLink(realTelegramUser, body = {}, deps = {}) {
  assertSuperAdmin(realTelegramUser)
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()

  const profileKey = typeof body.profile === 'string' ? body.profile.trim().toLowerCase() : ''
  const actor = getTestProfileUser(profileKey, realTelegramUser)
  if (!actor) {
    const err = new Error('Invalid test profile. Use: teacher, student, parent, or referral')
    err.status = 400
    throw err
  }

  const startParam = extractStartParam(body.startParam || '')
  if (!startParam) {
    const err = new Error('A valid link or start parameter is required')
    err.status = 400
    throw err
  }

  if (startParam.startsWith('invite_')) {
    const inviteToken = startParam.slice('invite_'.length).trim()
    const res = await handleInviteJoin(actor, { inviteToken }, deps)
    return { ...res, type: 'invite', profile: profileKey, startParam }
  }

  if (startParam.startsWith('tinv_')) {
    const token = startParam.slice('tinv_'.length).trim()
    const res = await handleTeacherInviteJoin(actor, { token }, deps)
    return { ...res, type: 'teacher_invite', profile: profileKey, startParam }
  }

  if (startParam.startsWith('claim_')) {
    const claimToken = startParam.slice('claim_'.length).trim()
    const res = await handleStudentClaimJoin(actor, { claimToken }, deps)
    return { ...res, type: 'student_claim', profile: profileKey, startParam }
  }

  if (startParam.startsWith('parent_')) {
    const token = startParam.slice('parent_'.length).trim()
    const res = await consumeParentInvite(db, actor, token, deps)
    return { ...res, profile: profileKey, startParam }
  }

  if (startParam.startsWith('ref_')) {
    const actorWithRef = { ...actor, start_param: startParam }
    let userRow = await upsertTrustedTelegramUser(actorWithRef, { role: 'teacher' }, deps)
    if (!userRow.center_id) {
      const { center } = await ensureCenterForOwner(userRow, `Test Referral Workspace`, deps)
      userRow = { ...userRow, center_id: center.id }
    }
    await processReferral(actorWithRef, userRow, deps)

    const { data: referralRow } = await db
      .from('referrals')
      .select('id, referrer_id, referred_id, bonus_days, status, created_at')
      .eq('referred_id', userRow.id)
      .maybeSingle()

    return {
      ok: true,
      type: 'referral',
      profile: profileKey,
      startParam,
      referralCreated: Boolean(referralRow),
      referral: referralRow || null,
      user: userRow,
    }
  }

  const err = new Error('Unsupported link prefix. Supported: invite_, parent_, claim_, tinv_, ref_')
  err.status = 400
  throw err
}

async function safeDelete(db, table, col, value) {
  try {
    await db.from(table).delete().eq(col, value)
  } catch {
    // Ignore optional tables or missing rows during synthetic cleanup.
  }
}

export async function handleTestLabReset(realTelegramUser, body = {}, deps = {}) {
  assertSuperAdmin(realTelegramUser)
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()

  const targetKey = typeof body.profile === 'string' ? body.profile.trim().toLowerCase() : 'all'
  const targetKeys = targetKey === 'all'
    ? TEST_PROFILE_KEYS
    : (TEST_PROFILES[targetKey] ? [targetKey] : [])

  if (!targetKeys.length) {
    const err = new Error('Invalid test profile')
    err.status = 400
    throw err
  }

  const targetTgIds = targetKeys.map((k) => TEST_PROFILES[k].id)
  const { data: rows, error } = await db
    .from('users')
    .select('id, telegram_id, center_id')
    .in('telegram_id', targetTgIds)
  if (error) throw error

  const removed = []
  for (const row of rows || []) {
    await safeDelete(db, 'group_members', 'student_id', row.id)
    await safeDelete(db, 'parent_relations', 'parent_id', row.id)
    await safeDelete(db, 'parent_relations', 'student_id', row.id)
    await safeDelete(db, 'parent_invites', 'student_id', row.id)
    await safeDelete(db, 'homework_submissions', 'student_id', row.id)
    await safeDelete(db, 'attendance', 'student_id', row.id)
    await safeDelete(db, 'payments', 'student_id', row.id)
    await safeDelete(db, 'referrals', 'referred_id', row.id)
    await safeDelete(db, 'referrals', 'referrer_id', row.id)
    await safeDelete(db, 'student_claim_tokens', 'student_id', row.id)

    // Delete only centers owned by this synthetic test user.
    const { data: ownedCenters } = await db.from('centers').select('id').eq('owner_id', row.id)
    for (const center of ownedCenters || []) {
      await safeDelete(db, 'subscriptions', 'center_id', center.id)
      await safeDelete(db, 'billing_transactions', 'center_id', center.id)
      await safeDelete(db, 'groups', 'center_id', center.id)
      await safeDelete(db, 'rooms', 'center_id', center.id)
      await safeDelete(db, 'teacher_invites', 'center_id', center.id)
      await safeDelete(db, 'centers', 'id', center.id)
    }

    await safeDelete(db, 'users', 'id', row.id)
    removed.push(Number(row.telegram_id))
  }

  return { ok: true, removedTelegramIds: removed, profiles: targetKeys }
}
