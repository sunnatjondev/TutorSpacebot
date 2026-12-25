export function computeSalaryAmount({ salaryType, salaryRate, lessonsCount, totalRevenue }) {
  const rate = Number(salaryRate) || 0
  const type = salaryType === 'percent' ? 'percent' : 'fixed'
  if (type === 'percent') {
    return Math.round((Number(totalRevenue) || 0) * (rate / 100))
  }
  return (Number(lessonsCount) || 0) * rate
}

export async function calculateTeacherMonthlySalary(supabaseClient, { teacher, year, month, centerId = null }) {
  const monthStart = new Date(year, month - 1, 1).toISOString()
  const monthEnd = new Date(year, month, 0, 23, 59, 59, 999).toISOString()

  let groupsQuery = supabaseClient
    .from('groups')
    .select('id, name, subject')
    .eq('teacher_id', teacher.id)

  if (centerId) {
    groupsQuery = groupsQuery.eq('center_id', centerId)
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
      .select('amount')
      .in('group_id', groupIds)
      .eq('status', 'paid')
      .eq('period_month', month)
      .eq('period_year', year)

    if (paymentsError) throw paymentsError
    totalRevenue = (payments || []).reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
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
