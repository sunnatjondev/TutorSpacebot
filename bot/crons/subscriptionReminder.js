import { t } from '../i18n.js'
import { config } from '../config.js'
import { getZonedParts, formatZonedDate } from '../lib/time.js'

export async function runSubscriptionReminder(bot, supabase, claimNotification, now = new Date()) {
  try {
    const nowIso = now.toISOString()
    const warningWindow = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000)
    const todayParts = getZonedParts(now)

    // 1. Mark expired center subscriptions atomically (CAS) so concurrently renewed subs never revert
    const { data: expiredSubs, error: expError } = await supabase
      .from('subscriptions')
      .select(`
        id, center_id,
        center:centers(name, owner:users!centers_owner_id_fkey(telegram_id, language)),
        teacher:users(telegram_id, language)
      `)
      .in('status', ['active', 'trial'])
      .lt('expires_at', nowIso)

    if (expError) {
      console.error('Subscription expiry query error:', expError.message)
    } else if (expiredSubs) {
      for (const sub of expiredSubs) {
        const { data: updated, error: updateErr } = await supabase
          .from('subscriptions')
          .update({ status: 'expired', updated_at: nowIso })
          .eq('id', sub.id)
          .in('status', ['active', 'trial'])
          .lt('expires_at', nowIso)
          .select('id')
          .maybeSingle()

        if (updateErr) {
          console.error(`Failed to expire subscription ${sub.id}:`, updateErr.message)
          continue
        }
        // Skip notification if another worker expired it or a payment concurrently renewed it
        if (!updated) continue

        const owner = sub.center?.owner || sub.teacher
        if (!owner?.telegram_id || !bot) continue

        const claimed = await claimNotification('sub_expired', sub.id, owner.telegram_id)
        if (!claimed) continue

        try {
          const lang = owner.language || 'uz'
          const appUrl = config.WEBAPP_URL || ''
          await bot.sendMessage(owner.telegram_id, t(lang, 'sub_expired'), {
            parse_mode: 'HTML',
            reply_markup: appUrl
              ? {
                  inline_keyboard: [[{
                    text: lang === 'ru' ? '💳 Продлить подписку' : '💳 Obunani uzaytirish',
                    web_app: { url: `${appUrl}/teacher/subscription` },
                  }]],
                }
              : undefined,
          })
        } catch (sendErr) {
          console.error(`Failed to send expiry notice to ${owner.telegram_id}:`, sendErr.message)
        }
      }
    }

    // 2. Warn center owners within 3 days before expiry
    const { data: warningSubs, error: warnError } = await supabase
      .from('subscriptions')
      .select(`
        id, center_id, expires_at,
        center:centers(name, owner:users!centers_owner_id_fkey(telegram_id, language)),
        teacher:users(telegram_id, language)
      `)
      .in('status', ['active', 'trial'])
      .gt('expires_at', nowIso)
      .lt('expires_at', warningWindow.toISOString())

    if (warnError) {
      console.error('Subscription warning query error:', warnError.message)
    } else if (warningSubs) {
      for (const sub of warningSubs) {
        const owner = sub.center?.owner || sub.teacher
        if (!owner?.telegram_id || !bot) continue

        const expiryDateKey = getZonedParts(new Date(sub.expires_at)).dateKey
        const bucket = `${sub.id}:${todayParts.year}-${todayParts.month}-${expiryDateKey}`
        const claimed = await claimNotification('sub_warning', bucket, owner.telegram_id)
        if (!claimed) continue

        try {
          const lang = owner.language || 'uz'
          const dateStr = formatZonedDate(sub.expires_at, lang === 'ru' ? 'ru-RU' : 'uz-UZ')
          const appUrl = config.WEBAPP_URL || ''
          await bot.sendMessage(owner.telegram_id, t(lang, 'sub_warning', dateStr), {
            parse_mode: 'HTML',
            reply_markup: appUrl
              ? {
                  inline_keyboard: [[{
                    text: lang === 'ru' ? '🔄 Продлить подписку' : '🔄 Obunani uzaytirish',
                    web_app: { url: `${appUrl}/teacher/subscription` },
                  }]],
                }
              : undefined,
          })
        } catch (err) {
          console.error(`runSubscriptionReminder warning failed for ${owner.telegram_id}:`, err.message)
        }
      }
    }
  } catch (err) {
    console.error('Subscription cron error:', err.message)
  }
}

