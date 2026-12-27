import { supabase, requireServiceSupabase, getUserRowByTelegramId, upsertTrustedTelegramUser } from '../db.js'
import { signSupabaseAppJwt } from '../auth.js'
import { getCurrentPeriod, buildTelegramUserPayload } from '../helpers.js'
import {
  ensureCenterForOwner,
  getCenterSubscriptionState,
  sanitizeSubscriptionState,
  assertCanAddStudent,
  assertCanAddTeacher,
} from './subscriptionService.js'

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

export async function processReferral(telegramUser, userRow, deps = {}) {
  const db = deps.supabase || supabase
  if (!telegramUser || !userRow) return
  try {
    const startParam = telegramUser.start_param || telegramUser.startParam
    if (!startParam || typeof startParam !== 'string') return
    if (!startParam.startsWith('ref_')) return

    const referrerIdStr = startParam.replace(/^ref_/, '').trim()
    let referrerQuery = db.from('users').select('id')
    if (/^\d+$/.test(referrerIdStr)) {
      referrerQuery = referrerQuery.eq('telegram_id', Number(referrerIdStr))
    } else if (UUID_REGEX.test(referrerIdStr)) {
      referrerQuery = referrerQuery.eq('id', referrerIdStr)
    } else {
      return
    }

    const { data: referrer } = await referrerQuery.maybeSingle()
    if (!referrer || referrer.id === userRow.id) return

    // Block mutual referral rings (A referred B, now B tries to refer A)
    const { data: reverse } = await db
      .from('referrals')
      .select('id')
      .eq('referrer_id', userRow.id)
      .eq('referred_id', referrer.id)
      .maybeSingle()
    if (reverse) return

    // Never overwrite an existing referrer_id (ignoreDuplicates: true)
    const { error } = await db.from('referrals').upsert(
      {
        referrer_id: referrer.id,
        referred_id: userRow.id,
        bonus_days: 7,
        status: 'pending',
      },
      { onConflict: 'referred_id', ignoreDuplicates: true }
    )
    if (error && error.code !== '23505') {
      console.error('[processReferral] Insert warning:', error.message)
    }
  } catch (err) {
    console.error('[processReferral] Warning:', err.message)
  }
}

export async function handleAuthSession(telegramUser, _body = {}, deps = {}) {
  const userRow = await upsertTrustedTelegramUser(telegramUser, {}, deps)
  if (userRow.role === 'teacher' || userRow.role === 'admin') {
    await processReferral(telegramUser, userRow, deps)
  }
  const session = signSupabaseAppJwt(userRow)
  return { ok: true, user: userRow, session }
}

export async function handleAuthRole(telegramUser, body = {}, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()

  const existingUser = await getUserRowByTelegramId(telegramUser.id, {}, deps)
  const requestedRole = ['admin', 'teacher', 'student', 'parent'].includes(body.role) ? body.role : null
  if (!requestedRole) {
    const err = new Error('Invalid role')
    err.status = 400
    throw err
  }

  // Prevent already-assigned accounts from arbitrarily switching roles while retaining center_id / owner_id.
  if (existingUser?.role && existingUser.role !== requestedRole) {
    // Allow onboarding escalation ONLY? No: role changes after assignment require explicit workspace migration/admin action.
    const err = new Error('Forbidden: Role is already assigned and cannot be switched self-service')
    err.status = 403
    err.code = 'ROLE_CHANGE_FORBIDDEN'
    throw err
  }

  // If user somehow already belongs to another center without role, block claiming admin over it.
  if (existingUser?.center_id && requestedRole === 'admin') {
    const { data: center } = await db
      .from('centers')
      .select('owner_id')
      .eq('id', existingUser.center_id)
      .maybeSingle()
    if (center && center.owner_id !== existingUser.id) {
      const err = new Error('Forbidden: You already belong to another learning center')
      err.status = 403
      throw err
    }
  }

  let userRow = await upsertTrustedTelegramUser(telegramUser, { role: requestedRole }, deps)

  if (requestedRole === 'admin' || requestedRole === 'teacher') {
    if (!userRow.center_id) {
      const { center } = await ensureCenterForOwner(userRow, body.centerName, deps)
      userRow = { ...userRow, center_id: center.id }
    } else if (body.centerName && body.centerName.trim()) {
      const { data: center } = await db
        .from('centers')
        .select('id, owner_id')
        .eq('id', userRow.center_id)
        .maybeSingle()
      if (center && center.owner_id === userRow.id) {
        await db
          .from('centers')
          .update({ name: body.centerName.trim().slice(0, 80), updated_at: new Date().toISOString() })
          .eq('id', center.id)
      }
    }
    await processReferral(telegramUser, userRow, deps)
  }

  const session = signSupabaseAppJwt(userRow)
  return { ok: true, user: userRow, session }
}

