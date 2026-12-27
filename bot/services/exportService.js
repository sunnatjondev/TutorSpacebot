import { supabase, requireServiceSupabase, requireUserRow, requireCenterId, requireStaff } from '../db.js'
import { sanitizeCsvCell, buildStudentName } from '../helpers.js'
import { formatZonedDateTime, formatZonedDate, getZonedPeriod, getZonedMonthBounds } from '../lib/time.js'

const CSV_BOM = '\uFEFF'

function csvDocument(header, rows) {
  return CSV_BOM + [header.map(sanitizeCsvCell).join(','), ...rows].join('\n')
}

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

  return csvDocument(header, rows)
}

export function buildStudentsCsv(students = []) {
  const header = ['Student ID', 'Name', 'Username', 'Telegram Linked', 'Groups', 'Contact']
  const rows = students.map((s) => [
    sanitizeCsvCell(s.id),
    sanitizeCsvCell(s.name || ''),
    sanitizeCsvCell(s.username || ''),
    sanitizeCsvCell(s.telegramLinked ? 'yes' : 'no'),
    sanitizeCsvCell(s.groups || ''),
    sanitizeCsvCell(s.contact || ''),
  ].join(','))
  return csvDocument(header, rows)
}

export function buildAttendanceCsv(rowsInput = []) {
  const header = ['Date', 'Group', 'Student Name', 'Present']
  const rows = rowsInput.map((row) => [
    sanitizeCsvCell(row.date || ''),
    sanitizeCsvCell(row.groupName || ''),
    sanitizeCsvCell(row.studentName || ''),
    sanitizeCsvCell(row.present ? 'present' : 'absent'),
  ].join(','))
  return csvDocument(header, rows)
}

async function loadScopedGroupIds(db, user, centerId) {
  let groupsQuery = db.from('groups').select('id, name, subject').eq('center_id', centerId)
  if (user.role !== 'admin') {
    groupsQuery = groupsQuery.eq('teacher_id', user.id)
  }
  const { data: scopedGroups, error: groupsError } = await groupsQuery
  if (groupsError) throw groupsError
  return scopedGroups || []
}

function encodeCsv(csvContent, filename) {
  return { ok: true, data: Buffer.from(csvContent, 'utf-8').toString('base64'), filename }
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
  const scopedGroups = await loadScopedGroupIds(db, user, centerId)
  const groupIds = scopedGroups.map((g) => g.id)
  const groupNameById = new Map(scopedGroups.map((g) => [g.id, g.name || '']))

  if (exportType === 'payments') {
    if (!groupIds.length) {
      return encodeCsv(buildPaymentsCsv([]), `payments_export_${Date.now()}.csv`)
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
    return encodeCsv(buildPaymentsCsv(payments || []), `payments_export_${Date.now()}.csv`)
  }

  if (exportType === 'students') {
    if (!groupIds.length) {
      return encodeCsv(buildStudentsCsv([]), `students_export_${Date.now()}.csv`)
    }

    const { data: members, error } = await db
      .from('group_members')
      .select('group_id, student_id, student:users!group_members_student_id_fkey(id, first_name, last_name, username, telegram_id, manual_contact)')
      .in('group_id', groupIds)

    if (error) throw error

    const byStudent = new Map()
    for (const member of members || []) {
      const student = member.student
      if (!student?.id) continue
      const existing = byStudent.get(student.id) || {
        id: student.id,
        name: buildStudentName(student.first_name, student.last_name),
        username: student.username || '',
        telegramLinked: student.telegram_id != null,
        contact: student.manual_contact || '',
        groupNames: [],
      }
      const groupName = groupNameById.get(member.group_id)
      if (groupName && !existing.groupNames.includes(groupName)) existing.groupNames.push(groupName)
      byStudent.set(student.id, existing)
    }

    const students = Array.from(byStudent.values()).map((s) => ({
      ...s,
      groups: s.groupNames.join('; '),
    }))
    return encodeCsv(buildStudentsCsv(students), `students_export_${Date.now()}.csv`)
  }

  if (exportType === 'attendance') {
    const current = getZonedPeriod(new Date())
    const month = Number(body.month) || current.month
    const year = Number(body.year) || current.year
    if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2020 || year > 2100) {
      const err = new Error('Invalid attendance export period')
      err.status = 400
      throw err
    }

    if (!groupIds.length) {
      return encodeCsv(buildAttendanceCsv([]), `attendance_export_${year}_${String(month).padStart(2, '0')}.csv`)
    }

    const { startIso, endIso } = getZonedMonthBounds(year, month)
    let sessionsQuery = db
      .from('sessions')
      .select('id, group_id, scheduled_at, status')
      .in('group_id', groupIds)
      .gte('scheduled_at', startIso)
      .lte('scheduled_at', endIso)
      .neq('status', 'cancelled')

    if (body.groupId) {
      if (!groupIds.includes(body.groupId)) {
        const err = new Error('Forbidden: group is outside your scope')
        err.status = 403
        throw err
      }
      sessionsQuery = sessionsQuery.eq('group_id', body.groupId)
    }

    const { data: sessions, error: sessionsError } = await sessionsQuery
    if (sessionsError) throw sessionsError

    const sessionIds = (sessions || []).map((s) => s.id)
    if (!sessionIds.length) {
      return encodeCsv(buildAttendanceCsv([]), `attendance_export_${year}_${String(month).padStart(2, '0')}.csv`)
    }

    const sessionById = new Map((sessions || []).map((s) => [s.id, s]))
    const { data: attendance, error: attendanceError } = await db
      .from('attendance')
      .select('session_id, student_id, present, student:users!attendance_student_id_fkey(first_name, last_name)')
      .in('session_id', sessionIds)

    if (attendanceError) throw attendanceError

    const rows = (attendance || []).map((row) => {
      const session = sessionById.get(row.session_id)
      return {
        date: session?.scheduled_at ? formatZonedDate(session.scheduled_at, 'ru-RU') : '',
        groupName: groupNameById.get(session?.group_id) || '',
        studentName: buildStudentName(row.student?.first_name, row.student?.last_name),
        present: Boolean(row.present),
      }
    })

    return encodeCsv(buildAttendanceCsv(rows), `attendance_export_${year}_${String(month).padStart(2, '0')}.csv`)
  }

  const err = new Error('Invalid export type')
  err.status = 400
  throw err
}
