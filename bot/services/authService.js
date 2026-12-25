import { supabase, requireServiceSupabase, getUserRowByTelegramId, upsertTrustedTelegramUser } from '../db.js'
import { signSupabaseAppJwt } from '../auth.js'
import { getCurrentPeriod, buildTelegramUserPayload } from '../helpers.js'
import {
  ensureCenterForOwner,
  getCenterSubscriptionState,
  sanitizeSubscriptionState,
  assertCanAddStudent,
} from './subscriptionService.js'

export async function processReferral(telegramUser, userRow) {
  if (!telegramUser || !userRow) return
  try {
    const startParam = telegramUser.start_param || telegramUser.startParam
    if (!startParam || typeof startParam !== 'string') return

    if (startParam.startsWith('ref_')) {
      const referrerIdStr = startParam.replace(/^ref_/, '')

      let referrerQuery = supabase.from('users').select('id')
      if (/^\d+$/.test(referrerIdStr)) {
        referrerQuery = referrerQuery.eq('telegram_id', Number(referrerIdStr))
      } else {
        referrerQuery = referrerQuery.eq('id', referrerIdStr)
      }

      const { data: referrer } = await referrerQuery.maybeSingle()

      if (referrer && referrer.id !== userRow.id) {
        await supabase.from('referrals').upsert({
          referrer_id: referrer.id,
          referred_id: userRow.id,
          bonus_days: 7,
          status: 'completed',
        }, { onConflict: 'referred_id' })
      }
    }
  } catch (err) {
    console.error('[processReferral] Warning:', err.message)
  }
}

export async function handleAuthSession(telegramUser) {
  const userRow = await upsertTrustedTelegramUser(telegramUser)
  if (userRow.role === 'teacher' || userRow.role === 'admin') {
    await processReferral(telegramUser, userRow)
  }
  const session = signSupabaseAppJwt(userRow)
  return { ok: true, user: userRow, session }
}

export async function handleAuthRole(telegramUser, body) {
  requireServiceSupabase()
  const existingUser = await getUserRowByTelegramId(telegramUser.id)
  const requestedRole = ['admin', 'teacher', 'student', 'parent'].includes(body.role) ? body.role : 'student'

  // If user is already an invited teacher inside someone else's center, prevent claiming admin over that center.
  if (existingUser?.center_id && requestedRole === 'admin' && existingUser.role !== 'admin') {
    const { data: center } = await supabase
      .from('centers')
      .select('owner_id')
      .eq('id', existingUser.center_id)
      .maybeSingle()
    if (center && center.owner_id !== existingUser.id) {
      const err = new Error('Forbidden: You already belong to another learning center as a teacher')
      err.status = 403
      throw err
    }
  }

  let userRow = await upsertTrustedTelegramUser(telegramUser, { role: requestedRole })

  if (requestedRole === 'admin' || requestedRole === 'teacher') {
    if (!userRow.center_id) {
      const { center } = await ensureCenterForOwner(userRow, body.centerName)
      userRow = { ...userRow, center_id: center.id }
    } else if (body.centerName && body.centerName.trim()) {
      const { data: center } = await supabase
        .from('centers')
        .select('id, owner_id')
        .eq('id', userRow.center_id)
        .maybeSingle()
      if (center && center.owner_id === userRow.id) {
        await supabase
          .from('centers')
          .update({ name: body.centerName.trim().slice(0, 80), updated_at: new Date().toISOString() })
          .eq('id', center.id)
      }
    }
    await processReferral(telegramUser, userRow)
  }

  const session = signSupabaseAppJwt(userRow)
  return { ok: true, user: userRow, session }
}

