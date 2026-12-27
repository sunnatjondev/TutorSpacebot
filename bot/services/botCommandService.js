import { escapeHtml } from '../helpers.js'
import { formatZonedDate, formatZonedTime } from '../lib/time.js'

async function loadParentChildren(supabase, parentUser) {
  let query = supabase
    .from('parent_relations')
    .select('student_id, center_id, student:users!student_id(id, first_name, last_name)')
    .eq('parent_id', parentUser.id)

  if (parentUser.center_id) {
    query = query.eq('center_id', parentUser.center_id)
  }

  const { data: relations, error } = await query
  if (error) throw error
  return (relations || []).filter((row) => row.center_id && row.student_id)
}

export async function buildParentStatsMessage(supabase, parentUser, lang = 'uz') {
  const isRu = lang === 'ru'
  const children = await loadParentChildren(supabase, parentUser)
  if (!children.length) {
    return isRu
      ? 'К вашему аккаунту пока не привязаны дети. Откройте приложение, чтобы принять приглашение.'
      : "Hisobingizga hali farzand biriktirilmagan. Taklifnomani qabul qilish uchun ilovani oching."
  }

  const childIds = Array.from(new Set(children.map((row) => row.student_id)))
  const { data: memberships, error: memberError } = await supabase
    .from('group_members')
    .select('student_id, group_id, group:groups(id, center_id)')
    .in('student_id', childIds)
  if (memberError) throw memberError

  const allowedGroupIdsByChildCenter = new Map()
  const allAllowedGroupIds = new Set()
  for (const relation of children) {
    const key = `${relation.student_id}:${relation.center_id}`
    const groupIds = (memberships || [])
      .filter((row) => row.student_id === relation.student_id && row.group?.center_id === relation.center_id && row.group_id)
      .map((row) => row.group_id)
    const uniqueGroupIds = Array.from(new Set(groupIds))
    allowedGroupIdsByChildCenter.set(key, new Set(uniqueGroupIds))
    uniqueGroupIds.forEach((id) => allAllowedGroupIds.add(id))
  }

  let scopedSessions = []
  if (allAllowedGroupIds.size > 0) {
    const { data: sessions, error: sessionsError } = await supabase
      .from('sessions')
      .select('id, group_id')
      .in('group_id', Array.from(allAllowedGroupIds))
    if (sessionsError) throw sessionsError
    scopedSessions = sessions || []
  }

  let text = isRu ? '<b>Статистика детей</b>\n' : '<b>Farzandlar statistikasi</b>\n'
  for (const relation of children) {
    const student = relation.student || {}
    const name = [student.first_name, student.last_name].filter(Boolean).join(' ') || (isRu ? 'Ученик' : 'Oquvchi')
    const key = `${relation.student_id}:${relation.center_id}`
    const allowedGroupIds = allowedGroupIdsByChildCenter.get(key) || new Set()
    const allowedSessionIds = scopedSessions
      .filter((s) => allowedGroupIds.has(s.group_id) && s.id)
      .map((s) => s.id)

    let attendance = []
    if (allowedSessionIds.length > 0) {
      const { data, error } = await supabase
        .from('attendance')
        .select('present')
        .eq('student_id', relation.student_id)
        .in('session_id', allowedSessionIds)
      if (error) throw error
      attendance = data || []
    }

    const total = attendance.length
    const present = attendance.filter((item) => item.present).length
    const pct = total > 0 ? Math.round((present / total) * 100) : 0
    text += isRu
      ? `\n<b>${escapeHtml(name)}</b>: посещаемость ${pct}% (${total} уроков)`
      : `\n<b>${escapeHtml(name)}</b>: davomat ${pct}% (${total} dars)`
  }
  return text
}

