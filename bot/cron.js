import { runAutoBilling } from './crons/autoBilling.js'
import { runHwDeadlineReminder } from './crons/hwDeadlineReminder.js'
import { runPostLessonNotification } from './crons/postLessonNotification.js'
import { runGenerateSessions } from './crons/generateSessions.js'
import { runSubscriptionReminder } from './crons/subscriptionReminder.js'
import { autoCompleteExpiredSessions } from './services/sessionService.js'
import { t } from './i18n.js'
import { escapeHtml } from './helpers.js'
import { getZonedParts, formatZonedTime } from './lib/time.js'
import { shouldSkipNonCriticalNotification } from './lib/quietHours.js'

const MAX_MEMORY_CLAIMS = 5000

export function createNotificationClaimer(supabase) {
  const memoryClaims = new Map()

  function remember(key) {
    if (memoryClaims.size >= MAX_MEMORY_CLAIMS) {
      const oldestKey = memoryClaims.keys().next().value
      if (oldestKey !== undefined) memoryClaims.delete(oldestKey)
    }
    memoryClaims.set(key, Date.now())
  }

  return async function claimNotification(eventType, entityId, telegramId) {
    const parsedTelegramId = Number(telegramId)
    if (!Number.isSafeInteger(parsedTelegramId) || parsedTelegramId <= 0) {
      console.error('claimNotification skipped: invalid recipient_telegram_id', {
        eventType,
        entityId,
        telegramId,
      })
      return false
    }

    const key = `${eventType}:${entityId}:${parsedTelegramId}`
    if (memoryClaims.has(key)) return false

    const { error } = await supabase
      .from('bot_notification_events')
      .insert({
        event_type: eventType,
        entity_id: String(entityId),
        recipient_telegram_id: parsedTelegramId,
      })

    if (!error) {
      remember(key)
      return true
    }

    if (error.code === '23505') {
      remember(key)
      return false
    }

    // Fail closed on unexpected DB errors to avoid spamming duplicate notifications.
    console.error('claimNotification DB error (failing closed):', error.code || 'UNKNOWN', error.message)
    return false
  }
}

export async function runPaymentAlerts(bot, supabase, claimNotification, now = new Date()) {
  const parts = getZonedParts(now)
  const alertDays = [1, 4, 7, 14, 21, 28]
  if (parts.hour !== 10 || !alertDays.includes(parts.day)) {
    return { skipped: true, reason: 'outside_schedule' }
  }

  if (shouldSkipNonCriticalNotification(now)) {
    return { skipped: true, reason: 'quiet_hours' }
  }

  const { month, year, day } = parts
  const { data: payments, error } = await supabase
    .from('payments')
    .select(`
      id, amount, paid_amount, status,
      group:groups(name, center_id),
      student:users!payments_student_id_fkey(id, telegram_id, language, payment_alerts_enabled, first_name, last_name)
    `)
    .eq('period_month', month)
    .eq('period_year', year)
    .in('status', ['unpaid', 'partial'])
    .gt('amount', 0)

  if (error) throw error

  let studentSent = 0
  let parentSent = 0

  for (const payment of payments || []) {
    const student = payment.student
    if (!student) continue
    const dueAmount = Math.max(
      0,
      (Number(payment.amount) || 0) - (payment.status === 'partial' ? (Number(payment.paid_amount) || 0) : 0)
    )
    if (dueAmount <= 0) continue

    const groupName = payment.group?.name || 'Guruh'
    const amountStr = dueAmount.toLocaleString('ru-RU')

    // 1. Send localized alert to student
    if (student.telegram_id && student.payment_alerts_enabled !== false) {
      try {
        const claimed = await claimNotification(
          'payment_alert',
          `${payment.id}:${year}:${month}:${day}`,
          student.telegram_id
        )
        if (claimed && bot) {
          const lang = student.language || 'uz'
          const text = t(lang, 'student_payment_alert', month, year, groupName, amountStr)
          await bot.sendMessage(student.telegram_id, text, { parse_mode: 'HTML' })
          studentSent++
        }
      } catch (err) {
        console.error(`Failed to send payment alert to ${student.telegram_id}:`, err.message)
      }
    }

    // 2. Send to parents strictly scoped to the group's center (never broadcast when center_id is null)
    const groupCenterId = payment.group?.center_id
    if (!groupCenterId) continue

    try {
      const { data: parents, error: parentsErr } = await supabase
        .from('parent_relations')
        .select('parent:users!parent_id(telegram_id, language)')
        .eq('student_id', student.id)
        .eq('center_id', groupCenterId)

      if (parentsErr) throw parentsErr

      if (parents && parents.length > 0) {
        const studentName = `${student.first_name || ''} ${student.last_name || ''}`.trim() || 'Talaba'

        for (const p of parents) {
          const parentUser = p.parent
          if (!parentUser?.telegram_id) continue
          try {
            const claimedParent = await claimNotification(
              'parent_payment_alert',
              `${payment.id}:${year}:${month}:${day}`,
              parentUser.telegram_id
            )
            if (claimedParent && bot) {
              const lang = parentUser.language || 'uz'
              const parentMsg = t(lang, 'parent_payment_alert', studentName, amountStr, groupName)
              await bot.sendMessage(parentUser.telegram_id, parentMsg, { parse_mode: 'HTML' })
              parentSent++
            }
          } catch (err) {
            console.error(`Failed to send payment alert to parent ${parentUser.telegram_id}:`, err.message)
          }
        }
      }
    } catch (err) {
      console.error(`Failed to fetch/notify parents for payment ${payment.id}:`, err.message)
    }
  }

  return { skipped: false, studentSent, parentSent }
}

