import { getZonedMonthBounds } from './time.js'

export function computeSalaryAmount({ salaryType, salaryRate, lessonsCount, totalRevenue }) {
  const rawRate = Number(salaryRate)
  const rate = Number.isFinite(rawRate) && rawRate >= 0 ? rawRate : 0
  const type = salaryType === 'percent' ? 'percent' : 'fixed'
  if (type === 'percent') {
    const pct = Math.min(rate, 100)
    return Math.round((Math.max(Number(totalRevenue) || 0, 0)) * (pct / 100))
  }
  return Math.max(Number(lessonsCount) || 0, 0) * rate
}

export async function calculateTeacherMonthlySalary(supabaseClient, { teacher, year, month, centerId = null }) {
  const { startIso: monthStart, endIso: monthEnd } = getZonedMonthBounds(year, month)
  const effectiveCenterId = centerId || teacher?.center_id || null

  let groupsQuery = supabaseClient
    .from('groups')
    .select('id, name, subject, center_id')
    .eq('teacher_id', teacher.id)

  if (effectiveCenterId) {
    groupsQuery = groupsQuery.eq('center_id', effectiveCenterId)
  }

  const { data: groups, error: groupsError } = await groupsQuery
  if (groupsError) throw groupsError

  const groupIds = (groups || []).map((g) => g.id)
  let lessonsCount = 0
  let pendingReviewLessonsCount = 0
  let totalRevenue = 0
  let pendingRevenue = 0
  let unpaidInvoiceCount = 0

  if (groupIds.length > 0) {
    const { count, error: sessionsError } = await supabaseClient
      .from('sessions')
      .select('id', { count: 'exact', head: true })
      .in('group_id', groupIds)
      .eq('status', 'done')
      .gte('scheduled_at', monthStart)
      .lte('scheduled_at', monthEnd)

    if (sessionsError) throw sessionsError
    lessonsCount = count || 0

    const { count: pendingReviewCount, error: pendingReviewError } = await supabaseClient
      .from('sessions')
      .select('id', { count: 'exact', head: true })
      .in('group_id', groupIds)
      .eq('status', 'pending_review')
      .gte('scheduled_at', monthStart)
      .lte('scheduled_at', monthEnd)

    if (pendingReviewError) throw pendingReviewError
    pendingReviewLessonsCount = pendingReviewCount || 0

    const { data: payments, error: paymentsError } = await supabaseClient
      .from('payments')
      .select('amount, paid_amount, status')
      .in('group_id', groupIds)
      .eq('period_month', month)
      .eq('period_year', year)

    if (paymentsError) throw paymentsError
    for (const p of payments || []) {
      const amount = Number(p.amount) || 0
      if (p.status === 'paid') {
        totalRevenue += amount
        continue
      }
      if (p.status === 'partial') {
        const partialPaid = Math.min(Math.max(Number(p.paid_amount) || 0, 0), amount)
        totalRevenue += partialPaid
        pendingRevenue += Math.max(amount - partialPaid, 0)
        unpaidInvoiceCount += 1
        continue
      }
      if (p.status === 'unpaid') {
        pendingRevenue += Math.max(amount, 0)
        unpaidInvoiceCount += 1
      }
    }
  }

  const salaryType = teacher.salary_type === 'percent' ? 'percent' : 'fixed'
  const salaryRate = Number(teacher.salary_rate) || 0
  const calculatedAmount = computeSalaryAmount({
    salaryType,
    salaryRate,
    lessonsCount,
    totalRevenue,
  })
  const earnedNow = calculatedAmount
  const pendingPotential = salaryType === 'percent'
    ? computeSalaryAmount({ salaryType, salaryRate, lessonsCount: 0, totalRevenue: pendingRevenue })
    : computeSalaryAmount({ salaryType, salaryRate, lessonsCount: pendingReviewLessonsCount, totalRevenue: 0 })

  return {
    groups: groups || [],
    salaryType,
    salaryRate,
    lessonsCount,
    pendingReviewLessonsCount,
    totalRevenue,
    pendingRevenue,
    calculatedAmount,
    earnedNow,
    pendingPotential,
    unpaidInvoiceCount,
  }
}
