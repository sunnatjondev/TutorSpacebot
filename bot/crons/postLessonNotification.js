import { t } from '../i18n.js'
import { config } from '../config.js'
import { shouldSkipNonCriticalNotification } from '../lib/quietHours.js'

export async function runPostLessonNotification(bot, supabase, claimNotification, now = new Date()) {
  try {
    if (shouldSkipNonCriticalNotification(now)) {
      return { skipped: true, reason: 'quiet_hours' }
    }

    const { data: sessions, error } = await supabase
      .from('sessions')
      .select(`
        id, scheduled_at, duration_min, status,
        group:groups (
          id, name,
          teacher:users!groups_teacher_id_fkey(telegram_id, language, post_lesson_enabled),
          group_members(count)
        ),
        attendance(id)
      `)
      .in('status', ['upcoming', 'ongoing', 'pending_review', 'done'])
      .gte('scheduled_at', new Date(now.getTime() - 24 * 60 * 60000).toISOString())

    if (error) throw error

    for (const session of sessions || []) {
      const scheduledAt = new Date(session.scheduled_at)
      const duration = session.duration_min || config.DEFAULT_SESSION_DURATION_MIN
      const endsAt = new Date(scheduledAt.getTime() + duration * 60000)

      if (now <= new Date(endsAt.getTime() + 15 * 60000)) continue
      if (session.attendance && session.attendance.length > 0) continue

      const studentCount = Number(session.group?.group_members?.[0]?.count ?? 0)
      if (session.group?.group_members && studentCount === 0) continue

      const teacher = session.group?.teacher
      if (!teacher?.telegram_id || !bot) continue
      // Spec default is OFF: only send when the teacher explicitly opted in.
      if (teacher.post_lesson_enabled !== true) continue

      const claimed = await claimNotification('post_lesson', session.id, teacher.telegram_id)
      if (!claimed) continue

      const lang = teacher.language || 'uz'
      const groupName = session.group?.name || 'Guruh'
      const msg = t(lang, 'post_lesson', groupName)

      await bot.sendMessage(teacher.telegram_id, msg, { parse_mode: 'HTML' }).catch((err) => {
        console.error(`Failed to send post-lesson notification to ${teacher.telegram_id}:`, err.message)
      })
    }
  } catch (error) {
    console.error('Post-lesson notification error:', error.message)
  }
}
