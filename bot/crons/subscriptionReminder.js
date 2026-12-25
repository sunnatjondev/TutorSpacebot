import { t } from '../i18n.js'
import { config } from '../config.js'

export async function runSubscriptionReminder(bot, supabase, claimNotification) {
  try {
    const now = new Date()
    const warningWindow = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000)

    // 1. Mark expired center subscriptions and notify owner once
    const { data: expiredSubs, error: expError } = await supabase
      .from('subscriptions')
      .select(`
        id, center_id,
        center:centers(name, owner:users!centers_owner_id_fkey(telegram_id, language)),
        teacher:users(telegram_id, language)
      `)
      .in('status', ['active', 'trial'])
      .lt('expires_at', now.toISOString())

    if (!expError && expiredSubs) {
      for (const sub of expiredSubs) {
        await supabase
          .from('subscriptions')
          .update({ status: 'expired', updated_at: now.toISOString() })
          .eq('id', sub.id)

        const owner = sub.center?.owner || sub.teacher
        if (!owner?.telegram_id) continue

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
      .gt('expires_at', now.toISOString())
      .lt('expires_at', warningWindow.toISOString())

    if (!warnError && warningSubs) {
      for (const sub of warningSubs) {
        const owner = sub.center?.owner || sub.teacher
        if (!owner?.telegram_id) continue

        const bucket = `${sub.id}:${now.getFullYear()}-${now.getMonth() + 1}-${sub.expires_at.slice(0, 10)}`
        const claimed = await claimNotification('sub_warning', bucket, owner.telegram_id)
        if (!claimed) continue

        try {
          const lang = owner.language || 'uz'
          const dateStr = new Date(sub.expires_at).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'uz-UZ')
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
