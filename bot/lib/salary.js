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
  let totalRevenue = 0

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

    const { data: payments, error: paymentsError } = await supabaseClient
      .from('payments')
      .select('amount, paid_amount, status')
      .in('group_id', groupIds)
      .in('status', ['paid', 'partial'])
      .eq('period_month', month)
      .eq('period_year', year)

    if (paymentsError) throw paymentsError
    totalRevenue = (payments || []).reduce((sum, p) => {
      if (p.status === 'paid') return sum + (Number(p.amount) || 0)
      const partialPaid = Number(p.paid_amount) || 0
      return sum + Math.min(Math.max(partialPaid, 0), Number(p.amount) || 0)
    }, 0)
  }

  const salaryType = teacher.salary_type === 'percent' ? 'percent' : 'fixed'
  const salaryRate = Number(teacher.salary_rate) || 0
  const calculatedAmount = computeSalaryAmount({
    salaryType,
    salaryRate,
    lessonsCount,
    totalRevenue,
  })

  return {
    groups: groups || [],
    salaryType,
    salaryRate,
    lessonsCount,
    totalRevenue,
    calculatedAmount,
  }
}
