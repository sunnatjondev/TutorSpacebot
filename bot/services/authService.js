import { supabase, requireServiceSupabase, getUserRowByTelegramId, upsertTrustedTelegramUser, requireUserRow, requireGroupOwner, requireSessionOwner } from '../db.js'
import { signSupabaseAppJwt, verifyTelegramInitData } from '../auth.js'
import { getUrlOrigin, escapeHtml, escapeMarkdown, escapeMarkdownV2, buildTelegramUserPayload, getCurrentPeriod, generateInviteToken, buildStudentName } from '../helpers.js'
import { validate } from '../validation.js'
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
          status: 'completed'
        }, { onConflict: 'referred_id' })
      }
    }
  } catch (err) {
    console.error('[processReferral] Warning:', err.message)
  }
}

export async function handleAuthSession(telegramUser) {
  const userRow = await upsertTrustedTelegramUser(telegramUser)
  if (userRow.role === 'teacher') await processReferral(telegramUser, userRow)
  const session = signSupabaseAppJwt(userRow)
  return { ok: true, user: userRow, session }
}

export async function ensureTrialSubscription(teacherId) {
  requireServiceSupabase()
  
  // Check if they already have a subscription
  const { data: existingSub, error: existingSubError } = await supabase
    .from('subscriptions')
    .select('id')
    .eq('teacher_id', teacherId)
    .maybeSingle()

  if (existingSubError) {
    throw new Error('SaaS migration is not applied. Run REAL_DATA_MIGRATION.sql in Supabase.')
  }

  if (existingSub) return // Already has a subscription

  // Get the trial plan
  const { data: trialPlan, error: trialPlanError } = await supabase
    .from('subscription_plans')
    .select('id, trial_days')
    .eq('slug', 'trial')
    .maybeSingle()

  if (trialPlanError) {
    throw new Error('SaaS migration is not applied. Run REAL_DATA_MIGRATION.sql in Supabase.')
  }

  if (!trialPlan) return // Trial plan not found

  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + (trialPlan.trial_days || 14))

  // Create trial subscription
  await supabase.from('subscriptions').insert({
    teacher_id: teacherId,
    plan_id: trialPlan.id,
    status: 'trial',
    expires_at: expiresAt.toISOString()
  })
}

export async function handleAuthRole(telegramUser, body) {
  const requestedRole = ['teacher', 'student', 'parent'].includes(body.role) ? body.role : 'student'

  const userRow = await upsertTrustedTelegramUser(telegramUser, { role: requestedRole })

  if (requestedRole === 'teacher') {
    await ensureTrialSubscription(userRow.id)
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
    .select('id, name, teacher_id')
    .eq('invite_token', inviteToken)
    .maybeSingle()

  if (groupError) throw groupError
  if (!group) return { ok: false, success: false, message: 'Invite not found' }

  // Preserve existing role if user already has one (don't overwrite teacher/parent to student)
  const existingUser = await getUserRowByTelegramId(telegramUser.id)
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
  return { ok: true, success: true, groupName: group.name, role: 'student', user: userRow, session }
}

export async function handleTeacherInviteJoin(telegramUser, body) {
  requireServiceSupabase()
  const token = body.token
  if (!token) throw new Error('Invite token is required')

  const now = new Date().toISOString()
  const { data: invite, error: inviteError } = await supabase
    .from('teacher_invites')
    .select('*')
    .eq('token', token)
    .is('claimed_at', null)
    .gt('expires_at', now)
    .maybeSingle()

  if (inviteError) throw inviteError
  if (!invite) throw new Error('Teacher invitation is invalid or expired')

  const userRow = await upsertTrustedTelegramUser(telegramUser, {
    role: 'teacher',
    salary_type: invite.salary_type || 'fixed',
    salary_rate: invite.salary_rate || 0,
  })

  await supabase
    .from('teacher_invites')
    .update({ claimed_at: now, claimed_by: userRow.id })
    .eq('id', invite.id)

  const session = signSupabaseAppJwt(userRow)
  return { ok: true, user: userRow, session }
}

// ─── Teacher API ───────────────────────────────────────────

export async function checkTeacherSubscription(userId) {
  // In Educational Center mode, all teachers operate under the center agreement without paywalls.
  return {
    active: true,
    status: 'active',
    plan: { slug: 'center', name_uz: 'Markaz', name_ru: 'Центр' },
    limits: {
      maxGroups: null,
      maxStudents: null,
    },
  }
}

