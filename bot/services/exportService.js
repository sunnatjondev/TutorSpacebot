import { supabase, requireServiceSupabase, requireUserRow, requireCenterId } from '../db.js'

export async function handleTeacherExport(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  
  if (user.role !== 'teacher' && user.role !== 'admin') {
    const err = new Error('Only teachers and administrators can export data')
    err.status = 403
    throw err
  }

  const exportType = body.type || 'payments' // 'payments' or 'students'

  if (exportType === 'payments') {
    let query = supabase
      .from('payments')
      .select(`
        id, amount, status, method, period_month, period_year, paid_at,
        student:users!payments_student_id_fkey(first_name, last_name, username),
        group:groups(name, subject)
      `)
      .order('created_at', { ascending: false })

    if (user.role === 'admin') {
      const centerId = requireCenterId(user)
      const { data: centerGroups, error: groupsError } = await supabase
        .from('groups')
        .select('id')
        .eq('center_id', centerId)
      if (groupsError) throw groupsError
      const groupIds = (centerGroups || []).map((g) => g.id)
      if (!groupIds.length) {
        const emptyCsv = Buffer.from('ID,Student Name,Username,Group,Subject,Amount,Status,Method,Period,Paid At', 'utf-8').toString('base64')
        return { ok: true, data: emptyCsv, filename: `payments_export_${Date.now()}.csv` }
      }
      query = query.in('group_id', groupIds)
    } else {
      query = query.eq('teacher_id', user.id)
    }

    const { data: payments, error } = await query

    if (error) throw error

    // Generate CSV
    const header = ['ID', 'Student Name', 'Username', 'Group', 'Subject', 'Amount', 'Status', 'Method', 'Period', 'Paid At']
    const rows = (payments || []).map(p => {
      const studentName = p.student ? `${p.student.first_name || ''} ${p.student.last_name || ''}`.trim() : 'Unknown'
      const username = p.student?.username || ''
      const groupName = p.group?.name || ''
      const subject = p.group?.subject || ''
      const period = `${String(p.period_month).padStart(2, '0')}/${p.period_year}`
      const paidAt = p.paid_at ? new Date(p.paid_at).toLocaleString('ru-RU') : ''
      
      // Escape commas and quotes for CSV
      return [
        p.id,
        `"${studentName.replace(/"/g, '""')}"`,
        username,
        `"${groupName.replace(/"/g, '""')}"`,
        `"${subject.replace(/"/g, '""')}"`,
        p.amount,
        p.status,
        p.method || '',
        period,
        paidAt
      ].join(',')
    })

    const csvContent = [header.join(','), ...rows].join('\n')
    
    // Convert to Base64 to safely transmit over JSON
    const base64Csv = Buffer.from(csvContent, 'utf-8').toString('base64')

    return { ok: true, data: base64Csv, filename: `payments_export_${new Date().getTime()}.csv` }
  }

  throw { status: 400, message: 'Invalid export type' }
}