export function startCronJobs(bot, supabase) {
  if (!supabase) {
    console.log('Cron disabled: Supabase not configured.')
    return { async stop() {} }
  }

  console.log('Cron jobs started...')

  const intervals = []
  const activeTasks = new Set()
  const claimNotification = createNotificationClaimer(supabase)

  function startSafeInterval(name, task, intervalMs) {
    let running = false

    const id = setInterval(() => {
      if (running) {
        console.warn(`${name} skipped: previous run still active.`)
        return
      }

      running = true
      const promise = (async () => {
        try {
          await task()
        } catch (err) {
          console.error(`${name} error:`, err.message)
        } finally {
          running = false
          activeTasks.delete(promise)
        }
      })()
      activeTasks.add(promise)
    }, intervalMs)

    intervals.push(id)
    return id
  }

  // ==========================================
  // 1. LESSON REMINDERS (Runs every 15 mins)
  // ==========================================
  startSafeInterval('Lesson reminder cron', async () => {
    try {
      const now = new Date()
      if (shouldSkipNonCriticalNotification(now)) return
      const startWindow = new Date(now.getTime() + 45 * 60000)
      const endWindow = new Date(now.getTime() + 60 * 60000)

      const { data: sessions, error } = await supabase
        .from('sessions')
        .select(`
          id, scheduled_at,
          group:groups (
            id, name,
            group_members (
              student:users!group_members_student_id_fkey (
                telegram_id, language, lesson_reminders_enabled
              )
            )
          )
        `)
        .gte('scheduled_at', startWindow.toISOString())
        .lt('scheduled_at', endWindow.toISOString())
        .eq('status', 'upcoming')

      if (error) throw error

      for (const session of sessions || []) {
        const timeStr = formatZonedTime(session.scheduled_at, 'uz-UZ')
        const groupName = session.group?.name || 'Guruh'

        for (const member of session.group?.group_members || []) {
          const student = member.student
          if (student?.telegram_id && student?.lesson_reminders_enabled !== false) {
            try {
              const lang = student.language || 'uz'
              const text = t(lang, 'lesson_reminder', groupName, timeStr)

              const claimed = await claimNotification('lesson_reminder', session.id, student.telegram_id)
              if (!claimed || !bot) continue

              await bot.sendMessage(student.telegram_id, text, { parse_mode: 'HTML' })
            } catch (err) {
              console.error(`Failed to send lesson reminder to ${student.telegram_id}:`, err.message)
            }
          }
        }
      }
    } catch (err) {
      console.error('Lesson reminder cron error:', err.message)
    }
  }, 15 * 60000)

  // ==========================================
  // 2. PAYMENT ALERTS (Checked every 15 mins so drift never skips 10:00 Asia/Tashkent)
  // ==========================================
  let lastPaymentAlertDateKey = null

  startSafeInterval('Payment alert cron', async () => {
    const now = new Date()
    const parts = getZonedParts(now)
    if (parts.hour !== 10 || lastPaymentAlertDateKey === parts.dateKey) return
    const result = await runPaymentAlerts(bot, supabase, claimNotification, now)
    if (!result.skipped) {
      lastPaymentAlertDateKey = parts.dateKey
    }
  }, 15 * 60000)

  // ==========================================
  // 3. SUBSCRIPTION EXPIRATION ALERTS (Runs every 6 hours)
  // ==========================================
  startSafeInterval('Subscription reminder cron', async () => {
    await runSubscriptionReminder(bot, supabase, claimNotification)
  }, 6 * 60 * 60000)

  // ==========================================
  // 4. AUTO BILLING (Runs hourly; creates monthly payment rows on clamped billing day)
  // ==========================================
  startSafeInterval('Auto billing cron', async () => {
    await runAutoBilling(bot, supabase, claimNotification)
  }, 60 * 60000)

  // ==========================================
  // 5. HOMEWORK DEADLINE REMINDERS (Runs hourly)
  // ==========================================
  startSafeInterval('Homework deadline reminder cron', async () => {
    await runHwDeadlineReminder(bot, supabase, claimNotification)
  }, 60 * 60000)

  // ==========================================
  // 6. POST LESSON NOTIFICATIONS (Runs every 30 mins)
  // ==========================================
  startSafeInterval('Post Lesson Notification', async () => {
    await runPostLessonNotification(bot, supabase, claimNotification)
  }, 30 * 60000)

  // ==========================================
  // 7. SCHEDULE GENERATION (Runs every 6 hours so restarts never miss a day)
  // ==========================================
  startSafeInterval('Generate Sessions', async () => {
    await runGenerateSessions(supabase)
  }, 6 * 60 * 60000)

  // ==========================================
  // 8. AUTO-COMPLETE SESSIONS (Runs every 1 min)
  // ==========================================
  startSafeInterval('Auto-complete sessions cron', async () => {
    await autoCompleteExpiredSessions(supabase)
  }, 60 * 1000)

  return {
    async stop() {
      for (const id of intervals) {
        clearInterval(id)
      }
      intervals.length = 0
      if (activeTasks.size > 0) {
        await Promise.allSettled(Array.from(activeTasks))
      }
    },
  }
}

