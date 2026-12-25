import { supabase, requireServiceSupabase } from '../db.js'
import { config } from '../config.js'

export function normalizeCenterName(rawName, fallbackUser) {
  const cleaned = typeof rawName === 'string' ? rawName.trim().slice(0, 80) : ''
  if (cleaned) return cleaned
  const first = fallbackUser?.first_name?.trim() || 'TutorSpace'
  return `${first} Center`
}

export async function ensureTrialSubscriptionForCenter(centerId, ownerId = null) {
  requireServiceSupabase()

  const { data: existingSub, error: existingSubError } = await supabase
    .from('subscriptions')
    .select('id, center_id, plan_id, status, starts_at, expires_at, auto_renew')
    .eq('center_id', centerId)
    .maybeSingle()

  if (existingSubError) {
    throw new Error('SaaS migration is not applied. Run sql/02_SAAS_MULTITENANT.sql in Supabase.')
  }

  if (existingSub) return existingSub

  const { data: trialPlan, error: trialPlanError } = await supabase
    .from('subscription_plans')
    .select('id, trial_days')
    .eq('slug', 'trial')
    .maybeSingle()

  if (trialPlanError) {
    throw new Error('SaaS migration is not applied. Run sql/02_SAAS_MULTITENANT.sql in Supabase.')
  }

  if (!trialPlan) {
    throw new Error('Trial subscription plan is missing. Run sql/02_SAAS_MULTITENANT.sql in Supabase.')
  }

  const trialDays = Number(trialPlan.trial_days) > 0 ? Number(trialPlan.trial_days) : config.TRIAL_DAYS
  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + trialDays)

  const { data: created, error: createError } = await supabase
    .from('subscriptions')
    .insert({
      center_id: centerId,
      teacher_id: ownerId,
      plan_id: trialPlan.id,
      status: 'trial',
      starts_at: new Date().toISOString(),
      expires_at: expiresAt.toISOString(),
      auto_renew: false,
    })
    .select('id, center_id, plan_id, status, starts_at, expires_at, auto_renew')
    .single()

  if (createError) throw createError
  return created
}

export async function ensureCenterForOwner(userRow, preferredName = null, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()

  const centerName = normalizeCenterName(preferredName, userRow)
  const { data, error } = await supabaseClient.rpc('create_center_with_trial', {
    p_owner_id: userRow.id,
    p_center_name: centerName,
    p_default_trial_days: config.TRIAL_DAYS,
  })

  if (error) {
    throw new Error(`Failed to create center workspace: ${error.message}`)
  }

  return {
    center: data?.center || null,
    subscription: data?.subscription || null,
  }
}

export async function getActivePlans() {
  requireServiceSupabase()
  const { data, error } = await supabase
    .from('subscription_plans')
    .select('id, slug, name_uz, name_ru, price_uzs, max_teachers, max_groups, max_students, trial_days, sort_order')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('price_uzs', { ascending: true })

  if (error) throw error
  return data || []
}

export async function getCenterUsage(centerId, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()
  if (!centerId) {
    return { teachersCount: 0, pendingInvitesCount: 0, groupsCount: 0, studentsCount: 0, studentIds: new Set() }
  }

  const nowIso = new Date().toISOString()

  const [teachersRes, invitesRes, groupsRes] = await Promise.all([
    supabaseClient
      .from('users')
      .select('id', { count: 'exact', head: true })
      .eq('center_id', centerId)
      .eq('role', 'teacher'),
    supabaseClient
      .from('teacher_invites')
      .select('id', { count: 'exact', head: true })
      .eq('center_id', centerId)
      .is('claimed_at', null)
      .gt('expires_at', nowIso),
    supabaseClient
      .from('groups')
      .select('id')
      .eq('center_id', centerId),
  ])

  if (teachersRes.error) throw teachersRes.error
  if (invitesRes.error) throw invitesRes.error
  if (groupsRes.error) throw groupsRes.error

  const groupIds = (groupsRes.data || []).map((g) => g.id)
  const studentIds = new Set()

  if (groupIds.length > 0) {
    const { data: members, error: membersError } = await supabaseClient
      .from('group_members')
      .select('student_id')
      .in('group_id', groupIds)

    if (membersError) throw membersError
    for (const m of members || []) {
      if (m.student_id) studentIds.add(m.student_id)
    }
  }

  return {
    teachersCount: teachersRes.count || 0,
    pendingInvitesCount: invitesRes.count || 0,
    groupsCount: groupIds.length,
    studentsCount: studentIds.size,
    studentIds,
  }
}