export async function handleInviteJoin(telegramUser, body = {}, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()

  const inviteToken = body.inviteToken
  if (!inviteToken) {
    const err = new Error('Invite token is required')
    err.status = 400
    throw err
  }

  const { data: group, error: groupError } = await db
    .from('groups')
    .select('id, name, teacher_id, center_id, price_per_month')
    .eq('invite_token', inviteToken)
    .maybeSingle()

  if (groupError) throw groupError
  if (!group) return { ok: false, success: false, message: 'Invite not found' }

  const existingUser = await getUserRowByTelegramId(telegramUser.id, {}, deps)
  if (existingUser?.role && existingUser.role !== 'student') {
    const err = new Error('Only student accounts can join a group via invite link')
    err.status = 403
    err.code = 'ROLE_CONFLICT'
    throw err
  }

  if (group.center_id) {
    try {
      await assertCanAddStudent(group.center_id, existingUser?.id || null, deps)
    } catch (limitErr) {
      return { ok: false, success: false, code: limitErr.message, message: limitErr.message }
    }
  }

  const roleOverride = existingUser?.role ? {} : { role: 'student' }
  const userRow = await upsertTrustedTelegramUser(telegramUser, roleOverride, deps)

  const { error: memberError } = await db
    .from('group_members')
    .upsert({ group_id: group.id, student_id: userRow.id }, { onConflict: 'group_id,student_id' })

  if (memberError) throw memberError

  // Create submissions for active homeworks in this group
  const { data: homeworks, error: hwErr } = await db
    .from('homework')
    .select('id')
    .eq('group_id', group.id)
    .or(`due_at.is.null,due_at.gt.${new Date().toISOString()}`)

  if (hwErr) throw hwErr
  if (homeworks && homeworks.length > 0) {
    const submissions = homeworks.map((hw) => ({
      homework_id: hw.id,
      student_id: userRow.id,
      status: 'pending',
    }))
    const { error: subErr } = await db
      .from('homework_submissions')
      .upsert(submissions, { onConflict: 'homework_id,student_id', ignoreDuplicates: true })
    if (subErr) throw subErr
  }

  const defaultTuition = Math.max(Number(group.price_per_month) || 0, 0)
  if (defaultTuition > 0) {
    const { month, year } = getCurrentPeriod()
    const { error: payInsertErr } = await db.from('payments').insert({
      student_id: userRow.id,
      group_id: group.id,
      teacher_id: group.teacher_id,
      amount: defaultTuition,
      paid_amount: 0,
      period_month: month,
      period_year: year,
      status: 'unpaid',
    })
    if (payInsertErr && payInsertErr.code !== '23505') {
      throw payInsertErr
    }
  }

  const session = signSupabaseAppJwt(userRow)
  return { ok: true, success: true, groupName: group.name, role: userRow.role || 'student', user: userRow, session }
}

export async function handleStudentClaimJoin(telegramUser, body = {}, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()

  const claimToken = body.claimToken
  if (!claimToken || typeof claimToken !== 'string') {
    const err = new Error('Claim token is required')
    err.status = 400
    throw err
  }

  const existingAny = await getUserRowByTelegramId(telegramUser.id, { includeDeactivated: true }, deps)
  if (existingAny?.deactivated_at) {
    const err = new Error('Account has been deactivated')
    err.status = 403
    err.code = 'ACCOUNT_DEACTIVATED'
    throw err
  }
  if (existingAny?.id) {
    const err = new Error('This Telegram account is already registered')
    err.status = 409
    throw err
  }

  const now = new Date().toISOString()

  // Validate token and target manual profile BEFORE burning claimed_at.
  const { data: lookup, error: lookupError } = await db
    .from('student_claim_tokens')
    .select('token, student_id, center_id, claimed_at, expires_at, student:users!student_id(id, telegram_id, role, deactivated_at)')
    .eq('token', claimToken)
    .is('claimed_at', null)
    .gt('expires_at', now)
    .maybeSingle()

  if (lookupError) throw lookupError
  if (!lookup?.student) {
    const err = new Error('Student claim link is invalid or expired')
    err.status = 404
    throw err
  }
  if (lookup.student.deactivated_at || lookup.student.role !== 'student') {
    const err = new Error('Student profile is not claimable')
    err.status = 400
    throw err
  }
  if (lookup.student.telegram_id != null) {
    const err = new Error('This student profile is already linked to Telegram')
    err.status = 409
    throw err
  }

  // Atomically claim token first, and roll back claimed_at if user update fails.
  const { data: claim, error: claimError } = await db
    .from('student_claim_tokens')
    .update({ claimed_at: now, claimed_by_telegram_id: telegramUser.id })
    .eq('token', claimToken)
    .is('claimed_at', null)
    .gt('expires_at', now)
    .select('student_id, center_id')
    .maybeSingle()

  if (claimError) throw claimError
  if (!claim) {
    const err = new Error('Student claim link is invalid or expired')
    err.status = 409
    throw err
  }

  const payload = buildTelegramUserPayload(telegramUser)
  const { data: userRow, error: updateError } = await db
    .from('users')
    .update({
      ...payload,
      role: 'student',
      updated_at: now,
    })
    .eq('id', claim.student_id)
    .is('telegram_id', null)
    .is('deactivated_at', null)
    .select('id, telegram_id, role, center_id, first_name, last_name, username, photo_url, language')
    .single()

  if (updateError) {
    // Release token so user isn't permanently locked out after transient/constraint failure.
    await db
      .from('student_claim_tokens')
      .update({ claimed_at: null, claimed_by_telegram_id: null })
      .eq('token', claimToken)
    throw updateError
  }

  const session = signSupabaseAppJwt(userRow)
  return { ok: true, success: true, user: userRow, session }
}