export async function buildParentScheduleMessage(supabase, parentUser, lang = 'uz', bounds) {
  const isRu = lang === 'ru'
  const children = await loadParentChildren(supabase, parentUser)
  if (!children.length) {
    return isRu
      ? 'К вашему аккаунту пока не привязаны дети. Откройте приложение, чтобы принять приглашение.'
      : "Hisobingizga hali farzand biriktirilmagan. Taklifnomani qabul qilish uchun ilovani oching."
  }

  const childIds = children.map((row) => row.student_id)
  const { data: memberships, error: memberError } = await supabase
    .from('group_members')
    .select('student_id, group_id, group:groups(id, name, subject, center_id)')
    .in('student_id', childIds)
  if (memberError) throw memberError

  const allowedCenterIds = new Set(children.map((row) => row.center_id))
  const scopedMemberships = (memberships || []).filter((row) => allowedCenterIds.has(row.group?.center_id))
  const groupIds = Array.from(new Set(scopedMemberships.map((row) => row.group_id).filter(Boolean)))
  if (!groupIds.length) {
    return isRu
      ? 'Дети пока не добавлены ни в одну группу.'
      : "Farzandlar hali hech qaysi guruhga qo'shilmagan."
  }

  const { data: sessions, error: sessionsError } = await supabase
    .from('sessions')
    .select('id, scheduled_at, duration_min, status, group_id, group:groups(name, subject, center_id)')
    .in('group_id', groupIds)
    .gte('scheduled_at', bounds.todayStart.toISOString())
    .lte('scheduled_at', bounds.weekEnd.toISOString())
    .neq('status', 'cancelled')
    .order('scheduled_at')
  if (sessionsError) throw sessionsError

  const childNameByGroup = new Map()
  for (const membership of scopedMemberships) {
    const relation = children.find((row) => row.student_id === membership.student_id)
    const student = relation?.student || {}
    const name = [student.first_name, student.last_name].filter(Boolean).join(' ') || (isRu ? 'Ученик' : 'Oquvchi')
    const existing = childNameByGroup.get(membership.group_id) || []
    if (!existing.includes(name)) existing.push(name)
    childNameByGroup.set(membership.group_id, existing)
  }

  const todaySessions = (sessions || []).filter((s) => {
    const d = new Date(s.scheduled_at)
    return d >= bounds.todayStart && d <= bounds.todayEnd
  })
  const upcomingSessions = (sessions || []).filter((s) => {
    const d = new Date(s.scheduled_at)
    return d > bounds.todayEnd
  })

  let text = isRu ? '📅 <b>Расписание детей</b>\n\n' : '📅 <b>Farzandlar jadvali</b>\n\n'
  if (todaySessions.length > 0) {
    text += isRu ? '<b>Сегодня:</b>\n' : '<b>Bugun:</b>\n'
    todaySessions.forEach((s) => {
      const time = formatZonedTime(s.scheduled_at, 'uz-UZ')
      const groupName = escapeHtml(s.group?.name || s.group?.subject || 'Dars')
      const childNames = escapeHtml((childNameByGroup.get(s.group_id) || []).join(', '))
      text += `• <b>${time}</b> — ${groupName}${childNames ? ` (${childNames})` : ''}\n`
    })
    text += '\n'
  } else {
    text += isRu ? '<i>Сегодня уроков нет.</i>\n\n' : "<i>Bugun darslar yo'q.</i>\n\n"
  }

  if (upcomingSessions.length > 0) {
    text += isRu ? '<b>Ближайшие уроки:</b>\n' : '<b>Yaqin darslar:</b>\n'
    upcomingSessions.slice(0, 5).forEach((s) => {
      const dateStr = formatZonedDate(s.scheduled_at, isRu ? 'ru-RU' : 'uz-UZ')
      const time = formatZonedTime(s.scheduled_at, 'uz-UZ')
      const groupName = escapeHtml(s.group?.name || s.group?.subject || 'Dars')
      const childNames = escapeHtml((childNameByGroup.get(s.group_id) || []).join(', '))
      text += `• <b>${dateStr}, ${time}</b> — ${groupName}${childNames ? ` (${childNames})` : ''}\n`
    })
  }

  return text
}