export async function handleInviteJoin(telegramUser, body) {
  requireServiceSupabase()
  const inviteToken = body.inviteToken
  if (!inviteToken) throw new Error('Invite token is required')

  const { data: group, error: groupError } = await supabase
    .from('groups')
    .select('id, name, teacher_id, center_id')
    .eq('invite_token', inviteToken)
    .maybeSingle()

  if (groupError) throw groupError
  if (!group) return { ok: false, success: false, message: 'Invite not found' }

  // Preserve existing role if user already has one (don't overwrite admin/teacher/parent to student)
  const existingUser = await getUserRowByTelegramId(telegramUser.id)

  if (group.center_id) {
    try {
      await assertCanAddStudent(group.center_id, existingUser?.id || null)
    } catch (limitErr) {
      return { ok: false, success: false, code: limitErr.message, message: limitErr.message }
    }
  }

  const roleOverride = existingUser?.role ? {} : { role: 'student' }
  const userRow = await upsertTrustedTelegramUser(telegramUser, roleOverride)

  const { error: memberError } = await supabase
    .from('group_members')
    .upsert({ group_id: group.id, student_id: userRow.id }, { onConflict: 'group_id,student_id' })

  if (memberError) throw memberError

  // Create submissions for active homeworks in this group
  const { data: homeworks } = await supabase
    .from('homework')
    .select('id')
    .eq('group_id', group.id)
    .gt('due_at', new Date().toISOString())

  if (homeworks && homeworks.length > 0) {
    const submissions = homeworks.map((hw) => ({
      homework_id: hw.id,
      student_id: userRow.id,
      status: 'pending',
    }))
    await supabase.from('homework_submissions').upsert(submissions, { onConflict: 'homework_id,student_id' })
  }

  const { month, year } = getCurrentPeriod()
  const { data: existingPayment } = await supabase
    .from('payments')
    .select('id')
    .eq('student_id', userRow.id)
    .eq('group_id', group.id)
    .eq('period_month', month)
    .eq('period_year', year)
    .maybeSingle()

  if (!existingPayment) {
    await supabase.from('payments').insert({
      student_id: userRow.id,
      group_id: group.id,
      teacher_id: group.teacher_id,
      amount: 0,
      period_month: month,
      period_year: year,
      status: 'unpaid',
    })
  }

  const session = signSupabaseAppJwt(userRow)
  return { ok: true, success: true, groupName: group.name, role: userRow.role || 'student', user: userRow, session }
}

export async function handleStudentClaimJoin(telegramUser, body) {
  requireServiceSupabase()
  const claimToken = body.claimToken
  if (!claimToken || typeof claimToken !== 'string') {
    throw new Error('Claim token is required')
  }

  const existingTelegramUser = await getUserRowByTelegramId(telegramUser.id)
  if (existingTelegramUser?.id) {
    const err = new Error('This Telegram account is already registered')
    err.status = 409
    throw err
  }

  const now = new Date().toISOString()
  const { data: claim, error: claimError } = await supabase
    .from('student_claim_tokens')
    .update({ claimed_at: now, claimed_by_telegram_id: telegramUser.id })
    .eq('token', claimToken)
    .is('claimed_at', null)
    .gt('expires_at', now)
    .select('student_id, center_id, student:users!student_id(id, telegram_id, role)')
    .maybeSingle()

  if (claimError) throw claimError
  if (!claim?.student) {
    throw new Error('Student claim link is invalid or expired')
  }
  if (claim.student.telegram_id != null) {
    throw new Error('This student profile is already linked to Telegram')
  }

  const payload = buildTelegramUserPayload(telegramUser)
  const { data: userRow, error: updateError } = await supabase
    .from('users')
    .update({
      ...payload,
      role: 'student',
      updated_at: now,
    })
    .eq('id', claim.student_id)
    .is('telegram_id', null)
    .select('id, telegram_id, role, center_id, first_name, last_name, username, photo_url, language')
    .single()

  if (updateError) throw updateError

  const session = signSupabaseAppJwt(userRow)
  return { ok: true, success: true, user: userRow, session }
}

export async function handleTeacherInviteJoin(telegramUser, body) {
  requireServiceSupabase()
  const token = body.token
  if (!token) throw new Error('Invite token is required')

  const now = new Date().toISOString()
  const { data: invite, error: inviteError } = await supabase
    .from('teacher_invites')
    .update({ claimed_at: now })
    .eq('token', token)
    .is('claimed_at', null)
    .gt('expires_at', now)
    .select('*')
    .maybeSingle()

  if (inviteError) throw inviteError
  if (!invite) throw new Error('Teacher invitation is invalid or expired')

  if (!invite.center_id) {
    throw new Error('Teacher invitation is missing center assignment')
  }

  const existingUser = await getUserRowByTelegramId(telegramUser.id)
  const roleOverride = existingUser?.role === 'admin' && existingUser?.center_id === invite.center_id
    ? {}
    : { role: 'teacher' }

  const userRow = await upsertTrustedTelegramUser(telegramUser, {
    ...roleOverride,
    center_id: invite.center_id,
    salary_type: invite.salary_type || 'fixed',
    salary_rate: invite.salary_rate || 0,
  })

  await supabase
    .from('teacher_invites')
    .update({ claimed_by: userRow.id })
    .eq('id', invite.id)

  const session = signSupabaseAppJwt(userRow)
  return { ok: true, user: userRow, session }
}

export async function checkTeacherSubscription(centerId) {
  const state = await getCenterSubscriptionState(centerId, { includeUsage: true })
  return sanitizeSubscriptionState(state)
}

