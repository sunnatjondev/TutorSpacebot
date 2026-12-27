import { supabase, requireServiceSupabase } from '../db.js'
import { config } from '../config.js'
import { deriveSubscriptionAccess, isSubscriptionWritable } from '../lib/subscriptionAccess.js'

const USAGE_PAGE_SIZE = 1000

export function normalizeCenterName(rawName, fallbackUser) {
  const cleaned = typeof rawName === 'string' ? rawName.trim().slice(0, 80) : ''
  if (cleaned) return cleaned
  const first = fallbackUser?.first_name?.trim() || 'TutorSpace'
  return `${first} Center`
}

export async function ensureTrialSubscriptionForCenter(centerId, ownerId = null, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()

  const { data: existingSub, error: existingSubError } = await db
    .from('subscriptions')
    .select('id, center_id, plan_id, status, starts_at, expires_at, auto_renew')
    .eq('center_id', centerId)
    .maybeSingle()

  if (existingSubError) {
    throw existingSubError
  }

  if (existingSub) return existingSub

  const { data: trialPlan, error: trialPlanError } = await db
    .from('subscription_plans')
    .select('id, trial_days')
    .eq('slug', 'trial')
    .maybeSingle()

  if (trialPlanError) throw trialPlanError
  if (!trialPlan) {
    throw new Error('Trial subscription plan is missing. Run sql/02_SAAS_MULTITENANT.sql in Supabase.')
  }

  const trialDays = Number(trialPlan.trial_days) > 0 ? Number(trialPlan.trial_days) : config.TRIAL_DAYS
  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + trialDays)

  const { data: created, error: createError } = await db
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

  if (createError?.code === '23505') {
    const { data: raced } = await db
      .from('subscriptions')
      .select('id, center_id, plan_id, status, starts_at, expires_at, auto_renew')
      .eq('center_id', centerId)
      .maybeSingle()
    if (raced) return raced
  }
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

export async function getActivePlans(deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  requireService()
  const { data, error } = await db
    .from('subscription_plans')
    .select('id, slug, name_uz, name_ru, price_uzs, max_teachers, max_groups, max_students, trial_days, sort_order')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('price_uzs', { ascending: true })

  if (error) throw error
  return data || []
}