export async function handleTeacherInviteJoin(telegramUser, body = {}, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()

  const token = body.token
  if (!token) {
    const err = new Error('Invite token is required')
    err.status = 400
    throw err
  }

  const now = new Date().toISOString()

  // Inspect invite and existing user BEFORE burning claimed_at.
  const { data: inviteLookup, error: lookupError } = await db
    .from('teacher_invites')
    .select('*')
    .eq('token', token)
    .is('claimed_at', null)
    .gt('expires_at', now)
    .maybeSingle()

  if (lookupError) throw lookupError
  if (!inviteLookup || !inviteLookup.center_id) {
    const err = new Error('Teacher invitation is invalid or expired')
    err.status = 404
    throw err
  }

  const existingAny = await getUserRowByTelegramId(telegramUser.id, { includeDeactivated: true }, deps)
  if (existingAny?.deactivated_at) {
    const err = new Error('Account has been deactivated')
    err.status = 403
    err.code = 'ACCOUNT_DEACTIVATED'
    throw err
  }

  // Block hijacking existing admins, owners, teachers, students, or parents from another center.
  if (existingAny?.role) {
    const sameCenterAdmin = existingAny.role === 'admin' && existingAny.center_id === inviteLookup.center_id
    if (!sameCenterAdmin) {
      const err = new Error('Forbidden: This Telegram account already belongs to another role or center')
      err.status = 409
      err.code = 'TEACHER_INVITE_ROLE_CONFLICT'
      throw err
    }
  }

  // Re-verify subscription is active & teacher cap hasn't been exceeded (accounting for this pending invite).
  const subState = await getCenterSubscriptionState(inviteLookup.center_id, { includeUsage: true }, deps)
  if (!subState.active) {
    const err = new Error('subscription_expired')
    err.status = 402
    throw err
  }
  if (!existingAny?.role && subState.limits.maxTeachers != null && subState.usage.teachersCount >= subState.limits.maxTeachers) {
    const err = new Error('plan_limit_reached')
    err.status = 403
    throw err
  }
  void assertCanAddTeacher

  // Atomically mark invite claimed.
  const { data: invite, error: inviteError } = await db
    .from('teacher_invites')
    .update({ claimed_at: now })
    .eq('token', token)
    .is('claimed_at', null)
    .gt('expires_at', now)
    .select('*')
    .maybeSingle()

  if (inviteError) throw inviteError
  if (!invite) {
    const err = new Error('Teacher invitation is invalid or already claimed')
    err.status = 409
    throw err
  }

  try {
    const roleOverride = existingAny?.role === 'admin' && existingAny?.center_id === invite.center_id
      ? {}
      : { role: 'teacher' }

    const userRow = await upsertTrustedTelegramUser(telegramUser, {
      ...roleOverride,
      center_id: invite.center_id,
      salary_type: invite.salary_type || 'fixed',
      salary_rate: invite.salary_rate || 0,
    }, deps)

    await db
      .from('teacher_invites')
      .update({ claimed_by: userRow.id })
      .eq('id', invite.id)

    const session = signSupabaseAppJwt(userRow)
    return { ok: true, user: userRow, session }
  } catch (err) {
    // Release claimed_at on failure so the invite isn't burned.
    await db
      .from('teacher_invites')
      .update({ claimed_at: null })
      .eq('id', invite.id)
    throw err
  }
}

export async function checkTeacherSubscription(centerId, deps = {}) {
  const state = await getCenterSubscriptionState(centerId, { includeUsage: true }, deps)
  return sanitizeSubscriptionState(state)
}
