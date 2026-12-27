import { t } from '../i18n.js'
import { shouldSkipNonCriticalNotification } from '../lib/quietHours.js'

export async function runHwDeadlineReminder(bot, supabase, claimNotification, now = new Date()) {
  try {
    if (shouldSkipNonCriticalNotification(now)) {
      return { skipped: true, reason: 'quiet_hours' }
    }
    const startWindow = new Date(now.getTime() + 12 * 3600000)
    const endWindow = new Date(now.getTime() + 24 * 3600000)

    const { data: homeworks, error } = await supabase
      .from('homework')
      .select(`
        id, title, due_at,
        group:groups (
          id, name,
          group_members (
            student:users!group_members_student_id_fkey(id, telegram_id, language, lesson_reminders_enabled)
          )
        )
      `)
      .gte('due_at', startWindow.toISOString())
      .lt('due_at', endWindow.toISOString())

    if (error) throw error

    for (const hw of homeworks || []) {
      for (const member of hw.group?.group_members || []) {
        const student = member.student
        if (!student?.telegram_id || student.lesson_reminders_enabled === false) continue

        const { data: submission, error: subErr } = await supabase
          .from('homework_submissions')
          .select('status')
          .eq('homework_id', hw.id)
          .eq('student_id', student.id)
          .maybeSingle()

        if (subErr) {
          console.error('HW deadline submission lookup error:', subErr.message)
          continue
        }
        if (submission && ['done', 'submitted', 'graded'].includes(submission.status)) continue

        if (!bot) continue
        const claimed = await claimNotification('hw_reminder', hw.id, student.telegram_id)
        if (!claimed) continue

        const lang = student.language || 'uz'
        const msg = t(lang, 'hw_reminder', hw.title || 'Vazifa')
        await bot.sendMessage(student.telegram_id, msg, { parse_mode: 'HTML' }).catch((err) => {
          console.error(`Failed to send HW reminder to ${student.telegram_id}:`, err.message)
        })
      }
    }
  } catch (error) {
    console.error('HW deadline reminder error:', error.message)
  }
}