async function fetchAllCenterStudentIds(supabaseClient, groupIds) {
  const studentIds = new Set()
  if (!groupIds.length) return studentIds

  let from = 0
  while (true) {
    let query = supabaseClient
      .from('group_members')
      .select('student_id')
      .in('group_id', groupIds)

    const canPaginate = typeof query.range === 'function'
    if (canPaginate) {
      query = query.range(from, from + USAGE_PAGE_SIZE - 1)
    }

    const { data: members, error } = await query
    if (error) throw error

    for (const m of members || []) {
      if (m.student_id) studentIds.add(m.student_id)
    }

    if (!canPaginate || !members || members.length < USAGE_PAGE_SIZE) break
    from += USAGE_PAGE_SIZE
  }

  return studentIds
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
      .eq('role', 'teacher')
      .is('deactivated_at', null),
    supabaseClient
      .from('teacher_invites')
      .select('id', { count: 'exact', head: true })
      .eq('center_id', centerId)
      .is('claimed_at', null)
      .gt('expires_at', nowIso),
    supabaseClient
      .from('groups')
      .select('id', { count: 'exact' })
      .eq('center_id', centerId),
  ])

  if (teachersRes.error) throw teachersRes.error
  if (invitesRes.error) throw invitesRes.error
  if (groupsRes.error) throw groupsRes.error

  const groupIds = (groupsRes.data || []).map((g) => g.id)
  const studentIds = await fetchAllCenterStudentIds(supabaseClient, groupIds)

  return {
    teachersCount: teachersRes.count || 0,
    pendingInvitesCount: invitesRes.count || 0,
    groupsCount: groupsRes.count ?? groupIds.length,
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
      access: 'expired',
      status: 'expired',
      plan: null,
      startsAt: null,
      expiresAt: null,
      graceEndsAt: null,
      graceDaysLeft: 0,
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
      access: 'expired',
      status: 'expired',
      plan: null,
      startsAt: null,
      expiresAt: null,
      graceEndsAt: null,
      graceDaysLeft: 0,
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
  const accessInfo = deriveSubscriptionAccess(expiresAt, now)
  // Compute effective status in memory only; persistence happens in crons/subscriptionReminder.js.
  let status = isExpired && (sub.status === 'trial' || sub.status === 'active')
    ? 'expired'
    : sub.status
  if (accessInfo.access === 'grace' && status !== 'cancelled') {
    status = 'grace'
  } else if (accessInfo.access === 'expired' && status !== 'cancelled') {
    status = 'expired'
  }

  // Grace keeps the center writable for 3 days after expiry; reads stay allowed after that.
  const active = isSubscriptionWritable(accessInfo.access) && sub.status !== 'cancelled'
  const daysLeft = isExpired ? 0 : Math.ceil((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
  const plan = sub.plan || null

  return {
    id: sub.id,
    centerId: sub.center_id,
    active,
    access: sub.status === 'cancelled' ? 'expired' : accessInfo.access,
    status,
    startsAt: sub.starts_at,
    expiresAt: sub.expires_at,
    expires_at: sub.expires_at,
    graceEndsAt: accessInfo.graceEndsAt,
    graceDaysLeft: accessInfo.access === 'grace' ? accessInfo.graceDaysLeft : 0,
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

export async function assertSubscriptionActive(centerId, deps = {}) {
  const state = await getCenterSubscriptionState(centerId, { includeUsage: false }, deps)
  if (!state.active || state.access === 'expired') {
    const err = new Error('subscription_expired')
    err.status = 402
    err.code = 'SUBSCRIPTION_EXPIRED'
    throw err
  }
  return state
}

export async function enforceSubscriptionWriteAccess(telegramUser, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUserByTelegram = deps.getUserRowByTelegramId
  requireService()

  let user = null
  if (typeof getUserByTelegram === 'function') {
    user = await getUserByTelegram(telegramUser?.id)
  } else {
    const { getUserRowByTelegramId } = await import('../db.js')
    user = await getUserRowByTelegramId(telegramUser?.id, {}, { supabase: db, requireServiceSupabase: requireService })
  }

  if (!user?.center_id) return null
  if (user.role !== 'admin' && user.role !== 'teacher') return null

  const state = await getCenterSubscriptionState(user.center_id, { includeUsage: false }, { ...deps, supabase: db })
  if (state.access === 'expired' || !state.active) {
    const err = new Error('subscription_expired')
    err.status = 402
    err.code = 'SUBSCRIPTION_EXPIRED'
    throw err
  }
  return state
}

export async function assertCanAddTeacher(centerId, deps = {}) {
  const state = await getCenterSubscriptionState(centerId, { includeUsage: true }, deps)
  if (!state.active || state.access === 'expired') {
    const err = new Error('subscription_expired')
    err.status = 402
    err.code = 'SUBSCRIPTION_EXPIRED'
    throw err
  }
  if (state.access === 'grace') {
    const err = new Error('subscription_grace_read_only')
    err.status = 402
    err.code = 'SUBSCRIPTION_GRACE_READ_ONLY'
    throw err
  }
  if (state.limits.maxTeachers != null) {
    const projected = state.usage.teachersCount + state.usage.pendingInvitesCount
    if (projected >= state.limits.maxTeachers) {
      const err = new Error('plan_limit_reached')
      err.status = 403
      throw err
    }
  }
  return state
}

export async function assertCanAddGroup(centerId, deps = {}) {
  const state = await getCenterSubscriptionState(centerId, { includeUsage: true }, deps)
  if (!state.active || state.access === 'expired') {
    const err = new Error('subscription_expired')
    err.status = 402
    err.code = 'SUBSCRIPTION_EXPIRED'
    throw err
  }
  if (state.access === 'grace') {
    const err = new Error('subscription_grace_read_only')
    err.status = 402
    err.code = 'SUBSCRIPTION_GRACE_READ_ONLY'
    throw err
  }
  if (state.limits.maxGroups != null && state.usage.groupsCount >= state.limits.maxGroups) {
    const err = new Error('plan_limit_reached')
    err.status = 403
    throw err
  }
  return state
}

export async function assertCanAddStudent(centerId, existingStudentId = null, deps = {}) {
  const state = await getCenterSubscriptionState(centerId, { includeUsage: true }, deps)
  if (!state.active) {
    const err = new Error('subscription_expired')
    err.status = 402
    throw err
  }
  if (existingStudentId && state._studentIds?.has(existingStudentId)) {
    return state
  }
  if (state.limits.maxStudents != null && state.usage.studentsCount >= state.limits.maxStudents) {
    const err = new Error('plan_limit_reached')
    err.status = 403
    throw err
  }
  return state
}
