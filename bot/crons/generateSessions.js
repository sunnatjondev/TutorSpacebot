import { config } from '../config.js'
import { getZonedParts, addCalendarDays, zonedDateTimeToUtc } from '../lib/time.js'

export async function runGenerateSessions(supabase, now = new Date()) {
  try {
    const todayParts = getZonedParts(now)

    const { data: groups, error } = await supabase
      .from('groups')
      .select('id, schedule_template')
      .not('schedule_template', 'is', null)

    if (error) throw error

    for (const group of groups || []) {
      const template = group.schedule_template
      if (!Array.isArray(template) || template.length === 0) continue

      for (let i = 1; i <= 7; i++) {
        const dayParts = addCalendarDays(todayParts.year, todayParts.month, todayParts.day, i)
        const schedules = template.filter((item) => Number(item?.dayOfWeek) === dayParts.dayOfWeek)

        for (const schedule of schedules) {
          const [hoursRaw, minutesRaw] = String(schedule?.time || '15:00').split(':')
          const localHours = Number(hoursRaw)
          const localMinutes = Number(minutesRaw)
          if (
            !Number.isInteger(localHours) || localHours < 0 || localHours > 23 ||
            !Number.isInteger(localMinutes) || localMinutes < 0 || localMinutes > 59
          ) {
            continue
          }

          const targetDate = zonedDateTimeToUtc(
            dayParts.year,
            dayParts.month,
            dayParts.day,
            localHours,
            localMinutes,
            0,
            0
          )
          const targetDateIso = targetDate.toISOString()

          // Avoid duplicates within +/- 2 hours for the same group
          const startWindow = new Date(targetDate.getTime() - 2 * 60 * 60000).toISOString()
          const endWindow = new Date(targetDate.getTime() + 2 * 60 * 60000).toISOString()

          const { data: existing, error: existingErr } = await supabase
            .from('sessions')
            .select('id')
            .eq('group_id', group.id)
            .gte('scheduled_at', startWindow)
            .lte('scheduled_at', endWindow)
            .limit(1)

          if (existingErr) {
            console.error('generateSessions lookup error:', existingErr.message)
            continue
          }

          if (!existing || existing.length === 0) {
            const { error: insertErr } = await supabase.from('sessions').insert({
              group_id: group.id,
              scheduled_at: targetDateIso,
              duration_min: config.DEFAULT_SESSION_DURATION_MIN,
              status: 'upcoming',
            })
            if (insertErr && insertErr.code !== '23505') {
              console.error('generateSessions insert error:', insertErr.message)
            }
          }
        }
      }
    }
  } catch (err) {
    console.error('generateSessions cron error:', err.message)
  }
}