export async function getCenterSubscriptionState(centerId, options = {}, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()
  const { includeUsage = true } = options

  if (!centerId) {
    return {
      active: false,
      status: 'expired',
      plan: null,
      startsAt: null,
      expiresAt: null,
      daysLeft: 0,
      autoRenew: false,
      limits: { maxTeachers: 0, maxGroups: 0, maxStudents: 0 },
      usage: { teachersCount: 0, pendingInvitesCount: 0, groupsCount: 0, studentsCount: 0 },
    }
  }

  const { data: sub, error } = await supabaseClient
    .from('subscriptions')
    .select(`
      id, center_id, plan_id, status, starts_at, expires_at, auto_renew,
      plan:subscription_plans(id, slug, name_uz, name_ru, price_uzs, max_teachers, max_groups, max_students, trial_days)
    `)
    .eq('center_id', centerId)
    .maybeSingle()

  if (error) throw error

  const usageRaw = includeUsage
    ? await getCenterUsage(centerId, deps)
    : { teachersCount: 0, pendingInvitesCount: 0, groupsCount: 0, studentsCount: 0 }
  const usage = {
    teachersCount: usageRaw.teachersCount,
    pendingInvitesCount: usageRaw.pendingInvitesCount,
    groupsCount: usageRaw.groupsCount,
    studentsCount: usageRaw.studentsCount,
  }

  if (!sub) {
    return {
      active: false,
      status: 'expired',
      plan: null,
      startsAt: null,
      expiresAt: null,
      daysLeft: 0,
      autoRenew: false,
      limits: { maxTeachers: 0, maxGroups: 0, maxStudents: 0 },
      usage,
      _studentIds: usageRaw.studentIds,
    }
  }

  const now = new Date()
  const expiresAt = new Date(sub.expires_at)
  const isExpired = expiresAt <= now
  // Compute effective status in memory only; persistence happens in crons/subscriptionReminder.js.
  const status = isExpired && (sub.status === 'trial' || sub.status === 'active')
    ? 'expired'
    : sub.status

  const active = status === 'trial' || status === 'active'
  const daysLeft = isExpired ? 0 : Math.ceil((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
  const plan = sub.plan || null

  return {
    id: sub.id,
    centerId: sub.center_id,
    active,
    status,
    startsAt: sub.starts_at,
    expiresAt: sub.expires_at,
    expires_at: sub.expires_at,
    daysLeft,
    autoRenew: Boolean(sub.auto_renew),
    auto_renew: Boolean(sub.auto_renew),
    plan,
    limits: {
      maxTeachers: plan?.max_teachers ?? null,
      maxGroups: plan?.max_groups ?? null,
      maxStudents: plan?.max_students ?? null,
    },
    usage,
    _studentIds: usageRaw.studentIds,
  }
}

export function sanitizeSubscriptionState(state) {
  if (!state) return null
  const { _studentIds, ...clean } = state
  void _studentIds
  return clean
}

export async function assertSubscriptionActive(centerId) {
  const state = await getCenterSubscriptionState(centerId, { includeUsage: false })
  if (!state.active) {
    const err = new Error('subscription_expired')
    err.status = 402
    throw err
  }
  return state
}

export async function assertCanAddTeacher(centerId) {
  const state = await getCenterSubscriptionState(centerId, { includeUsage: true })
  if (!state.active) {
    const err = new Error('subscription_expired')
    err.status = 402
    throw err
  }

  const limit = state.limits.maxTeachers
  const totalOccupied = state.usage.teachersCount + state.usage.pendingInvitesCount
  if (limit !== null && totalOccupied >= limit) {
    const err = new Error('plan_limit_reached')
    err.status = 403
    err.limitType = 'teachers'
    throw err
  }
  return state
}

export async function assertCanAddGroup(centerId) {
  const state = await getCenterSubscriptionState(centerId, { includeUsage: true })
  if (!state.active) {
    const err = new Error('subscription_expired')
    err.status = 402
    throw err
  }

  const limit = state.limits.maxGroups
  if (limit !== null && state.usage.groupsCount >= limit) {
    const err = new Error('plan_limit_reached')
    err.status = 403
    err.limitType = 'groups'
    throw err
  }
  return state
}

export async function assertCanAddStudent(centerId, studentId = null) {
  const state = await getCenterSubscriptionState(centerId, { includeUsage: true })
  if (!state.active) {
    const err = new Error('subscription_expired')
    err.status = 402
    throw err
  }

  if (studentId && state._studentIds?.has(studentId)) {
    return state
  }

  const limit = state.limits.maxStudents
  if (limit !== null && state.usage.studentsCount >= limit) {
    const err = new Error('plan_limit_reached')
    err.status = 403
    err.limitType = 'students'
    throw err
  }
  return state
}
