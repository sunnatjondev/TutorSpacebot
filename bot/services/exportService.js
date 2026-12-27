import { supabase, requireServiceSupabase, requireUserRow, requireCenterId, requireStaff } from '../db.js'
import { sanitizeCsvCell } from '../helpers.js'
import { formatZonedDateTime } from '../lib/time.js'

const CSV_BOM = '\uFEFF'

export function buildPaymentsCsv(payments = []) {
  const header = ['ID', 'Student Name', 'Username', 'Group', 'Subject', 'Amount', 'Paid Amount', 'Status', 'Method', 'Period', 'Paid At']
  const rows = payments.map((p) => {
    const studentName = p.student ? `${p.student.first_name || ''} ${p.student.last_name || ''}`.trim() : 'Unknown'
    const username = p.student?.username || ''
    const groupName = p.group?.name || ''
    const subject = p.group?.subject || ''
    const period = `${String(p.period_month).padStart(2, '0')}/${p.period_year}`
    const paidAt = p.paid_at ? formatZonedDateTime(p.paid_at, 'ru-RU') : ''

    return [
      sanitizeCsvCell(p.id),
      sanitizeCsvCell(studentName),
      sanitizeCsvCell(username),
      sanitizeCsvCell(groupName),
      sanitizeCsvCell(subject),
      sanitizeCsvCell(p.amount ?? 0),
      sanitizeCsvCell(p.paid_amount ?? (p.status === 'paid' ? p.amount : 0)),
      sanitizeCsvCell(p.status || ''),
      sanitizeCsvCell(p.method || ''),
      sanitizeCsvCell(period),
      sanitizeCsvCell(paidAt),
    ].join(',')
  })

  return CSV_BOM + [header.map(sanitizeCsvCell).join(','), ...rows].join('\n')
}

export async function handleTeacherExport(telegramUser, body = {}, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow

  requireService()
  const user = await getUser(telegramUser)
  requireStaff(user)
  const centerId = requireCenterId(user)

  const exportType = body.type || 'payments'

  if (exportType === 'payments') {
    let groupsQuery = db.from('groups').select('id').eq('center_id', centerId)
    if (user.role !== 'admin') {
      groupsQuery = groupsQuery.eq('teacher_id', user.id)
    }
    const { data: scopedGroups, error: groupsError } = await groupsQuery
    if (groupsError) throw groupsError

    const groupIds = (scopedGroups || []).map((g) => g.id)
    if (!groupIds.length) {
      const base64Empty = Buffer.from(buildPaymentsCsv([]), 'utf-8').toString('base64')
      return { ok: true, data: base64Empty, filename: `payments_export_${Date.now()}.csv` }
    }

    const { data: payments, error } = await db
      .from('payments')
      .select(`
        id, amount, paid_amount, status, method, period_month, period_year, paid_at,
        student:users!payments_student_id_fkey(first_name, last_name, username),
        group:groups(name, subject)
      `)
      .in('group_id', groupIds)
      .order('created_at', { ascending: false })

    if (error) throw error

    const csvContent = buildPaymentsCsv(payments || [])
    const base64Csv = Buffer.from(csvContent, 'utf-8').toString('base64')
    return { ok: true, data: base64Csv, filename: `payments_export_${Date.now()}.csv` }
  }

  const err = new Error('Invalid export type')
  err.status = 400
  throw err
}
